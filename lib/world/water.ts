// The pond's surface: wind ripples and rain rings as slopes, and the lily pads and flowers that
// float on it. Positions are in metres on the water plane (x east, z north).
import { shoreDistance } from "./garden"
import type { Light } from "./light"
import { fbm, hash2, smoothstep, vnoise } from "./noise"
import type { Season } from "./season"

export interface Slope {
  sx: number
  sz: number
  /** sub-pixel roughness left over once ripples are smaller than the pixel */
  rough: number
}

/**
 * Surface slope at (x, z). Ripples run across the wind and come in patches ("cat's paws") in light
 * air, covering the surface as it freshens. Rain adds expanding rings. `fp` is the pixel's
 * footprint on the water in metres; ripples finer than it turn into roughness instead.
 */
export function slopeAt(x: number, z: number, fp: number, L: Light, rain: number, timeSec: number, out: Slope): void {
  const wind = L.wind
  let amp = 0.006 + 0.11 * smoothstep(1.5, 18, wind)
  const wl = Math.hypot(L.windX, L.windZ) || 1
  const ax = L.windX / wl
  const az = L.windZ / wl
  // along and across the wind
  const al = x * ax + z * az
  const ac = -x * az + z * ax
  if (wind < 14) {
    const paw = fbm(x * 0.07 + L.driftX * 30, z * 0.07 + L.driftZ * 30, 91, 2)
    amp *= 0.25 + 0.75 * (smoothstep(0.45, 0.62, paw) + smoothstep(6, 14, wind) * (1 - smoothstep(0.45, 0.62, paw)))
  }
  const t = timeSec * 0.6
  const f1 = 2.6
  const f2 = 6.1
  const e = 0.04
  const h = (p: number, q: number) => vnoise(p * f1 + t, q * f1 * 0.35, 17) + 0.45 * vnoise(p * f2 - t * 1.3, q * f2 * 0.45, 18)
  const gAl = (h(al + e, ac) - h(al - e, ac)) / (2 * e * f1)
  const gAc = (h(al, ac + e) - h(al, ac - e)) / (2 * e * f1)
  const keep = 1 - smoothstep(0.06, 0.45, fp)
  let sx = amp * keep * (gAl * ax - gAc * az)
  let sz = amp * keep * (gAl * az + gAc * ax)
  let rough = amp * (1 - keep)
  if (rain > 0) {
    // drops on a 0.4 m grid, each ring living one second
    const cell = 0.4
    const ci = Math.floor(x / cell)
    const cj = Math.floor(z / cell)
    const ringKeep = 1 - smoothstep(0.03, 0.2, fp)
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const i = ci + di
        const j = cj + dj
        if (hash2(i, j, 41) > 0.25 + 0.75 * rain) continue
        const cx = (i + hash2(i, j, 42)) * cell
        const cz = (j + hash2(i, j, 43)) * cell
        const age = (timeSec * (0.8 + 0.6 * rain) + hash2(i, j, 44)) % 1
        const dx = x - cx
        const dz = z - cz
        const d = Math.hypot(dx, dz) + 1e-4
        const r = age * 0.3
        const k = (d - r) / 0.025
        const s = Math.exp(-k * k) * Math.sin(k * 2.4) * (1 - age) * 0.35
        sx += (s * dx * ringKeep) / d
        sz += (s * dz * ringKeep) / d
      }
    rough += 0.05 * rain * (1 - ringKeep)
  }
  out.sx = sx
  out.sz = sz
  out.rough = rough
}

export interface PadHit {
  a: number
  r: number
  g: number
  b: number
  /** 0..1 of the pad's coverage that is flower */
  flower: number
  fr: number
  fg: number
  fb: number
}

// Latour-Marliac's hardy hybrids, which Monet bought: pink, white, yellow and red
const FLOWERS: [number, number, number][] = [
  [0.72, 0.3, 0.42],
  [0.8, 0.76, 0.68],
  [0.76, 0.6, 0.2],
  [0.62, 0.13, 0.16],
]

// pads range from yellow-green to dark blue-green; young ones are red-bronze
const PADS: [number, number, number][] = [
  [0.062, 0.1, 0.028],
  [0.045, 0.085, 0.03],
  [0.078, 0.108, 0.03],
  [0.03, 0.064, 0.038],
  [0.085, 0.05, 0.034],
]

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI)
  return d > Math.PI ? 2 * Math.PI - d : d
}

/**
 * Lily pads at (x, z). They grow in rafts: his gardener kept them in islands with open water
 * between, so the sky and the willows could be seen in it. Each pad is a notched disc on a
 * jittered grid; far off, where a pad is smaller than a pixel, what is left is their share.
 */
export function padsAt(x: number, z: number, fp: number, s: Season, open: number, out: PadHit): void {
  out.a = 0
  out.flower = 0
  if (s.pads <= 0.005) return
  const sd = shoreDistance(x, z)
  const col = fbm(x * 0.055 + 11, z * 0.085 - 4, 1903, 4)
  const hug = 0.07 * (1 - smoothstep(1.5, 6, sd))
  const thr = 0.64 - 0.15 * s.pads
  const dens = smoothstep(thr - 0.035, thr + 0.035, col + hug) * smoothstep(0.2, 0.9, sd) * Math.min(1, s.pads * 3)
  if (dens <= 0.01) return
  const cell = 0.32
  const ci = Math.floor(x / cell)
  const cj = Math.floor(z / cell)
  const edge = Math.max(0.01, fp * 0.6)
  const size = 0.55 + 0.45 * s.pads
  const winter = s.pads < 0.25
  let best = 0
  let bh = 0
  let fl = 0
  let fh = 0
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++) {
      const i = ci + di
      const j = cj + dj
      if (hash2(i, j, 51) > dens * (winter ? s.pads * 2.5 : 0.97)) continue
      const cx = (i + 0.2 + 0.6 * hash2(i, j, 52)) * cell
      const cz = (j + 0.2 + 0.6 * hash2(i, j, 53)) * cell
      const r = (0.11 + 0.07 * hash2(i, j, 54)) * size
      const dx = x - cx
      const dz = z - cz
      const d = Math.hypot(dx, dz)
      let a = Math.max(0, Math.min(1, (r - d) / edge + 0.5))
      // the notch, from the stem to the rim
      if (a > 0 && d > 0.12 * r && angleGap(Math.atan2(dz, dx), hash2(i, j, 60) * 2 * Math.PI) < 0.2 && fp < r) a = 0
      if (winter) a *= 0.5 + 0.3 * hash2(i, j, 61)
      if (a > best) {
        best = a
        bh = hash2(i, j, 55)
      }
      if (s.lilies > 0.02 && hash2(i, j, 56) < 0.13 * s.lilies) {
        const fx = cx + (hash2(i, j, 57) - 0.5) * 0.14
        const fz = cz + (hash2(i, j, 58) - 0.5) * 0.14
        const fr = 0.062 * (0.45 + 0.55 * open)
        const fa = Math.max(0, Math.min(1, (fr - Math.hypot(x - fx, z - fz)) / edge + 0.5))
        if (fa > fl) {
          fl = fa
          fh = hash2(i, j, 59)
        }
      }
    }
  const far = smoothstep(0.08, 0.3, fp)
  const mean = dens * (winter ? s.pads * 1.2 : 0.6)
  out.a = best * (1 - far) + mean * far
  out.flower = fl * (1 - far) + dens * 0.13 * s.lilies * 0.12 * far
  const pc = PADS[Math.min(PADS.length - 1, Math.floor(bh * bh * PADS.length * 1.02))]
  const v = 0.8 + 0.4 * hash2(Math.floor(bh * 1000), 3, 62)
  const brown = winter ? 1 : s.padsBrown
  let r = pc[0] * v
  let g = pc[1] * v
  let b = pc[2] * v
  const br = winter ? 0.05 : 0.12
  const bg = winter ? 0.04 : 0.075
  const bb = winter ? 0.022 : 0.035
  r += (br - r) * brown
  g += (bg - g) * brown
  b += (bb - b) * brown
  out.r = r
  out.g = g
  out.b = b
  const fc = FLOWERS[fh < 0.38 ? 0 : fh < 0.62 ? 1 : fh < 0.82 ? 2 : 3]
  // a closed flower shows its darker outer petals
  const shut = 0.55 + 0.45 * open
  out.fr = fc[0] * shut
  out.fg = fc[1] * shut
  out.fb = fc[2] * shut
}
