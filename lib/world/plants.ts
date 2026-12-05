// What each plant looks like on its billboard: coverage, colour, a rough normal for lighting, and
// how translucent it is against the sun. u is metres across the plant (right of its axis), v
// metres above its base. Shapes are loose on purpose: a painter of light sees masses, not leaves.
import type { Plant } from "./garden"
import { fbm, hash2, smoothstep } from "./noise"
import type { Season } from "./season"

export type ExtraKind = "wisteria"

export interface Sample {
  a: number
  r: number
  g: number
  b: number
  /** normal in the billboard frame: x right, y up, z toward the viewer */
  nx: number
  ny: number
  nz: number
  /** 0..1, light passing through leaves when the sun is behind them */
  trans: number
  ao: number
  /** 0..1, how strongly this passage runs vertically (willow curtains, reeds) */
  vertical: number
}

export interface Shape {
  kind: Plant["kind"] | ExtraKind
  h: number
  w: number
  seed: number
  /** wisteria only: half the span and the arch's rise */
  half?: number
  rise?: number
}

/** How dense leaves are, as an fbm threshold: dense = 1 covers almost everything. */
function level(dense: number): number {
  return 0.62 - 0.28 * dense
}

function none(o: Sample): void {
  o.a = 0
}

function put(o: Sample, a: number, r: number, g: number, b: number, nx: number, ny: number, trans: number, ao: number, vertical: number): void {
  o.a = a
  o.r = r
  o.g = g
  o.b = b
  const nz2 = 1 - nx * nx - ny * ny
  o.nx = nx
  o.ny = ny
  o.nz = nz2 > 0.04 ? Math.sqrt(nz2) : 0.2
  o.trans = trans
  o.ao = ao
  o.vertical = vertical
}

function crownNormal(u: number, v: number, cu: number, cv: number, ru: number, rv: number, jitter: number): [number, number] {
  let nx = (u - cu) / ru
  let ny = (v - cv) / rv
  nx += jitter
  const l = Math.hypot(nx, ny)
  if (l > 0.95) {
    nx *= 0.95 / l
    ny *= 0.95 / l
  }
  return [nx, ny]
}

function willow(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const h = p.h
  const R = p.w / 2
  const vc = 0.6 * h
  const rv = 0.42 * h
  const sd = p.seed * 7.31
  const n = fbm(u * 0.32 + sd, v * 0.32, p.seed, 3)
  const leaf = s.willowLeaf
  let inside: number
  let curtain = 0
  if (v >= vc) {
    const e = (u / R) ** 2 + ((v - vc) / rv) ** 2
    inside = 1 - smoothstep(0.82, 1.08, e + (n - 0.5) * 0.55)
  } else {
    const halfW = R * (0.78 + 0.22 * (v / vc)) * (0.9 + 0.22 * (n - 0.5))
    const hem = 0.25 + 1.9 * fbm(u * 0.75 + sd, 0.5, p.seed + 1, 2) + 1.2 * (1 - leaf)
    inside = (1 - smoothstep(halfW * 0.8, halfW * 1.04, Math.abs(u))) * smoothstep(hem, hem + 0.7, v)
    curtain = 1
  }
  const lean = 0.05 * v
  const tw = 0.3 * (1 - (0.55 * v) / h)
  const trunk = v < 0.64 * h && Math.abs(u - lean - 0.4 * Math.sin(v * 0.3 + sd)) < tw ? 1 : 0
  if (inside <= 0.001 && !trunk) return none(o)
  // hanging strands: finer and sparser once the leaves are down
  const fu = 2.3 + 2.2 * (1 - leaf)
  const st = fbm(u * fu + 0.6 * Math.sin(v * 0.35 + sd), v * 0.17, p.seed + 2, 3)
  const clump = fbm(u * 0.65 + 9, v * 0.65, p.seed + 3, 2)
  const dens = 0.2 + 0.74 * leaf
  const leafy = smoothstep(level(dens) - 0.07, level(dens) + 0.07, st * 0.75 + clump * 0.25)
  // bare, it is a haze of hanging twigs, streaked but unbroken; clumps belong to leaves
  const bare = 0.22 + 0.4 * smoothstep(0.35, 0.75, st)
  const la = inside * (leafy * leaf + bare * (1 - leaf))
  const gold = s.willowGold
  // narrow leaves, grey-green with silver undersides; yellow in November
  const lr = 0.085 + (0.21 - 0.085) * gold
  const lg = 0.125 + (0.175 - 0.125) * gold
  const lb = 0.058 + (0.035 - 0.058) * gold
  // bare: the young twigs are a warm olive-gold
  const tr = 0.17, tg = 0.14, tb = 0.07
  const bright = 0.78 + 0.5 * (st - 0.5)
  const fr = (tr + (lr - tr) * leaf) * bright
  const fg = (tg + (lg - tg) * leaf) * bright
  const fb = (tb + (lb - tb) * leaf) * bright
  const ta = trunk * (1 - la)
  const a = la + ta
  if (a <= 0.001) return none(o)
  const [nx, ny] = crownNormal(u, Math.max(v, vc - 0.15 * h * curtain), 0, vc, R, rv, 0.45 * (clump - 0.5))
  const ao = curtain ? 0.42 + 0.58 * smoothstep(0.32, 0.72, st) : 0.6 + 0.4 * smoothstep(0.3, 0.7, clump)
  put(o, a, (fr * la + 0.05 * ta) / a, (fg * la + 0.042 * ta) / a, (fb * la + 0.036 * ta) / a, nx, curtain ? 0.05 + 0.15 * ny : ny, 0.55 * leaf + 0.15, ao, curtain * (0.35 + 0.35 * leaf))
}

function poplar(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const vn = v / p.h
  if (vn <= 0 || vn >= 1.02) return none(o)
  const sd = p.seed * 3.7
  const n = fbm(u * 0.55 + sd, v * 0.22, p.seed, 3)
  const prof = vn < 0.1 ? 0 : Math.pow(Math.sin(Math.PI * Math.min(1, (vn - 0.1) / 0.92 + 0.08)), 0.7)
  const halfW = (p.w / 2) * prof
  const inside = 1 - smoothstep(halfW * 0.7, halfW * 1.08, Math.abs(u) + (n - 0.5) * 0.9)
  const trunk = vn < 0.75 && Math.abs(u) < 0.22 * (1 - vn) + 0.05 ? 1 : 0
  if (inside <= 0.001 && !trunk) return none(o)
  const tex = fbm(u * 3.2 + sd, v * 0.45, p.seed + 1, 3)
  const leaf = s.deciduousLeaf
  const la = inside * (leaf > 0.05 ? smoothstep(level(0.25 + 0.7 * leaf) - 0.07, level(0.25 + 0.7 * leaf) + 0.07, tex) : 0) + inside * (1 - leaf) * (0.26 + 0.3 * (tex - 0.3))
  const gold = s.deciduousGold * leaf
  const lr = 0.05 + 0.3 * gold, lg = 0.085 + 0.14 * gold, lb = 0.025
  const br = 0.13, bg = 0.1, bb = 0.092
  const fr = br + (lr - br) * leaf, fg = bg + (lg - bg) * leaf, fb = bb + (lb - bb) * leaf
  const ta = trunk * (1 - la)
  const a = Math.min(1, la + ta)
  if (a <= 0.001) return none(o)
  const bright = 0.8 + 0.45 * (tex - 0.5)
  put(o, a, ((fr * la) / a) * bright + (0.06 * ta) / a, ((fg * la) / a) * bright + (0.05 * ta) / a, ((fb * la) / a) * bright + (0.05 * ta) / a, (u / Math.max(halfW, 0.3)) * 0.8, 0.1, 0.4 * leaf, 0.55 + 0.45 * tex, 0.25)
}

/** Whether (u, y) lies on a limb from (x0, y0) to (x1, y1) whose half-width tapers from r0 to r1. */
function limbAt(u: number, y: number, x0: number, y0: number, x1: number, y1: number, r0: number, r1: number): boolean {
  const ex = x1 - x0
  const ey = y1 - y0
  const t = Math.max(0, Math.min(1, ((u - x0) * ex + (y - y0) * ey) / (ex * ex + ey * ey)))
  // a slight bow, so limbs are not ruled lines
  const bow = 0.06 * Math.sin(Math.PI * t) * Math.hypot(ex, ey)
  const l = Math.hypot(ex, ey) || 1
  const d = Math.hypot(u - x0 - ex * t + (ey / l) * bow, y - y0 - ey * t - (ex / l) * bow)
  return d < r0 + (r1 - r0) * t
}

function tree(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const h = p.h
  const R = p.w / 2
  const vc = 0.62 * h
  const rv = 0.4 * h
  const sd = p.seed * 5.3
  const n = fbm(u * 0.28 + sd, v * 0.28, p.seed, 3)
  const e = (u / R) ** 2 + ((v - vc) / rv) ** 2 + (n - 0.5) * 0.7
  const leaf = s.deciduousLeaf
  const inside = 1 - smoothstep(0.78, 1.06, e)
  const trunk = v < 0.5 * h && Math.abs(u - 0.3 * Math.sin(v * 0.2 + sd)) < 0.28 * (1 - v / h) + 0.08 ? 1 : 0
  // bare limbs: five from the top of the trunk, each forking twice, tapering toward the crown's edge
  let limb = 0
  if (leaf < 0.95 && e < 1.15) {
    const by = 0.42 * h
    const k0 = h / 10
    const y = v - by
    for (let k = 0; k < 5 && !limb; k++) {
      const ang = Math.PI * (0.14 + (0.72 * (k + 0.7 * hash2(k, p.seed, 21))) / 5)
      const f = 0.5 + 0.15 * hash2(k, p.seed, 22)
      const fx = Math.cos(ang) * R * 0.85 * f
      const fy = (vc + Math.sin(ang) * rv * 0.75 - by) * f
      if (limbAt(u, y, 0, 0, fx, fy, 0.075 * k0, 0.045 * k0)) limb = 1
      for (let m = 0; m < 2 && !limb; m++) {
        const a2 = ang + (m ? 1 : -1) * (0.22 + 0.25 * hash2(k, p.seed + m, 23))
        const len = 0.55 + 0.2 * hash2(k, p.seed + m, 24)
        const ex = fx + Math.cos(a2) * R * 0.85 * len
        const ey = fy + Math.sin(a2) * rv * 0.75 * len
        if (limbAt(u, y, fx, fy, ex, ey, 0.04 * k0, 0.015 * k0)) limb = 1
      }
    }
  }
  if (inside <= 0.001 && !trunk && !limb) return none(o)
  const clump = fbm(u * 0.55 + sd, v * 0.55, p.seed + 1, 3)
  const twig = fbm(u * 2.6 + sd, v * 2.6, p.seed + 2, 3)
  // a crown in full leaf has only small holes; the gaps grow as it thins
  const lv = level(0.4 + 0.7 * leaf)
  const leafA = smoothstep(lv - 0.06, lv + 0.06, clump * 0.45 + twig * 0.55)
  // twigs thin out toward the crown's edge, with no outline: a violet-brown haze the sky shows through
  const bareA = (1 - smoothstep(0.15, 1.05, e)) * (0.3 + 0.45 * smoothstep(0.25, 0.7, twig))
  const la = inside * leafA * leaf + bareA * (1 - leaf) * (1 - leafA * leaf)
  const gold = s.deciduousGold * leaf
  const shift = hash2(p.seed, 3, 7)
  const lr = 0.045 + 0.02 * shift + 0.3 * gold, lg = 0.08 + 0.025 * shift + 0.1 * gold, lb = 0.022 + 0.01 * shift
  const br = 0.085, bg = 0.07, bb = 0.08
  const fr = br + (lr - br) * leaf, fg = bg + (lg - bg) * leaf, fb = bb + (lb - bb) * leaf
  const wood = Math.max(trunk, limb * (1 - leaf)) * (1 - la)
  const a = Math.min(1, la + wood)
  if (a <= 0.001) return none(o)
  const bright = 0.75 + 0.55 * (clump - 0.5)
  const [nx, ny] = crownNormal(u, v, 0, vc, R, rv, 0.5 * (clump - 0.5))
  put(o, a, ((fr * la) / a) * bright + (0.055 * wood) / a, ((fg * la) / a) * bright + (0.048 * wood) / a, ((fb * la) / a) * bright + (0.045 * wood) / a, nx, ny, 0.35 * leaf, 0.5 + 0.5 * smoothstep(0.3, 0.7, clump), 0)
}

function bamboo(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const vn = v / p.h
  if (vn <= 0.02 || vn >= 1.05) return none(o)
  const sd = p.seed * 2.9
  const halfW = (p.w / 2) * (0.22 + 0.78 * Math.pow(Math.sin(Math.PI * Math.min(1, vn * 0.92)), 0.6))
  const n = fbm(u * 0.8 + sd, v * 0.6, p.seed, 2)
  const inside = 1 - smoothstep(halfW * 0.7, halfW * 1.1, Math.abs(u) + (n - 0.5) * 0.6)
  if (inside <= 0.001) return none(o)
  // a feathery mass of small leaves: small holes, the texture in the light rather than the outline
  const tex = fbm(u * 3.4 + sd, v * 2.6, p.seed + 1, 3)
  const a = inside * (0.72 + 0.28 * smoothstep(0.3, 0.5, tex))
  const culm = Math.abs(((u * 2.6 + sd) % 1) - 0.5) < 0.035 && vn < 0.85 ? 1 : 0
  if (a <= 0.001 && !culm) return none(o)
  const lush = 0.75 + 0.25 * s.grass
  const bright = 0.75 + 0.6 * (tex - 0.5)
  const aa = Math.max(a, culm * 0.9)
  put(o, aa, 0.085 * lush * bright, 0.15 * lush * bright, 0.04 * bright, (u / Math.max(halfW, 0.2)) * 0.7, 0.25, 0.5, 0.55 + 0.45 * tex, 0.3)
}

function shrub(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const h = p.h
  const R = p.w / 2
  if (v < 0) return none(o)
  const sd = p.seed * 4.1
  // a mound of leaf clusters with a ragged edge; solid, as evergreens are
  const n = fbm(u * 1.1 + sd, v * 1.1, p.seed, 3)
  const e = (u / R) ** 2 + ((v - 0.35 * h) / (0.65 * h)) ** 2
  const inside = 1 - smoothstep(0.76, 1.0, e + (n - 0.5) * 0.6)
  if (inside <= 0.001) return none(o)
  const tex = fbm(u * 3.2 + sd, v * 3.2, p.seed + 1, 3)
  // a third of them are deciduous azaleas, red in autumn and twiggy in winter
  const azalea = p.seed % 3 === 0
  const leaf = azalea ? s.deciduousLeaf : 1
  const a = inside * (leaf + (1 - leaf) * (0.3 + 0.45 * smoothstep(0.35, 0.7, tex)))
  const gold = azalea ? s.deciduousGold * leaf : 0
  let r = azalea ? 0.04 + 0.2 * gold : 0.024
  let g = azalea ? 0.07 - 0.035 * gold : 0.05
  let b = azalea ? 0.022 : 0.024
  if (azalea) {
    r += (0.085 - r) * (1 - leaf)
    g += (0.068 - g) * (1 - leaf)
    b += (0.06 - b) * (1 - leaf)
  }
  const bright = 0.62 + 0.8 * (tex - 0.5) + 0.12 * (n - 0.5)
  r *= bright
  g *= bright
  b *= bright
  if (s.rhodoFlower > 0.02) {
    // trusses: separate round heads of flowers scattered over the outer leaves, never a pattern
    const cell = 0.34
    const ci = Math.floor(u / cell)
    const cj = Math.floor(v / cell)
    const key = p.seed * 31
    let fl = 0
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const i = ci + di + key
        const j = cj + dj
        if (hash2(i, j, 71) > 0.7 * s.rhodoFlower) continue
        const cx = (ci + di + 0.5 + 0.6 * (hash2(i, j, 72) - 0.5)) * cell
        const cy = (j + 0.5 + 0.6 * (hash2(i, j, 73) - 0.5)) * cell
        const rr = 0.09 + 0.06 * hash2(i, j, 74)
        fl = Math.max(fl, 1 - smoothstep(0.55, 1.0, Math.hypot(u - cx, v - cy) / rr + (tex - 0.5) * 0.4))
      }
    fl *= smoothstep(0.25, 0.55, tex) * (1 - smoothstep(0.7, 1.0, e))
    const kind = p.seed % 4
    const fc = kind === 0 ? [0.6, 0.17, 0.32] : kind === 1 ? [0.36, 0.17, 0.46] : kind === 2 ? [0.72, 0.68, 0.62] : [0.55, 0.07, 0.09]
    r += (fc[0] - r) * fl
    g += (fc[1] - g) * fl
    b += (fc[2] - b) * fl
  }
  const [nx, ny] = crownNormal(u, v, 0, 0.35 * h, R, 0.65 * h, 0.8 * (tex - 0.5))
  const ao = (0.45 + 0.55 * smoothstep(0.3, 0.7, tex)) * (0.6 + 0.4 * smoothstep(0, 0.5 * h, v))
  put(o, a, r, g, b, nx, ny, 0.2, ao, 0)
}

function yew(p: Shape, u: number, v: number, _s: Season, o: Sample): void {
  const vn = v / p.h
  if (vn <= 0 || vn >= 1) return none(o)
  const halfW = (p.w / 2) * Math.pow(1 - vn, 0.85) * (vn < 0.04 ? 0.4 : 1)
  const n = fbm(u * 1.1 + p.seed, v * 1.1, p.seed, 2)
  const inside = 1 - smoothstep(halfW * 0.78, halfW * 1.05, Math.abs(u) + (n - 0.5) * 0.35)
  if (inside <= 0.001) return none(o)
  const tex = fbm(u * 2.2 + p.seed, v * 2.2, p.seed + 1, 3)
  const bright = 0.7 + 0.6 * (tex - 0.5)
  put(o, inside, 0.016 * bright, 0.034 * bright, 0.018 * bright, (u / Math.max(halfW, 0.2)) * 0.75, 0.3, 0.05, 0.5 + 0.5 * tex, 0)
}

function iris(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const leafH = p.h * (0.22 + 0.78 * s.irisLeaf)
  if (v <= 0 || v > p.h * 1.15) return none(o)
  // sword leaves fanning up and out from the clump
  const fan = u / (0.12 + (v / Math.max(leafH, 0.2)) * (p.w / 2))
  if (Math.abs(fan) > 1.05) return none(o)
  const blade = Math.floor(fan * 7 + 7.5)
  const top = leafH * (0.65 + 0.35 * hash2(blade, p.seed, 3))
  const stripe = Math.abs(fan * 7 + 7.5 - blade - 0.5)
  let a = v < top && stripe < 0.36 ? 1 - smoothstep(top * 0.92, top, v) * 0.6 : 0
  const live = s.irisLeaf
  let r = 0.07 + 0.08 * (1 - live), g = 0.12 - 0.03 * (1 - live), b = 0.06 - 0.02 * (1 - live)
  if (s.irisFlower > 0.05) {
    const fh = leafH * 1.05
    const fx = hash2(blade, p.seed, 9)
    if (fx < 0.45 * s.irisFlower && Math.abs(v - fh) < 0.09 && stripe < 0.48) {
      a = 1
      r = 0.2
      g = 0.13
      b = 0.42
    }
  }
  if (a <= 0) return none(o)
  put(o, a, r, g, b, fan * 0.6, 0.2, 0.45 * live, 0.65 + 0.35 * (v / Math.max(top, 0.1)), 0.75)
}

function reeds(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  if (v <= 0 || v > p.h) return none(o)
  const x = u * 5.5 + p.seed * 0.37
  const k = Math.floor(x)
  const top = p.h * (0.55 + 0.45 * hash2(k, p.seed, 5))
  const lean = (hash2(k, p.seed, 6) - 0.5) * 0.25 * v
  const f = x + lean * 5.5 - k
  if (v > top || Math.abs(f - 0.5) > 0.16 || Math.abs(u) > p.w / 2) return none(o)
  const straw = s.reedsStraw
  put(o, 0.95, 0.09 + (0.3 - 0.09) * straw, 0.15 + (0.25 - 0.15) * straw, 0.05 + (0.13 - 0.05) * straw, 0, 0.1, 0.5, 0.75, 0.85)
}

function wisteria(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  const half = p.half ?? p.w / 2
  const rise = p.rise ?? 0
  if (Math.abs(u) > half) return none(o)
  // the trellis top follows the bridge's arch
  const arch = rise * (1 - (u / half) ** 2) - rise
  const vv = v - arch
  if (vv < -1.2 || vv > p.h) return none(o)
  const leaf = s.wisteriaLeaf
  const n = fbm(u * 1.4 + p.seed, vv * 1.4, p.seed, 3)
  // a young vine in 1903: clumps along the frame, thin between them
  const clumps = fbm(u * 0.35 + 4, 0.3, p.seed + 1, 2)
  const body = vv > 0.1 * p.h && vv < p.h * (0.75 + 0.25 * clumps) ? 1 : 0
  let a = body * smoothstep(0.5 - 0.12 * leaf * clumps, 0.56 - 0.12 * leaf * clumps, n) * (0.25 + 0.75 * leaf) * smoothstep(0.35, 0.55, clumps)
  let r = 0.06 + 0.07 * (1 - leaf), g = 0.11 - 0.03 * (1 - leaf), b = 0.03 + 0.03 * (1 - leaf)
  if (s.wisteriaFlower > 0.02 && vv < p.h * 0.5) {
    const rac = fbm(u * 4.5 + p.seed, vv * 1.1, p.seed + 7, 2)
    const fl = smoothstep(0.62 - 0.1 * s.wisteriaFlower, 0.66 - 0.1 * s.wisteriaFlower, rac) * s.wisteriaFlower * smoothstep(0.3, 0.5, clumps)
    if (fl > a * 0.5) {
      a = Math.max(a, fl)
      r = 0.4
      g = 0.31
      b = 0.6
    }
  }
  if (a <= 0.001) return none(o)
  put(o, a, r, g, b, 0, 0.3, 0.4 * leaf, 0.55 + 0.45 * n, 0.2)
}

export function shadePlant(p: Shape, u: number, v: number, s: Season, o: Sample): void {
  switch (p.kind) {
    case "willow": return willow(p, u, v, s, o)
    case "poplar": return poplar(p, u, v, s, o)
    case "tree": return tree(p, u, v, s, o)
    case "bamboo": return bamboo(p, u, v, s, o)
    case "shrub": return shrub(p, u, v, s, o)
    case "yew": return yew(p, u, v, s, o)
    case "iris": return iris(p, u, v, s, o)
    case "reeds": return reeds(p, u, v, s, o)
    case "wisteria": return wisteria(p, u, v, s, o)
  }
}

/** The billboard's extent in (u, v), generous enough for ragged edges. */
export function extent(p: Shape): { u0: number; u1: number; v0: number; v1: number } {
  if (p.kind === "wisteria") return { u0: -(p.half ?? p.w / 2), u1: p.half ?? p.w / 2, v0: -(p.rise ?? 0) - 1.3, v1: p.h + 0.2 }
  const m = p.kind === "willow" || p.kind === "tree" ? 1.12 : 1.1
  return { u0: (-p.w / 2) * m - 0.3, u1: (p.w / 2) * m + 0.3, v0: 0, v1: p.h * 1.12 + 0.3 }
}

/** Crown ellipsoid for shadows, and how much light it stops. */
export function crown(p: Plant, s: Season): { cy: number; ry: number; rx: number; density: number } | null {
  switch (p.kind) {
    case "willow": return { cy: 0.55 * p.h, ry: 0.45 * p.h, rx: p.w * 0.45, density: 0.25 + 0.6 * s.willowLeaf }
    case "tree": return { cy: 0.62 * p.h, ry: 0.4 * p.h, rx: p.w * 0.45, density: 0.2 + 0.68 * s.deciduousLeaf }
    case "poplar": return { cy: 0.55 * p.h, ry: 0.45 * p.h, rx: p.w * 0.42, density: 0.18 + 0.62 * s.deciduousLeaf }
    case "bamboo": return { cy: 0.55 * p.h, ry: 0.45 * p.h, rx: p.w * 0.45, density: 0.7 }
    case "yew": return { cy: 0.45 * p.h, ry: 0.5 * p.h, rx: p.w * 0.4, density: 0.95 }
    case "shrub": return { cy: 0.4 * p.h, ry: 0.6 * p.h, rx: p.w * 0.45, density: 0.85 }
    default: return null
  }
}
