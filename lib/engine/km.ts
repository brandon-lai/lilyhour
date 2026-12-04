// Kubelka–Munk colour for a film of mixed pigments over the canvas ground.
//
// Every pixel of the canvas holds a mixture (volume fractions of the nine pigments) and a film
// thickness. Absorption K and scattering S mix linearly with the fractions, band by band; the
// film's reflectance over the ground comes from Kubelka's hyperbolic solution; Saunderson's
// correction turns the internal reflectance into what a viewer sees; a fitted matrix turns the
// ten bands into linear sRGB. Constants come from scripts/km/fit_pigments.py (see CREDITS.md).
import { BANDS, PIGMENT_DATA, RGB_FROM_BANDS, SAUNDERSON } from "./pigments.generated"
import { dexp } from "./math"
import { DECODE, ENCODE_STEPS } from "./srgb.generated"

export const NB = BANDS
export const NP = PIGMENT_DATA.length
export const PIGMENTS = PIGMENT_DATA.map((p, i) => ({ index: i, id: p.id, name: p.name }))
export type PigmentId = (typeof PIGMENT_DATA)[number]["id"]
export const WHITE = 0

export const KT = new Float64Array(NP * NB)
export const ST = new Float64Array(NP * NB)
for (let i = 0; i < NP; i++) {
  for (let b = 0; b < NB; b++) {
    KT[i * NB + b] = PIGMENT_DATA[i].K[b]
    ST[i * NB + b] = PIGMENT_DATA[i].S[b]
  }
}

const M = new Float64Array(3 * NB)
for (let r = 0; r < 3; r++) for (let b = 0; b < NB; b++) M[r * NB + b] = RGB_FROM_BANDS[r][b]

export function pigmentIndex(id: string): number {
  const i = PIGMENT_DATA.findIndex((p) => p.id === id)
  if (i < 0) throw new Error(`unknown pigment ${id}`)
  return i
}

/** Reflectance of an opaque (infinitely thick) film. Written as 1/(1 + r + sqrt(r^2 + 2r)), which is exact and never cancels. */
export function rInf(k: number, s: number): number {
  const r = k / s
  return 1 / (1 + r + Math.sqrt(r * r + 2 * r))
}

/** Internal reflectance of a film of thickness x over a background of internal reflectance rg. */
export function layerR(k: number, s: number, x: number, rg: number): number {
  if (x <= 0) return rg
  const beta = Math.sqrt(k * (k + 2 * s))
  const z = beta * x
  if (z > 18) return rInf(k, s)
  let sh: number
  let ch: number
  if (z < 0.02) {
    const z2 = z * z
    sh = x * (1 + z2 / 6 + (z2 * z2) / 120)
    ch = 1 + z2 / 2 + (z2 * z2) / 24
  } else {
    const e = dexp(z)
    const ei = 1 / e
    sh = (e - ei) / (2 * beta)
    ch = (e + ei) / 2
  }
  return ((s - rg * (s + k)) * sh + rg * ch) / ((s + k - rg * s) * sh + ch)
}

const K2 = SAUNDERSON.k2
const SAUND = (1 - SAUNDERSON.k1) * (1 - K2)
const SHEEN = SAUNDERSON.sheen
/** What a viewer sees, given the internal reflectance: Saunderson's correction with a soft sheen. */
export function displayR(ri: number): number {
  return SHEEN + (SAUND * ri) / (1 - K2 * ri)
}

/** Inverse of displayR, for turning a measured or rendered colour into an internal reflectance. */
export function internalR(rd: number): number {
  const y = rd - SHEEN
  return y <= 0 ? 0 : y / (SAUND + K2 * y)
}

/** K and S of a mixture (fractions c[off .. off + NP), summing to 1). */
export function mixKS(c: ArrayLike<number>, off: number, K: Float64Array, S: Float64Array): void {
  for (let b = 0; b < NB; b++) {
    K[b] = 0
    S[b] = 0
  }
  for (let i = 0; i < NP; i++) {
    const ci = c[off + i]
    if (ci === 0) continue
    const o = i * NB
    for (let b = 0; b < NB; b++) {
      K[b] += ci * KT[o + b]
      S[b] += ci * ST[o + b]
    }
  }
}

/** Displayed band reflectances to linear sRGB. */
export function bandsToLinear(R: ArrayLike<number>, out: Float64Array, o = 0): void {
  for (let r = 0; r < 3; r++) {
    let v = 0
    const mo = r * NB
    for (let b = 0; b < NB; b++) v += M[mo + b] * R[b]
    out[o + r] = v < 0 ? 0 : v > 1 ? 1 : v
  }
}

/** Linear [0, 1] to an 8-bit sRGB code, by binary search over frozen thresholds. */
export function encode8(v: number): number {
  let lo = 0
  let hi = 255
  // ENCODE_STEPS is increasing; find how many steps v has passed.
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ENCODE_STEPS[mid] <= v) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function decode8(v: number): number {
  return DECODE[v]
}

// The ground: a commercially primed canvas, lead white with a little warmth, treated as opaque.
// Monet bought ready-primed canvases with light grounds (see SOURCES.md); a warm off-white is
// modelled with palette pigments so it obeys the same physics as the paint.
export const GROUND_MIX: Record<string, number> = { lead_white: 0.9979, cadmium_yellow: 0.0015, vermilion: 0.0005, cobalt_blue: 0.0001 }
export const GROUND_R = new Float64Array(NB)
{
  const c = new Float64Array(NP)
  for (const [id, f] of Object.entries(GROUND_MIX)) c[pigmentIndex(id)] = f
  const K = new Float64Array(NB)
  const S = new Float64Array(NB)
  mixKS(c, 0, K, S)
  for (let b = 0; b < NB; b++) GROUND_R[b] = rInf(K[b], S[b])
}

const tmpK = new Float64Array(NB)
const tmpS = new Float64Array(NB)
const tmpR = new Float64Array(NB)

/**
 * Linear sRGB of a film: mixture c at offset off, thickness x (KM units), over a ground whose
 * internal reflectance is the ground's times groundShade (the weave's shadowed gaps).
 */
export function filmLinear(c: ArrayLike<number>, off: number, x: number, groundShade: number, out: Float64Array, o = 0): void {
  mixKS(c, off, tmpK, tmpS)
  for (let b = 0; b < NB; b++) tmpR[b] = displayR(layerR(tmpK[b], tmpS[b], x, GROUND_R[b] * groundShade))
  bandsToLinear(tmpR, out, o)
}

/** Linear sRGB of the paint as an opaque masstone. */
export function masstoneLinear(c: ArrayLike<number>, off: number, out: Float64Array, o = 0): void {
  mixKS(c, off, tmpK, tmpS)
  for (let b = 0; b < NB; b++) tmpR[b] = displayR(rInf(tmpK[b], tmpS[b]))
  bandsToLinear(tmpR, out, o)
}
