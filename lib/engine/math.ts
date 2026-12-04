// Deterministic arithmetic for everything a replay touches.
//
// A stroke log has to replay to the same pixels in Node on the server and in any browser.
// IEEE-754 fixes the result of + - * / and Math.sqrt, and JavaScript forbids fused
// multiply-adds, so those agree everywhere. Math.exp, Math.pow, Math.sin and friends are only
// required to be "implementation-approximated" and do differ in the last bit between engines,
// so the replay path never calls them. It uses the functions below instead.

const POW2_BIAS = 1100
const POW2 = new Float64Array(2 * POW2_BIAS)
{
  // Powers of two are exact in binary64, so repeated doubling and halving builds them exactly.
  let v = 1
  for (let k = 0; k < POW2_BIAS; k++) {
    POW2[POW2_BIAS + k] = v
    v *= 2
  }
  v = 1
  for (let k = 0; k < POW2_BIAS; k++) {
    POW2[POW2_BIAS - k] = v
    v /= 2
  }
}

const LN2_HI = 0.6931471803691238
const LN2_LO = 1.9082149292705877e-10
const INV_LN2 = 1.4426950408889634
const C2 = 1 / 2
const C3 = 1 / 6
const C4 = 1 / 24
const C5 = 1 / 120
const C6 = 1 / 720
const C7 = 1 / 5040
const C8 = 1 / 40320
const C9 = 1 / 362880
const C10 = 1 / 3628800
const C11 = 1 / 39916800
const C12 = 1 / 479001600

/** e^x, accurate to about 1e-15 relative, identical in every engine. */
export function dexp(x: number): number {
  if (x > 709) return Infinity
  if (x < -745) return 0
  const k = Math.floor(x * INV_LN2 + 0.5)
  const r = x - k * LN2_HI - k * LN2_LO
  const p =
    1 + r * (1 + r * (C2 + r * (C3 + r * (C4 + r * (C5 + r * (C6 + r * (C7 + r * (C8 + r * (C9 + r * (C10 + r * (C11 + r * C12)))))))))))
  return p * POW2[POW2_BIAS + k]
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** A 32-bit integer hash of two integers (murmur3 finalizer). */
export function hash2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be59b) | 0, 0xc2b2ae35)
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

export function hash3(a: number, b: number, c: number): number {
  return hash2(hash2(a, b) | 0, c)
}

/** Uniform in [0, 1) from a 32-bit hash. */
export function unit(h: number): number {
  return (h >>> 8) / 16777216
}

/** Smooth 1D value noise in [0, 1). */
export function noise1(seed: number, x: number): number {
  const i = Math.floor(x)
  const f = x - i
  const a = unit(hash2(seed, i))
  const b = unit(hash2(seed, i + 1))
  const t = f * f * (3 - 2 * f)
  return a + (b - a) * t
}

/** Smooth 2D value noise in [0, 1). */
export function noise2(seed: number, x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const tx = fx * fx * (3 - 2 * fx)
  const ty = fy * fy * (3 - 2 * fy)
  const a = unit(hash3(seed, ix, iy))
  const b = unit(hash3(seed, ix + 1, iy))
  const c = unit(hash3(seed, ix, iy + 1))
  const d = unit(hash3(seed, ix + 1, iy + 1))
  const ab = a + (b - a) * tx
  const cd = c + (d - c) * tx
  return ab + (cd - ab) * ty
}

/** x^32 by repeated squaring (the varnish sheen exponent). */
export function pow32(x: number): number {
  const a = x * x
  const b = a * a
  const c = b * b
  const d = c * c
  return d * d
}

/** A seeded generator for the planner (not the replay). mulberry32. */
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
