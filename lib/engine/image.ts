// Small image helpers for the planner: OKLab images, blurs, resampling and the structure tensor.
// None of this runs on replay, so it may use Math built-ins freely.
import { decode8 } from "./km"
import { linearToOklab } from "./color"

export interface LabImage {
  w: number
  h: number
  /** L, a, b per pixel */
  data: Float32Array
}

export interface RGBImage {
  w: number
  h: number
  /** 8-bit sRGB, 3 or 4 channels */
  data: Uint8Array | Uint8ClampedArray
  channels: number
}

/** Area-average resample of 8-bit sRGB into OKLab at the given size (averaging in linear light). */
export function toLab(img: RGBImage, w: number, h: number): LabImage {
  const out = new Float32Array(w * h * 3)
  const sx = img.w / w
  const sy = img.h / h
  const lin = new Float64Array(3)
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y * sy)
    const yb = Math.max(ya + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < w; x++) {
      const xa = Math.floor(x * sx)
      const xb = Math.max(xa + 1, Math.floor((x + 1) * sx))
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let yy = ya; yy < yb && yy < img.h; yy++) {
        for (let xx = xa; xx < xb && xx < img.w; xx++) {
          const o = (yy * img.w + xx) * img.channels
          r += decode8(img.data[o])
          g += decode8(img.data[o + 1])
          b += decode8(img.data[o + 2])
          n++
        }
      }
      lin[0] = r / n
      lin[1] = g / n
      lin[2] = b / n
      linearToOklab(lin[0], lin[1], lin[2], out, (y * w + x) * 3)
    }
  }
  return { w, h, data: out }
}

/** In-place-safe box blur of an interleaved float image (c channels), radius r, applied `passes` times. */
export function boxBlur(src: Float32Array, w: number, h: number, c: number, r: number, passes = 3): Float32Array {
  let a = Float32Array.from(src)
  if (r < 0.5) return a
  const R = Math.max(1, Math.round(r))
  let b = new Float32Array(a.length)
  const acc = new Float64Array(c)
  for (let p = 0; p < passes; p++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      acc.fill(0)
      const row = y * w
      for (let x = -R; x <= R; x++) {
        const xx = x < 0 ? 0 : x >= w ? w - 1 : x
        for (let k = 0; k < c; k++) acc[k] += a[(row + xx) * c + k]
      }
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < c; k++) b[(row + x) * c + k] = acc[k] / (2 * R + 1)
        const xo = x - R < 0 ? 0 : x - R
        const xi = x + R + 1 >= w ? w - 1 : x + R + 1
        for (let k = 0; k < c; k++) acc[k] += a[(row + xi) * c + k] - a[(row + xo) * c + k]
      }
    }
    ;[a, b] = [b, a]
    // vertical
    for (let x = 0; x < w; x++) {
      acc.fill(0)
      for (let y = -R; y <= R; y++) {
        const yy = y < 0 ? 0 : y >= h ? h - 1 : y
        for (let k = 0; k < c; k++) acc[k] += a[(yy * w + x) * c + k]
      }
      for (let y = 0; y < h; y++) {
        for (let k = 0; k < c; k++) b[(y * w + x) * c + k] = acc[k] / (2 * R + 1)
        const yo = y - R < 0 ? 0 : y - R
        const yi = y + R + 1 >= h ? h - 1 : y + R + 1
        for (let k = 0; k < c; k++) acc[k] += a[(yi * w + x) * c + k] - a[(yo * w + x) * c + k]
      }
    }
    ;[a, b] = [b, a]
  }
  return a
}

/** Box radius whose three-pass blur approximates a Gaussian of this sigma. */
export function radiusForSigma(sigma: number): number {
  return Math.sqrt((sigma * sigma * 4) / 3 + 0.25) - 0.5
}

export function blurLab(img: LabImage, sigma: number): LabImage {
  return { w: img.w, h: img.h, data: boxBlur(img.data, img.w, img.h, 3, radiusForSigma(sigma)) }
}

export interface OrientationField {
  w: number
  h: number
  /** unit direction along the edges (cos, sin of the stroke angle) and coherence 0..1 */
  data: Float32Array
}

/** Stroke directions that run along edges, from the structure tensor of lightness at scale sigma. */
export function orientation(img: LabImage, sigma: number): OrientationField {
  const { w, h, data } = img
  const L = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) L[i] = data[i * 3]
  const Ls = boxBlur(L, w, h, 1, radiusForSigma(1))
  const J = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) {
    const ya = y > 0 ? y - 1 : y
    const yb = y < h - 1 ? y + 1 : y
    for (let x = 0; x < w; x++) {
      const xa = x > 0 ? x - 1 : x
      const xb = x < w - 1 ? x + 1 : x
      const gx = Ls[y * w + xb] - Ls[y * w + xa]
      const gy = Ls[yb * w + x] - Ls[ya * w + x]
      const o = (y * w + x) * 3
      J[o] = gx * gx
      J[o + 1] = gx * gy
      J[o + 2] = gy * gy
    }
  }
  const Jb = boxBlur(J, w, h, 3, radiusForSigma(sigma))
  const out = new Float32Array(w * h * 3)
  for (let i = 0; i < w * h; i++) {
    const a = Jb[i * 3]
    const b = Jb[i * 3 + 1]
    const c = Jb[i * 3 + 2]
    const tr = a + c
    const det = Math.sqrt((a - c) * (a - c) + 4 * b * b)
    const l1 = (tr + det) / 2
    const l2 = (tr - det) / 2
    const coh = tr > 1e-9 ? (l1 - l2) / (l1 + l2 + 1e-9) : 0
    // gradient direction is the major eigenvector; edges run perpendicular to it
    const theta = 0.5 * Math.atan2(2 * b, a - c) + Math.PI / 2
    out[i * 3] = Math.cos(theta)
    out[i * 3 + 1] = Math.sin(theta)
    // (a running-sum blur can leave a flat region's trace a hair below zero, and sqrt of that is NaN)
    out[i * 3 + 2] = coh * Math.min(1, Math.sqrt(tr > 0 ? tr : 0) * 40)
  }
  return { w, h, data: out }
}
