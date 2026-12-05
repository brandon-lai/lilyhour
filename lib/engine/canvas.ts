// The canvas: wet and dry oil paint on primed linen, one pixel at a time.
//
// Each pixel holds the mixture of pigments in its paint film (fractions that sum to 1), the
// film's thickness, and the sitting on which it was last touched (paint from today is wet and
// blends; older paint has set and mostly takes new paint on top). A stroke is a brush or knife
// dragged along a short curve: it deposits paint from its pile, streaked by the bristles,
// thinning where the brush runs dry, catching on the weave, and dragging along whatever wet
// paint it picks up. Rendering turns the films into colour with Kubelka–Munk (km.ts) and lights
// the relief with a raking light.
//
// Everything here runs on replay, so it keeps to deterministic arithmetic (see math.ts).
import { NP, NB, filmLinear, encode8 } from "./km"
import { clamp01, hash2, noise1, pow32, smoothstep, unit } from "./math"
import { TOOL, type Stroke } from "./log"

/** Canonical paintings are 1024 pixels wide; working canvases are a scaled copy. */
export const CANON_W = 1024

/** Paint thickness units: one unit of lead white has a scattering power (S·X) of about 1. */
const LOAD_MAX = 9
/** How much of the film underneath joins the mix when new paint lands on it. */
const MIX_DEPTH = 1.1
// most of what a loaded brush lays down is its own paint; the rest is what it dragged along
const PICKUP_MAX = 0.4
const THICK_CAP = 40
/** Weave thread spacing in canonical pixels. */
const WEAVE_PERIOD = 3.1

interface ToolSpec {
  roundCap: boolean
  soft: number
  taperIn: number
  taperOut: number
  bristles: number
  streak: number
  edgeNoise: number
  ridge: number
  dry: number
}

// Revision 1 (after blind test round 1, where judges saw "uniform, flat, hard-edged capsule
// strokes" with "no bristle texture"): edges are softer and frayed by the outer bristles, there
// are about as many bristle bands as canonical pixels of width, their loads vary more, and the
// brush runs dry sooner, so marks thin and break up toward their ends.
const TOOLS: ToolSpec[] = [
  // flat: square-ended, streaky
  { roundCap: false, soft: 0.2, taperIn: 1, taperOut: 0.9, bristles: 1.05, streak: 0.62, edgeNoise: 0.2, ridge: 0.35, dry: 0.6 },
  // filbert: rounded tip, softer
  { roundCap: true, soft: 0.26, taperIn: 0.75, taperOut: 0.75, bristles: 0.95, streak: 0.55, edgeNoise: 0.18, ridge: 0.28, dry: 0.55 },
  // round: pointed both ends
  { roundCap: true, soft: 0.3, taperIn: 0.42, taperOut: 0.32, bristles: 1.15, streak: 0.45, edgeNoise: 0.14, ridge: 0.2, dry: 0.45 },
  // palette knife: sharp, flat, few streaks, ridges at the edges
  { roundCap: false, soft: 0.07, taperIn: 1, taperOut: 1, bristles: 0.25, streak: 0.12, edgeNoise: 0.08, ridge: 0.7, dry: 0.15 },
  // scraping with the knife
  { roundCap: false, soft: 0.08, taperIn: 1, taperOut: 1, bristles: 0.25, streak: 0.25, edgeNoise: 0.06, ridge: 0, dry: 0 },
]

/** The linen's thread height at canonical coordinates, 0..1. A plain weave with uneven threads. */
export function weave(xc: number, yc: number): number {
  const wx = xc / WEAVE_PERIOD
  const wy = yc / WEAVE_PERIOD
  const ix = Math.floor(wx)
  const iy = Math.floor(wy)
  const fx = wx - ix
  const fy = wy - iy
  const bx = 4 * fx * (1 - fx)
  const by = 4 * fy * (1 - fy)
  if (((ix + iy) & 1) === 0) {
    const slub = 0.78 + 0.44 * unit(hash2(ix, 7919))
    return bx * (0.5 + 0.5 * by) * slub
  }
  const slub = 0.78 + 0.44 * unit(hash2(iy, 104729))
  return by * (0.5 + 0.5 * bx) * slub
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

const NU = 6
const NV = 5

export class PaintCanvas {
  readonly canonW: number
  readonly canonH: number
  readonly scale: number
  readonly w: number
  readonly h: number
  readonly conc: Float32Array
  readonly thick: Float32Array
  /** surface height for the light: the marks of the last strokes, flattened where wet paint was worked */
  readonly relief: Float32Array
  readonly wet: Int32Array
  day = 0
  /** pile mixtures, normalised */
  piles: Float64Array[] = []
  // scratch for one stroke
  private px = new Float64Array(17)
  private py = new Float64Array(17)
  private cum = new Float64Array(17)
  private bl = new Float64Array(64)
  private be = new Float64Array(64)
  private pickW = new Float64Array(NU * NV)
  private pickC = new Float64Array(NU * NV * NP)
  private mixTmp = new Float64Array(NP)
  private at = new Float64Array(4)

  constructor(canonW: number, canonH: number, scale = 1) {
    this.canonW = canonW
    this.canonH = canonH
    this.scale = scale
    this.w = Math.round(canonW * scale)
    this.h = Math.round(canonH * scale)
    const n = this.w * this.h
    this.conc = new Float32Array(n * NP)
    this.thick = new Float32Array(n)
    this.relief = new Float32Array(n)
    this.wet = new Int32Array(n).fill(-1000)
  }

  addPile(parts: number[]) {
    let sum = 0
    for (const p of parts) sum += p
    const c = new Float64Array(NP)
    if (sum > 0) for (let i = 0; i < NP; i++) c[i] = parts[i] / sum
    else c[0] = 1
    this.piles.push(c)
  }

  /** Where on the path, and which way it points, at fraction u of its length. */
  private along(n: number, L: number, u: number, out: Float64Array) {
    const target = u * L
    let i = 0
    while (i < n - 1 && this.cum[i + 1] < target) i++
    const seg = this.cum[i + 1] - this.cum[i]
    const t = seg > 0 ? (target - this.cum[i]) / seg : 0
    const dx = this.px[i + 1] - this.px[i]
    const dy = this.py[i + 1] - this.py[i]
    const len = seg > 0 ? seg : 1
    out[0] = this.px[i] + dx * t
    out[1] = this.py[i] + dy * t
    out[2] = seg > 0 ? dx / len : 1
    out[3] = seg > 0 ? dy / len : 0
  }

  /** Apply one stroke. Returns the pixel rectangle it may have changed. */
  applyStroke(s: Stroke): Rect | null {
    const pile = this.piles[s.pile]
    if (!pile) throw new Error(`stroke uses pile ${s.pile} before it was mixed`)
    const spec = TOOLS[s.tool] ?? TOOLS[0]
    const sc = this.scale
    const W = this.w
    const H = this.h
    const hw = (s.width * sc) / 2
    const ax = s.x0 * sc
    const ay = s.y0 * sc
    const bx = s.x1 * sc
    const by = s.y1 * sc
    const cx = s.x2 * sc
    const cy = s.y2 * sc
    const lenEst = (Math.sqrt((cx - ax) * (cx - ax) + (cy - ay) * (cy - ay)) + Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) + Math.sqrt((cx - bx) * (cx - bx) + (cy - by) * (cy - by))) / 2
    let n = Math.ceil(lenEst / Math.max(2, hw * 0.9))
    n = n < 1 ? 1 : n > 16 ? 16 : n
    const px = this.px
    const py = this.py
    const cum = this.cum
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const mt = 1 - t
      px[i] = mt * mt * ax + 2 * mt * t * bx + t * t * cx
      py[i] = mt * mt * ay + 2 * mt * t * by + t * t * cy
      const ddx = i === 0 ? 0 : px[i] - px[i - 1]
      const ddy = i === 0 ? 0 : py[i] - py[i - 1]
      cum[i] = i === 0 ? 0 : cum[i - 1] + Math.sqrt(ddx * ddx + ddy * ddy)
    }
    let L = cum[n]
    if (L < 1e-6) {
      // A dab: give it a direction so the bristles have somewhere to point.
      px[n] = px[0] + 1e-3
      cum[n] = 1e-3
      L = 1e-3
    }
    const Lc = L / sc // canonical length

    // bounding box
    let minX = px[0]
    let maxX = px[0]
    let minY = py[0]
    let maxY = py[0]
    for (let i = 1; i <= n; i++) {
      if (px[i] < minX) minX = px[i]
      if (px[i] > maxX) maxX = px[i]
      if (py[i] < minY) minY = py[i]
      if (py[i] > maxY) maxY = py[i]
    }
    const pad = hw * 1.35 + 2
    const x0 = Math.max(0, Math.floor(minX - pad))
    const y0 = Math.max(0, Math.floor(minY - pad))
    const x1 = Math.min(W, Math.ceil(maxX + pad))
    const y1 = Math.min(H, Math.ceil(maxY + pad))
    if (x0 >= x1 || y0 >= y1) return null

    // bristles: each carries its own load and runs dry at its own point
    const seed = s.seed
    const widthC = s.width
    let nb = Math.round(widthC * spec.bristles)
    nb = nb < 4 ? 4 : nb > 62 ? 62 : nb
    const loadF = s.load / 255
    // a full brush lays paint for about 150 canonical px before it starts to drag dry
    const reach = (loadF * 130 + 22) / Math.max(1, Lc)
    for (let j = 0; j <= nb; j++) {
      const r1 = unit(hash2(seed, j * 2 + 1))
      const r2 = unit(hash2(seed, j * 2 + 2))
      // bristles clump into bands of about three, so streaks come at two widths
      const r3 = unit(hash2(seed ^ 0x5bd1, (j / 3) | 0))
      const f = 0.55 * r1 + 0.45 * r3
      // and now and then a band carries almost nothing, leaving a furrow the colour below shows through
      this.bl[j] = (1 - spec.streak * f * Math.sqrt(f)) * (r3 > 0.86 ? 0.3 : 1)
      this.be[j] = reach * (1 - spec.dry * (0.6 * r2 + 0.4 * r3))
    }
    const units = loadF * LOAD_MAX
    // How much the paint stands up as relief: a full brush of stiff paint laid on lightly keeps its
    // furrows and ridges; a lightly loaded, thinned or firmly pressed one settles nearly flat. (Revision 1: every stroke used
    // to leave the same relief, so the raking light gave the whole canvas one even texture, where
    // the museum works are smooth in their quiet passages and textured in their worked ones.)
    const pr = s.pressure / 255
    const body = 0.1 + 1.6 * loadF * loadF * (1 - 0.8 * (s.thin / 255)) * (1.35 - pr) * (1.35 - pr)
    const thin = s.thin / 255
    // thinned paint (turpentine) carries far less pigment: a wash is a translucent stain
    const pigmentShare = 1 - 0.9 * thin
    // and it runs a little past the bristles, so a wash closes the gaps between its strokes
    const bleed = 0.5 * thin * thin
    const pressure = s.pressure / 255
    const day = this.day
    const isScrape = s.tool === TOOL.scrape
    const isKnife = s.tool === TOOL.knife

    // What the brush picks up as it travels: sample the wet paint along the path, before the
    // stroke changes anything, and carry it forward (an exponential average per bristle band).
    const pickW = this.pickW
    const pickC = this.pickC
    const at = this.at
    for (let iv = 0; iv < NV; iv++) {
      const v = -0.76 + (1.52 * iv) / (NV - 1)
      let q = 0
      for (let k = 0; k < NP; k++) this.mixTmp[k] = 0
      for (let iu = 0; iu < NU; iu++) {
        this.along(n, L, iu / (NU - 1), at)
        const sx = Math.floor(at[0] - at[3] * v * hw)
        const sy = Math.floor(at[1] + at[2] * v * hw)
        let a = 0
        let pi = -1
        if (sx >= 0 && sy >= 0 && sx < W && sy < H) {
          pi = sy * W + sx
          const t = this.thick[pi]
          const wetness = this.wet[pi] === day ? 1 : this.wet[pi] === day - 1 ? 0.2 : 0.06
          a = 0.18 * wetness * (t < 2.5 ? t / 2.5 : 1) * (0.45 + 0.55 * pressure) * (0.6 + 0.8 * thin)
        }
        if (a > 0 && pi >= 0) {
          const nq = q * (1 - a) + a
          const o = pi * NP
          for (let k = 0; k < NP; k++) this.mixTmp[k] = (this.mixTmp[k] * q * (1 - a) + this.conc[o + k] * a) / nq
          q = nq
        } else q *= 1 - 0.05
        const cell = iu * NV + iv
        pickW[cell] = q > PICKUP_MAX ? PICKUP_MAX : q
        for (let k = 0; k < NP; k++) pickC[cell * NP + k] = this.mixTmp[k]
      }
    }

    const seedEdgeA = hash2(seed, 101)
    const seedEdgeB = hash2(seed, 202)
    const seedTex = hash2(seed, 303)
    const brush = this.mixTmp
    const conc = this.conc
    const thick = this.thick
    const relief = this.relief
    const wet = this.wet
    const invSc = 1 / sc
    const soft = spec.soft
    for (let y = y0; y < y1; y++) {
      const fy = y + 0.5
      for (let x = x0; x < x1; x++) {
        const fx = x + 0.5
        // nearest point on the path
        let best = Infinity
        let bi = 0
        let bt = 0
        for (let i = 0; i < n; i++) {
          const dx = px[i + 1] - px[i]
          const dy = py[i + 1] - py[i]
          const seg2 = dx * dx + dy * dy
          let t = seg2 > 0 ? ((fx - px[i]) * dx + (fy - py[i]) * dy) / seg2 : 0
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const qx = px[i] + dx * t - fx
          const qy = py[i] + dy * t - fy
          const d2 = qx * qx + qy * qy
          if (d2 < best) {
            best = d2
            bi = i
            bt = t
          }
        }
        const sdx = px[bi + 1] - px[bi]
        const sdy = py[bi + 1] - py[bi]
        const segLen = cum[bi + 1] - cum[bi]
        const tx = segLen > 0 ? sdx / segLen : 1
        const ty = segLen > 0 ? sdy / segLen : 0
        const rx = fx - px[bi]
        const ry = fy - py[bi]
        const lat = tx * ry - ty * rx
        let beyond = 0
        let u: number
        if (bi === 0 && bt === 0) {
          beyond = -(rx * tx + ry * ty)
          u = 0
        } else if (bi === n - 1 && bt === 1) {
          beyond = (fx - px[n]) * tx + (fy - py[n]) * ty
          u = 1
        } else u = (cum[bi] + bt * segLen) / L
        if (beyond < 0) beyond = 0
        // width along the stroke: swelling from the touch-down, tapering at the lift
        const taper = u < 0.25 ? spec.taperIn + (1 - spec.taperIn) * smoothstep(0, 0.25, u) : u > 0.7 ? 1 + (spec.taperOut - 1) * smoothstep(0.7, 1, u) : 1
        const hwu = hw * taper
        if (hwu <= 0.05) continue
        const v = lat / hwu
        const av = v < 0 ? -v : v
        const ee = beyond / hwu
        const uc = u * Lc
        const side = v < 0 ? seedEdgeA : seedEdgeB
        // the edge wanders, and frays where the outer bristles end at their own points
        const jag = spec.edgeNoise * ((noise1(side, uc / 3.2) - 0.5) * 2 + 0.55 * (noise1(side + 1, uc / 0.9) - 0.5))
        let r: number
        if (spec.roundCap) r = ee > 0 ? Math.sqrt(av * av + ee * ee) : av
        else r = ee * 2.6 > av ? ee * 2.6 : av
        const mask = smoothstep(1, 1 - soft, r + jag - bleed)
        if (mask <= 0) continue

        if (isScrape) {
          // The knife takes the body of the paint off and leaves a stain sunk into the weave.
          const p = y * W + x
          const stain = 0.05 + 0.16 * (1 - weave(fx * invSc, fy * invSc))
          const h = thick[p]
          const k = mask * (0.6 + 0.4 * pressure)
          if (h > stain) thick[p] = h - (h - stain) * k
          relief[p] *= 1 - 0.9 * k
          continue
        }

        // bristles
        const bv = (v * 0.5 + 0.5) * nb
        let j = Math.floor(bv)
        j = j < 0 ? 0 : j >= nb ? nb - 1 : j
        const fb = bv - j
        const tb = fb < 0 ? 0 : fb > 1 ? 1 : fb * fb * (3 - 2 * fb)
        // the outer bristles splay and carry less, so the sides of a mark are thinner than its body
        const bload = (this.bl[j] + (this.bl[j + 1] - this.bl[j]) * tb) * (1 - 0.4 * smoothstep(0.55, 1, av))
        const bend = this.be[j] + (this.be[j + 1] - this.be[j]) * tb
        const runOut = 1 - smoothstep(bend - 0.1, bend + 0.22, u)
        if (runOut <= 0) continue
        const tex = 0.68 + 0.64 * noise1(seedTex + j * 7919, uc / 3.5)
        // a blob where the brush touches down, then the paint thins as it is spent
        const profile = 1.18 - 0.42 * u + (u < 0.1 ? 0.3 * (1 - u / 0.1) : 0)
        const ridge = 1 + spec.ridge * smoothstep(0.5, 0.92, av) * (1 - smoothstep(0.92, 1.05, r))
        let a = units * profile * bload * runOut * tex * mask * ridge
        // dry brush: a starved brush only catches the high points of what it drags across: the
        // tops of the threads through thin paint, the ridges of earlier strokes through thick.
        // A turpentine wash runs down into the weave, so the lay-in leaves no pinholes of ground.
        const p = y * W + x
        const h0 = thick[p]
        const T = weave(fx * invSc, fy * invSc)
        const wv = 1 / (1 + 0.3 * h0)
        let up = 0.5
        if (h0 > 0.5 && x > 0 && y > 0 && x < W - 1 && y < H - 1) {
          const rr = relief[p] - 0.25 * (relief[p - 1] + relief[p + 1] + relief[p - W] + relief[p + W])
          up = rr < -2 ? 0 : rr > 2 ? 1 : 0.5 + rr * 0.25
        }
        const surface = T * wv + up * (1 - wv)
        // (Revision 1: how much the brush holds now decides how readily it catches, so a lightly
        // loaded brush breaks up over the texture instead of laying a flat, even film)
        const rel = a / (units + 1e-9)
        const grip = smoothstep(0, 0.32, rel * (0.45 + 1.2 * loadF) + surface * 0.62 - 0.5 + thin * 1.5)
        a *= grip
        if (a < 1e-4) continue
        const o = p * NP

        // the paint on the brush here: the pile, plus whatever wet paint it has dragged along
        const fu = u * (NU - 1)
        let iu = Math.floor(fu)
        iu = iu >= NU - 1 ? NU - 2 : iu
        const tu = fu - iu
        let iv = Math.round((v + 0.76) / (1.52 / (NV - 1)))
        iv = iv < 0 ? 0 : iv >= NV ? NV - 1 : iv
        const c0 = iu * NV + iv
        const c1 = c0 + NV
        const wp = pickW[c0] + (pickW[c1] - pickW[c0]) * tu
        const ap = a * pigmentShare
        const wd = wet[p]
        const wetness = wd === day ? 1 : wd === day - 1 ? 0.3 : 0.1
        let hm = (h0 < MIX_DEPTH ? h0 : MIX_DEPTH) * (0.16 + 0.84 * wetness) * (0.55 + 0.45 * pressure) * (1 + 0.8 * thin)
        if (isKnife) hm *= 0.4
        const den = hm + ap
        const fo = hm / den
        const fnw = ap / den
        if (wp > 0.001) {
          const o0 = c0 * NP
          const o1 = c1 * NP
          for (let k = 0; k < NP; k++) {
            const pc = pickC[o0 + k] + (pickC[o1 + k] - pickC[o0 + k]) * tu
            brush[k] = pile[k] * (1 - wp) + pc * wp
          }
          for (let k = 0; k < NP; k++) conc[o + k] = conc[o + k] * fo + brush[k] * fnw
        } else {
          for (let k = 0; k < NP; k++) conc[o + k] = conc[o + k] * fo + pile[k] * fnw
        }
        let h1 = isKnife ? h0 * (1 - 0.45 * mask) + ap : h0 + ap
        if (h1 > THICK_CAP) h1 = THICK_CAP
        thick[p] = h1
        // The brush smooths the wet paint it passes through and leaves its own furrows; dry
        // paint keeps its marks and the new paint sits on them. The knife flattens hardest.
        const flat = (isKnife ? 0.92 : 0.2 + 0.55 * wetness) * mask * (0.55 + 0.45 * pressure)
        relief[p] = relief[p] * (1 - flat) + ap * body
        wet[p] = day
      }
    }
    return { x0, y0, x1, y1 }
  }

  /** Unlit colour (linear sRGB) of every pixel in a rectangle, written to out (3 per pixel, full-canvas layout). */
  colourLinear(out: Float32Array, rect?: Rect) {
    const r = rect ?? { x0: 0, y0: 0, x1: this.w, y1: this.h }
    const tmp = new Float64Array(3)
    const inv = 1 / this.scale
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        const p = y * this.w + x
        const t = this.thick[p]
        if (t <= 0) {
          filmLinear(GROUND_ONLY, 0, 0, GROUND_SHADE_MIN + (1 - GROUND_SHADE_MIN) * weave((x + 0.5) * inv, (y + 0.5) * inv), tmp)
        } else filmLinear(this.conc, p * NP, t, GROUND_SHADE_MIN + (1 - GROUND_SHADE_MIN) * weave((x + 0.5) * inv, (y + 0.5) * inv), tmp)
        out[p * 3] = tmp[0]
        out[p * 3 + 1] = tmp[1]
        out[p * 3 + 2] = tmp[2]
      }
    }
  }

  /** The surface height used for lighting, in canonical pixels. */
  heightAt(x: number, y: number): number {
    const p = y * this.w + x
    const t = this.thick[p]
    const inv = 1 / this.scale
    const w = weave((x + 0.5) * inv, (y + 0.5) * inv)
    // the weave shows through a film that follows it, and fades as the paint gets thicker
    return this.relief[p] * RELIEF_PER_UNIT + (w * WEAVE_RELIEF) / (1 + 0.28 * t)
  }

  /**
   * The finished look: Kubelka–Munk colour, lit by a raking light across the relief, as 8-bit
   * sRGB into rgba (4 per pixel, full-canvas layout). Only the rectangle is computed.
   */
  render(rgba: Uint8ClampedArray | Uint8Array, rect?: Rect) {
    const r = rect ?? { x0: 0, y0: 0, x1: this.w, y1: this.h }
    const W = this.w
    const H = this.h
    // heights for the rectangle plus a one-pixel border
    const hx0 = Math.max(0, r.x0 - 1)
    const hy0 = Math.max(0, r.y0 - 1)
    const hx1 = Math.min(W, r.x1 + 1)
    const hy1 = Math.min(H, r.y1 + 1)
    const hw = hx1 - hx0
    const hgt = new Float64Array(hw * (hy1 - hy0))
    for (let y = hy0; y < hy1; y++) for (let x = hx0; x < hx1; x++) hgt[(y - hy0) * hw + (x - hx0)] = this.heightAt(x, y)
    const col = new Float64Array(3)
    const inv = 1 / this.scale
    const k = LIGHT.relief * this.scale
    for (let y = r.y0; y < r.y1; y++) {
      const ya = (y > 0 ? y - 1 : y) - hy0
      const yb = (y < H - 1 ? y + 1 : y) - hy0
      const yr = y - hy0
      for (let x = r.x0; x < r.x1; x++) {
        const p = y * W + x
        const t = this.thick[p]
        const gshade = GROUND_SHADE_MIN + (1 - GROUND_SHADE_MIN) * weave((x + 0.5) * inv, (y + 0.5) * inv)
        if (t <= 0) filmLinear(GROUND_ONLY, 0, 0, gshade, col)
        else filmLinear(this.conc, p * NP, t, gshade, col)
        const xa = (x > 0 ? x - 1 : x) - hx0
        const xb = (x < W - 1 ? x + 1 : x) - hx0
        const gx = (hgt[yr * hw + xb] - hgt[yr * hw + xa]) * 0.5 * k
        const gy = (hgt[yb * hw + (x - hx0)] - hgt[ya * hw + (x - hx0)]) * 0.5 * k
        const nl = Math.sqrt(gx * gx + gy * gy + 1)
        const nx = -gx / nl
        const ny = -gy / nl
        const nz = 1 / nl
        const diff = nx * LX + ny * LY + nz * LZ
        const shade = 1 + (diff - LZ) * LIGHT.diffuse
        let ndh = nx * HX + ny * HY + nz * HZ
        ndh = ndh < 0 ? 0 : ndh
        const gloss = clamp01(t / 5)
        const spec = pow32(ndh) * LIGHT.spec * (0.25 + 0.75 * gloss) * smoothstep(0.02, 0.2, gx * gx + gy * gy)
        const o = p * 4
        rgba[o] = encode8(col[0] * shade + spec)
        rgba[o + 1] = encode8(col[1] * shade + spec * 0.97)
        rgba[o + 2] = encode8(col[2] * shade + spec * 0.9)
        rgba[o + 3] = 255
      }
    }
  }

  /** Fraction of the canvas still showing bare ground (thinner than a wash). */
  bareFraction(): number {
    let bare = 0
    for (let i = 0; i < this.thick.length; i++) if (this.thick[i] < 0.35) bare++
    return bare / this.thick.length
  }
}

const GROUND_ONLY = new Float64Array(NP)
GROUND_ONLY[0] = 1

const RELIEF_PER_UNIT = 0.32
const GROUND_SHADE_MIN = 0.94
const WEAVE_RELIEF = 0.75
export const LIGHT = { x: -0.55, y: -0.62, z: 0.56, relief: 1, diffuse: 0.66, spec: 0.07 }
const ll = Math.sqrt(LIGHT.x * LIGHT.x + LIGHT.y * LIGHT.y + LIGHT.z * LIGHT.z)
const LX = LIGHT.x / ll
const LY = LIGHT.y / ll
const LZ = LIGHT.z / ll
const hl = Math.sqrt(LX * LX + LY * LY + (LZ + 1) * (LZ + 1))
const HX = LX / hl
const HY = LY / hl
const HZ = (LZ + 1) / hl
void NB
