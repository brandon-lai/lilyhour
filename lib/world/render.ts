// His view: what he sees from an easel position at one instant, rendered on the CPU.
//
// Vercel's functions have no GPU and no WebGL, so headless three.js (the PRD's suggestion) cannot
// run where the tick runs. This is a small ray caster in plain TypeScript instead: the pond and its
// banks are analytic surfaces, plants are camera-facing billboards with procedural shading, the
// footbridge is a set of capsules, and the water reflects a second render from a mirrored camera.
// It is not photoreal and does not try to be. What it must carry is the light: the sun's angle and
// colour by the hour, overcast against sun, mist on the pond, rain on the water, wind on the
// surface, reflections, and the season.
//
// Radiance is linear and unitless (the sun gives about 5.5 on a surface facing it at noon in clear
// air); an exposure like a painter's eye adapting maps it to the reference image.
import type { Hints } from "../engine/painter"
import { BANK_Y, BRIDGE, PLANTS, inPond, pondHalf, pondZ, type Motif } from "./garden"
import { hazeColour, lighting, skyRadiance, type Env, type Light } from "./light"
import { fbm, hash2, smoothstep, vnoise } from "./noise"
import { crown, extent, shadePlant, type Sample, type Shape } from "./plants"
import type { Season } from "./season"
import { padsAt, slopeAt, type PadHit, type Slope } from "./water"

export interface Camera {
  x: number
  /** eye height above the water */
  y: number
  z: number
  /** degrees clockwise from north */
  yaw: number
  /** degrees, negative looks down */
  pitch: number
  /** horizontal field of view, degrees */
  fov: number
}

export function cameraFor(m: Motif): Camera {
  return { x: m.x, y: m.eye, z: m.z, yaw: m.yaw, pitch: m.pitch, fov: m.fov }
}

/** What each pixel shows, for perception and for the painter's stroke directions. */
export const KIND = { sky: 0, water: 1, ground: 2, foliage: 3, bridge: 4, backdrop: 5, pad: 6, flower: 7, bank: 8 } as const
export type Kind = (typeof KIND)[keyof typeof KIND]

export interface View {
  w: number
  h: number
  /** sRGB, 8 bits, row-major RGB */
  rgb: Uint8Array
  kind: Uint8Array
  /** 0..1, how strongly the passage at each pixel runs vertically (willow curtains, reeds) */
  vertical: Float32Array
  /** log-average scene radiance before exposure: how much light there is */
  luminance: number
  exposure: number
}

/** Where the garden ends: a ring of distant trees at this horizontal distance (m). */
const FAR = 95

// ---------------------------------------------------------------------------------------------
// Camera

export class Cam {
  readonly ox: number
  readonly oy: number
  readonly oz: number
  readonly fx: number
  readonly fy: number
  readonly fz: number
  readonly rx: number
  readonly rz: number
  readonly ux: number
  readonly uy: number
  readonly uz: number
  readonly tx: number
  readonly ty: number

  /**
   * A mirror camera sits as far below the water as the eye is above it, looking up as much as the
   * eye looks down. Its ray through a pixel is the eye's ray through the same pixel reflected in
   * still water, so the reflection of a calm pond is its image pixel for pixel.
   */
  constructor(
    c: Camera,
    readonly w: number,
    readonly h: number,
    mirror = false,
  ) {
    const yaw = (c.yaw * Math.PI) / 180
    const pitch = (c.pitch * Math.PI) / 180
    const fx = Math.sin(yaw) * Math.cos(pitch)
    const fy = Math.sin(pitch)
    const fz = Math.cos(yaw) * Math.cos(pitch)
    const rx = Math.cos(yaw)
    const rz = -Math.sin(yaw)
    const s = mirror ? -1 : 1
    this.ox = c.x
    this.oy = s * c.y
    this.oz = c.z
    this.fx = fx
    this.fy = s * fy
    this.fz = fz
    this.rx = rx
    this.rz = rz
    // up = forward x right
    this.ux = fy * rz
    this.uy = s * (fz * rx - fx * rz)
    this.uz = -fy * rx
    this.tx = Math.tan((c.fov * Math.PI) / 360)
    this.ty = (this.tx * h) / w
  }

  /** The unit ray through the centre of pixel (px, py). */
  ray(px: number, py: number, d: Float64Array): void {
    const sx = (((px + 0.5) / this.w) * 2 - 1) * this.tx
    const sy = (1 - ((py + 0.5) / this.h) * 2) * this.ty
    const x = this.fx + sx * this.rx + sy * this.ux
    const y = this.fy + sy * this.uy
    const z = this.fz + sx * this.rz + sy * this.uz
    const l = Math.sqrt(x * x + y * y + z * z)
    d[0] = x / l
    d[1] = y / l
    d[2] = z / l
  }

  /** Pixel coordinates and forward depth of a direction from the camera; false if behind it. */
  projectDir(x: number, y: number, z: number, out: Float64Array): boolean {
    const zc = x * this.fx + y * this.fy + z * this.fz
    if (zc <= 1e-4) return false
    const xc = x * this.rx + z * this.rz
    const yc = x * this.ux + y * this.uy + z * this.uz
    out[0] = ((xc / zc / this.tx + 1) / 2) * this.w - 0.5
    out[1] = ((1 - yc / zc / this.ty) / 2) * this.h - 0.5
    out[2] = zc
    return true
  }

  project(x: number, y: number, z: number, out: Float64Array): boolean {
    return this.projectDir(x - this.ox, y - this.oy, z - this.oz, out)
  }

  /** Radians per pixel at the centre. */
  get pixelAngle(): number {
    return (2 * this.tx) / this.w
  }
}

/** A render target: linear radiance, depth along the ray, and what was hit. */
interface Layer {
  w: number
  h: number
  col: Float32Array
  depth: Float32Array
  kind: Uint8Array
  vert: Float32Array
  /** rows outside [y0, y1) are not needed and are not rendered */
  y0: number
  y1: number
}

function layer(w: number, h: number): Layer {
  const depth = new Float32Array(w * h)
  depth.fill(Infinity)
  return { w, h, col: new Float32Array(w * h * 3), depth, kind: new Uint8Array(w * h), vert: new Float32Array(w * h), y0: 0, y1: h }
}

// ---------------------------------------------------------------------------------------------
// Shadows: tree crowns and the bridge deck as soft ellipsoids, found through a grid on the ground

interface Occluder {
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  density: number
  /** the plant's index in PLANTS, or -1 for the bridge */
  id: number
}

/** The footbridge's deck height above the water at z (it lands on both banks). */
export function deckY(z: number): number {
  const half = (BRIDGE.z1 - BRIDGE.z0) / 2
  const s = (z - BRIDGE.zc) / half
  return BANK_Y + BRIDGE.rise * Math.max(0, 1 - s * s)
}

const CELL = 6
const GRID_HALF = 150
const GRID_N = (GRID_HALF * 2) / CELL

class Shadows {
  private readonly cells: (Occluder[] | undefined)[] = []
  private readonly on: boolean
  private readonly sx: number
  private readonly sy: number
  private readonly sz: number

  constructor(L: Light, season: Season) {
    ;[this.sx, this.sy, this.sz] = L.sunDir
    this.on = L.elev > 0.8 && L.sunVis > 0.005
    if (!this.on) return
    PLANTS.forEach((p, i) => {
      const c = crown(p, season)
      if (c) this.add({ x: p.x, y: p.y + c.cy, z: p.z, rx: c.rx, ry: c.ry, rz: c.rx, density: c.density, id: i })
    })
    for (let z = BRIDGE.z0 + 0.4; z < BRIDGE.z1; z += 0.8) this.add({ x: BRIDGE.x, y: deckY(z) - 0.05, z, rx: 0.95, ry: 0.14, rz: 0.55, density: 0.95, id: -1 })
  }

  private add(o: Occluder): void {
    // Points whose way to the sun passes through o lie on the far side of it from the sun: from a
    // little toward the sun (for points up in the air) to where its shadow reaches the water.
    const hs = Math.hypot(this.sx, this.sz) || 1e-6
    const ux = this.sx / hs
    const uz = this.sz / hs
    const cot = hs / this.sy
    const ahead = Math.min(30, o.ry * cot)
    const reach = Math.min(GRID_HALF, (o.y + o.ry) * cot)
    const r = Math.max(o.rx, o.rz) + CELL * 0.75
    for (let s = -ahead; s <= reach + CELL * 0.5; s += CELL * 0.5) {
      const cx = o.x - ux * s
      const cz = o.z - uz * s
      const i0 = Math.floor((cx - r + GRID_HALF) / CELL)
      const i1 = Math.floor((cx + r + GRID_HALF) / CELL)
      const j0 = Math.floor((cz - r + GRID_HALF) / CELL)
      const j1 = Math.floor((cz + r + GRID_HALF) / CELL)
      for (let j = Math.max(0, j0); j <= Math.min(GRID_N - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(GRID_N - 1, i1); i++) {
          const k = j * GRID_N + i
          const list = this.cells[k] ?? (this.cells[k] = [])
          if (list[list.length - 1] !== o) list.push(o)
        }
    }
  }

  /** How much direct sun reaches (x, y, z), 0..1. `skip` is an occluder id that should not shade
   *  the point (a plant's own crown, or -1 for the bridge's own deck). */
  at(x: number, y: number, z: number, skip = -2): number {
    if (!this.on) return 1
    const i = Math.floor((x + GRID_HALF) / CELL)
    const j = Math.floor((z + GRID_HALF) / CELL)
    if (i < 0 || j < 0 || i >= GRID_N || j >= GRID_N) return 1
    const list = this.cells[j * GRID_N + i]
    if (!list) return 1
    let lit = 1
    for (let k = 0; k < list.length; k++) {
      const o = list[k]
      if (o.id === skip) continue
      const px = (x - o.x) / o.rx
      const py = (y - o.y) / o.ry
      const pz = (z - o.z) / o.rz
      const dx = this.sx / o.rx
      const dy = this.sy / o.ry
      const dz = this.sz / o.rz
      const a = dx * dx + dy * dy + dz * dz
      const b = px * dx + py * dy + pz * dz
      const c = px * px + py * py + pz * pz - 1
      const disc = b * b - a * c
      if (disc <= 0) continue
      const sq = Math.sqrt(disc)
      const t1 = (-b + sq) / a
      if (t1 <= 0) continue
      const t0 = Math.max(0, (-b - sq) / a)
      // the chord through the crown, as a share of its full depth in this direction
      const frac = ((t1 - t0) * Math.sqrt(a)) / 2
      const dapple = o.id < 0 ? 1 : 0.62 + 0.76 * vnoise(x * 0.85 + o.id * 7.1, z * 0.85 + y * 0.6, 61)
      const att = Math.min(1, o.density * smoothstep(0, 0.45, frac) * dapple)
      lit *= 1 - att
      if (lit < 0.01) return 0
    }
    return lit
  }
}

// ---------------------------------------------------------------------------------------------
// Air: haze over distance, and mist lying on the water

const MIST_H = 1.1
const hz = [0, 0, 0]

/**
 * Light lost and gained along the ray segment [t0, t1]. Haze thickens with distance; mist is
 * densest at the water and thins with height (a height fog), broken into drifting wisps. The sky
 * gets mist but not haze: the clear sky's own gradient already is the haze at infinity.
 */
function air(L: Light, c: Float32Array, o: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t0: number, t1: number, sky: boolean): void {
  // a mirror ray can meet the far bank before the water plane; no air lies between
  if (!(t1 > t0)) return
  const cosg = dx * L.sunDir[0] + dy * L.sunDir[1] + dz * L.sunDir[2]
  if (!sky) {
    const T = Math.exp(-L.beta * (t1 - t0))
    hazeColour(L, cosg, hz)
    c[o] = c[o] * T + hz[0] * (1 - T)
    c[o + 1] = c[o + 1] * T + hz[1] * (1 - T)
    c[o + 2] = c[o + 2] * T + hz[2] * (1 - T)
  }
  if (L.mist < 0.0005) return
  const y0 = Math.max(0, oy + dy * t0)
  const end = sky ? t0 + 400 : t1
  let tau: number
  if (Math.abs(dy) > 1e-3 && !(sky && dy < 0)) {
    const e0 = Math.exp(-y0 / MIST_H)
    const e1 = sky ? 0 : Math.exp(-Math.max(0, oy + dy * t1) / MIST_H)
    tau = (L.mist * MIST_H * (e0 - e1)) / dy
  } else tau = L.mist * Math.exp(-y0 / MIST_H) * (end - t0)
  if (tau <= 0) return
  const tm = (t0 + Math.min(end, t0 + 90)) / 2
  tau *= 0.35 + 1.3 * fbm((ox + dx * tm) * 0.045 - L.driftX * 18, (oz + dz * tm) * 0.045 - L.driftZ * 18, 29, 3)
  const T = Math.exp(-Math.min(tau, 12))
  const glow = L.sunVis * 0.35 * Math.pow(Math.max(cosg, 0), 4)
  c[o] = c[o] * T + (L.mistCol[0] + L.sunTint[0] * glow) * (1 - T)
  c[o + 1] = c[o + 1] * T + (L.mistCol[1] + L.sunTint[1] * glow) * (1 - T)
  c[o + 2] = c[o + 2] * T + (L.mistCol[2] + L.sunTint[2] * glow) * (1 - T)
}

// ---------------------------------------------------------------------------------------------
// Surfaces

interface Scene {
  env: Env
  L: Light
  sh: Shadows
  season: Season
}

/** The ring of trees closing the garden is centred a little north of the pond. */
const RING_Z = 4
const alb = [0, 0, 0]

const RING_CELL = 6.5
const RING_N = Math.round((2 * Math.PI * FAR) / RING_CELL)

/** One crown in the ring of trees closing the garden; s is metres along the ring. */
interface RingCrown {
  s: number
  r: number
  ry: number
  top: number
  /** 0 round-headed, 1 columnar poplar, 2 evergreen */
  kind: number
}

const RING: RingCrown[] = Array.from({ length: RING_N }, (_, k) => {
  const h4 = hash2(k, 3, 64)
  const kind = h4 < 0.2 ? 1 : h4 > 0.9 ? 2 : 0
  const h2 = hash2(k, 3, 62)
  const h3 = hash2(k, 3, 63)
  const r = kind === 1 ? 2 + 1.2 * h2 : 4 + 4.5 * h2
  const top = kind === 1 ? 20 + 8 * h3 : 10 + 7 * h3 + 7 * vnoise(k * 0.17, 0.5, 65)
  return { s: (k + 0.15 + 0.7 * hash2(k, 3, 61)) * RING_CELL, r, ry: kind === 1 ? r * 3.4 : r * (0.75 + 0.3 * h3), top, kind }
})

const ringSky = [0, 0, 0]

/** Lawn, beds, the path round the pond, fallen leaves; darker wet, paler under frost or snow. */
function groundAlbedo(x: number, z: number, env: Env, out: number[]): void {
  const s = env.season
  const n1 = fbm(x * 0.13, z * 0.13, 5, 3)
  const n2 = vnoise(x * 1.7, z * 1.7, 6)
  const g = s.grass
  const v = 0.8 + 0.4 * n1 + 0.15 * (n2 - 0.5)
  let r = (0.075 + (0.05 - 0.075) * g) * v
  let gg = (0.08 + (0.088 - 0.08) * g) * v
  let b = (0.045 + (0.032 - 0.045) * g) * v
  const litter = (1 - g) * smoothstep(0.55, 0.75, fbm(x * 0.4 + 3, z * 0.4, 8, 2)) * 0.6
  r += (0.16 - r) * litter
  gg += (0.1 - gg) * litter
  b += (0.05 - b) * litter
  const h = pondHalf(x)
  const e = h > 0 ? Math.abs(z - pondZ(x)) - h : 99
  // beds of perennials, ferns and peonies behind the path; cut back to brown in winter
  const bed = smoothstep(0.44, 0.54, fbm(x * 0.11 + 7, z * 0.11 - 3, 9, 3)) * smoothstep(3.6, 4.4, e)
  if (bed > 0) {
    const cl = vnoise(x * 2.2, z * 2.2, 10) * 0.6 + vnoise(x * 5, z * 5, 11) * 0.4
    let br = (0.07 + (0.032 - 0.07) * g) * (0.55 + 0.9 * cl)
    let bgc = (0.056 + (0.062 - 0.056) * g) * (0.55 + 0.9 * cl)
    let bb = (0.04 + (0.026 - 0.04) * g) * (0.55 + 0.9 * cl)
    if (s.beds > 0.05) {
      const f = vnoise(x * 7 + 3, z * 7, 12)
      const fl = smoothstep(0.78, 0.84, f) * s.beds
      const kind = Math.floor(vnoise(x * 0.6, z * 0.6, 13) * 4)
      const fc = kind === 0 ? [0.6, 0.25, 0.32] : kind === 1 ? [0.75, 0.72, 0.62] : kind === 2 ? [0.3, 0.3, 0.6] : [0.7, 0.45, 0.12]
      br += (fc[0] - br) * fl
      bgc += (fc[1] - bgc) * fl
      bb += (fc[2] - bb) * fl
    }
    r += (br - r) * bed
    gg += (bgc - gg) * bed
    b += (bb - b) * bed
  }
  if (h > 0 && Math.abs(x) < 40) {
    const p = smoothstep(2.0, 2.3, e) * (1 - smoothstep(3.3, 3.6, e))
    if (p > 0) {
      const pv = 0.85 + 0.3 * n2
      r += (0.24 * pv - r) * p
      gg += (0.21 * pv - gg) * p
      b += (0.16 * pv - b) * p
    }
  }
  const wet = 1 - 0.35 * env.wet
  r *= wet
  gg *= wet
  b *= wet
  const fr = env.frost * 0.75 * (0.7 + 0.3 * n2)
  r += (0.5 - r) * fr
  gg += (0.55 - gg) * fr
  b += (0.62 - b) * fr
  const sn = env.snow * (0.85 + 0.15 * n1)
  r += (0.8 - r) * sn
  gg += (0.82 - gg) * sn
  b += (0.86 - b) * sn
  out[0] = r
  out[1] = gg
  out[2] = b
}

function shadeGround(sc: Scene, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t: number, out: Layer, i: number): void {
  const { L } = sc
  const x = ox + dx * t
  const z = oz + dz * t
  groundAlbedo(x, z, sc.env, alb)
  const sun = Math.max(0, L.sunDir[1]) * sc.sh.at(x, BANK_Y, z)
  const o = i * 3
  for (let c = 0; c < 3; c++) out.col[o + c] = (alb[c] / Math.PI) * (L.sun[c] * sun + L.sky[c])
  air(L, out.col, o, ox, oy, oz, dx, dy, dz, 0, t, false)
  out.depth[i] = t
  out.kind[i] = KIND.ground
}

/** The pond's earth bank between the water and the lawn, found where the ray crosses the shore. */
function shadeBank(sc: Scene, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tIn: number, tOut: number, t0: number, out: Layer, i: number): void {
  const { L } = sc
  for (let k = 0; k < 6; k++) {
    const tm = (tIn + tOut) / 2
    if (inPond(ox + dx * tm, oz + dz * tm)) tIn = tm
    else tOut = tm
  }
  const t = (tIn + tOut) / 2
  const x = ox + dx * t
  const y = Math.max(0, Math.min(BANK_Y, oy + dy * t))
  const z = oz + dz * t
  const side = z > pondZ(x) ? -1 : 1
  const damp = 0.55 + 0.45 * (y / BANK_Y)
  const n = vnoise(x * 3, y * 9, 14)
  const sun = Math.max(0, side * L.sunDir[2]) * sc.sh.at(x, y, z)
  const o = i * 3
  // dark wet earth and roots, with the bank's grass hanging over its upper edge
  const lip = smoothstep(0.35, 0.8, y / BANK_Y + 0.35 * (vnoise(x * 4, 0.5, 15) - 0.5))
  groundAlbedo(x, z + side * 0.3, sc.env, alb)
  const a = [0.07, 0.058, 0.044]
  for (let c = 0; c < 3; c++) {
    const ac = a[c] * damp * (0.8 + 0.4 * n) * (1 - lip) + alb[c] * 0.8 * lip
    out.col[o + c] = (ac / Math.PI) * (L.sun[c] * sun + L.sky[c] * 0.8)
  }
  air(L, out.col, o, ox, oy, oz, dx, dy, dz, t0, t, false)
  out.depth[i] = t
  out.kind[i] = KIND.bank
}

/** The ring of distant trees round the garden, or else the sky. t0 is where the ray's air begins. */
function shadeFar(sc: Scene, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t0: number, out: Layer, i: number): void {
  const { L, season, env } = sc
  const o = i * 3
  skyRadiance(L, dx, Math.max(dy, 0), dz, out.col, o)
  air(L, out.col, o, ox, oy, oz, dx, dy, dz, t0, Infinity, true)
  out.depth[i] = Infinity
  out.kind[i] = KIND.sky
  const a = dx * dx + dz * dz
  if (a <= 1e-9) return
  const cz = oz - RING_Z
  const b = ox * dx + cz * dz
  const c = ox * ox + cz * cz - FAR * FAR
  const tf = (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a
  const y = oy + dy * tf
  if (y > 30) return
  const hx = (ox + dx * tf) / FAR
  const hzz = (cz + dz * tf) / FAR
  const sArc = ((Math.atan2(hzz, hx) + Math.PI) / (2 * Math.PI)) * RING_N * RING_CELL
  const k0 = Math.floor(sArc / RING_CELL)
  // the crown this point falls in most deeply, and the understory and trunks below the crowns
  let best = 9
  let bc: RingCrown | null = null
  let bdx = 0
  let bdy = 0
  const jit = (fbm(sArc * 0.45, y * 0.45, 66, 3) - 0.5) * 0.5
  let trunk = 0
  for (let dk = -2; dk <= 2; dk++) {
    const kk = (((k0 + dk) % RING_N) + RING_N) % RING_N
    const cr = RING[kk]
    let ds = sArc - cr.s
    if (ds > (RING_N * RING_CELL) / 2) ds -= RING_N * RING_CELL
    if (ds < (-RING_N * RING_CELL) / 2) ds += RING_N * RING_CELL
    const ex = ds / cr.r
    const ey = (y - (cr.top - cr.ry)) / cr.ry
    const e = ex * ex + ey * ey + jit
    if (e < best) {
      best = e
      bc = cr
      bdx = ex
      bdy = ey
    }
    if (cr.kind !== 1 && Math.abs(ds) < 0.12 + 0.012 * (cr.top - y) && y < cr.top - cr.ry) trunk = 1
  }
  const under = 3 + 2.2 * fbm(sArc * 0.12, 0.5, 67, 3) + 1.4 * (fbm(sArc * 0.6, 1.5, 70, 2) - 0.5)
  const inUnder = y < under ? 1 - smoothstep(under - 0.6, under, y + jit * 2) : 0
  if (!bc || (best > 1.05 && !inUnder && !trunk)) return
  const leaf = bc.kind === 2 ? 1 : season.deciduousLeaf
  const fine = fbm(sArc * 1.6, y * 1.6, 68, 3)
  const clump = fbm(sArc * 0.42 + 5, y * 0.42, 69, 3)
  const inCrown = 1 - smoothstep(0.82, 1.05, best)
  // leafy crowns are solid with ragged edges; bare ones are a haze of twigs the sky shows through
  const bareA = (1 - smoothstep(0.35, 1.05, best)) * (0.45 + 0.4 * fine) + inCrown * 0.12
  let alpha = Math.max(inCrown * leaf + bareA * (1 - leaf), inUnder * (0.85 + 0.15 * leaf), trunk * (1 - leaf * inCrown) * 0.9)
  if (alpha <= 0.01) return
  alpha = Math.min(1, alpha)
  ringSky[0] = out.col[o]
  ringSky[1] = out.col[o + 1]
  ringSky[2] = out.col[o + 2]
  // crown normal: across the ring, up, and in toward the garden
  const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, bdx * bdx + bdy * bdy)))
  const nwx = -hzz * bdx - hx * nz
  const nwy = bdy
  const nwz = hx * bdx - hzz * nz
  const sunD = Math.max(0, (nwx * L.sunDir[0] + nwy * L.sunDir[1] + nwz * L.sunDir[2] + 0.25) / 1.25) * (0.55 + 0.45 * clump)
  const skyK = (0.5 + 0.4 * nwy) * (0.55 + 0.45 * clump)
  const gold = bc.kind === 2 ? 0 : season.deciduousGold
  const ev = bc.kind === 2
  const lr = ev ? 0.022 : 0.05 + 0.22 * gold
  const lg = ev ? 0.042 : 0.078 + 0.06 * gold
  const lb = ev ? 0.026 : 0.03
  const br = 0.088, bg = 0.072, bb = 0.078
  const v = 0.75 + 0.5 * (fine - 0.5)
  let r = (lr + (br - lr) * (1 - leaf)) * v
  let g = (lg + (bg - lg) * (1 - leaf)) * v
  let bl = (lb + (bb - lb) * (1 - leaf)) * v
  if (inUnder > 0.5 && inCrown < 0.5) {
    r = 0.03 + 0.03 * (1 - season.grass)
    g = 0.045
    bl = 0.03
  }
  if (trunk && inCrown * leaf < 0.5 && inUnder < 0.5) {
    r = 0.045
    g = 0.038
    bl = 0.04
  }
  const sn = env.snow * smoothstep(-0.1, 0.6, nwy) * 0.7
  r += (0.78 - r) * sn
  g += (0.8 - g) * sn
  bl += (0.84 - bl) * sn
  out.col[o] = (r / Math.PI) * (L.sun[0] * sunD * 0.9 + L.sky[0] * skyK)
  out.col[o + 1] = (g / Math.PI) * (L.sun[1] * sunD * 0.9 + L.sky[1] * skyK)
  out.col[o + 2] = (bl / Math.PI) * (L.sun[2] * sunD * 0.9 + L.sky[2] * skyK)
  air(L, out.col, o, ox, oy, oz, dx, dy, dz, t0, tf, false)
  out.col[o] = ringSky[0] * (1 - alpha) + out.col[o] * alpha
  out.col[o + 1] = ringSky[1] * (1 - alpha) + out.col[o + 1] * alpha
  out.col[o + 2] = ringSky[2] * (1 - alpha) + out.col[o + 2] * alpha
  if (alpha > 0.5) {
    out.depth[i] = tf
    out.kind[i] = KIND.backdrop
  }
}

// ---------------------------------------------------------------------------------------------
// The two passes over the ground and water: the mirror first, then the eye's view, whose water
// reflects the mirror render along each ripple's reflected ray.

const D = new Float64Array(3)
const P3 = new Float64Array(3)

function mirrorPass(mcam: Cam, sc: Scene, m: Layer): void {
  for (let py = m.y0; py < m.y1; py++)
    for (let px = 0; px < m.w; px++) {
      mcam.ray(px, py, D)
      let dx = D[0]
      let dy = D[1]
      let dz = D[2]
      if (dy < 0.002) {
        dy = 0.002
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
        dx /= l
        dy /= l
        dz /= l
      }
      const i = py * m.w + px
      const tw = -mcam.oy / dy
      const tb = (BANK_Y - mcam.oy) / dy
      const wIn = inPond(mcam.ox + dx * tw, mcam.oz + dz * tw)
      if (wIn) {
        if (!inPond(mcam.ox + dx * tb, mcam.oz + dz * tb)) {
          shadeBank(sc, mcam.ox, mcam.oy, mcam.oz, dx, dy, dz, tw, tb, tw, m, i)
          continue
        }
      } else if (inPond(mcam.ox + dx * tw * 0.5, mcam.oz + dz * tw * 0.5) || inPond(mcam.ox + dx * tw * 0.75, mcam.oz + dz * tw * 0.75)) {
        // past the far shore: only rippled water near that shore looks here, and it sees the bank
        shadeBank(sc, mcam.ox, mcam.oy, mcam.oz, dx, dy, dz, tw * 0.5, tw, tw, m, i)
        continue
      }
      shadeFar(sc, mcam.ox, mcam.oy, mcam.oz, dx, dy, dz, tw, m, i)
    }
}

const slope: Slope = { sx: 0, sz: 0, rough: 0 }
const pad: PadHit = { a: 0, r: 0, g: 0, b: 0, flower: 0, fr: 0, fg: 0, fb: 0 }
const tap = [0, 0, 0, 0]

function sampleLayer(m: Layer, x: number, y: number, out: number[]): void {
  const xm = Math.max(0, Math.min(m.w - 1.001, x))
  const ym = Math.max(m.y0, Math.min(Math.max(m.y0, m.y1 - 1.001), y))
  const x0 = Math.floor(xm)
  const y0 = Math.floor(ym)
  const fx = xm - x0
  const fy = ym - y0
  const x1 = Math.min(m.w - 1, x0 + 1)
  const y1 = Math.min(m.y1 - 1, y0 + 1)
  const i00 = y0 * m.w + x0
  const i10 = y0 * m.w + x1
  const i01 = y1 * m.w + x0
  const i11 = y1 * m.w + x1
  const w00 = (1 - fx) * (1 - fy)
  const w10 = fx * (1 - fy)
  const w01 = (1 - fx) * fy
  const w11 = fx * fy
  for (let c = 0; c < 3; c++) out[c] = m.col[i00 * 3 + c] * w00 + m.col[i10 * 3 + c] * w10 + m.col[i01 * 3 + c] * w01 + m.col[i11 * 3 + c] * w11
  out[3] = m.vert[i00] * w00 + m.vert[i10] * w10 + m.vert[i01] * w01 + m.vert[i11] * w11
}

const WATER_BODY = [0.028, 0.042, 0.034]

function shadeWater(sc: Scene, cam: Cam, mcam: Cam, mirror: Layer, dx: number, dy: number, dz: number, tw: number, out: Layer, i: number): void {
  const { L, env } = sc
  const o = i * 3
  const wx = cam.ox + dx * tw
  const wz = cam.oz + dz * tw
  const fp = (tw * cam.pixelAngle) / Math.max(-dy, 0.02)
  slopeAt(wx, wz, fp, L, env.rain, env.driftSec, slope)
  let nx = -slope.sx
  let ny = 1
  let nz = -slope.sz
  const nl = Math.sqrt(nx * nx + ny * ny + nz * nz)
  nx /= nl
  ny /= nl
  nz /= nl
  const dn = dx * nx + dy * ny + dz * nz
  let rx = dx - 2 * dn * nx
  let ry = dy - 2 * dn * ny
  let rz = dz - 2 * dn * nz
  if (ry < 0.012) {
    ry = 0.012
    const l = Math.sqrt(rx * rx + ry * ry + rz * rz)
    rx /= l
    ry /= l
    rz /= l
  }
  const F = 0.02 + 0.98 * Math.pow(1 - Math.min(1, Math.max(0, -dn)), 5)
  // what the water reflects; ripples too small to see smear it up and down
  let rr = 0
  let rg = 0
  let rb = 0
  let vert = 0
  if (mcam.projectDir(rx, ry, rz, P3)) {
    const spread = Math.min(14, (slope.rough * 2 * mirror.w) / (2 * mcam.tx))
    const n = spread > 0.6 ? 5 : 1
    for (let k = 0; k < n; k++) {
      const off = n > 1 ? (k / (n - 1) - 0.5) * 2 * spread : 0
      sampleLayer(mirror, P3[0], P3[1] + off, tap)
      rr += tap[0]
      rg += tap[1]
      rb += tap[2]
      vert += tap[3]
    }
    rr /= n
    rg /= n
    rb /= n
    vert /= n
  } else {
    rr = L.hor[0]
    rg = L.hor[1]
    rb = L.hor[2]
  }
  const shadow = sc.sh.at(wx, 0, wz)
  const sunUp = Math.max(0, L.sunDir[1]) * shadow
  const sdot = rx * L.sunDir[0] + ry * L.sunDir[1] + rz * L.sunDir[2]
  let glit = 0
  if (sdot > 0.8 && L.sunVis > 0) {
    const shin = Math.min(3000, 2 / (4 * slope.rough * slope.rough + 0.0007))
    glit = ((shin + 2) / (2 * Math.PI)) * Math.pow(sdot, shin) * F * shadow
  }
  padsAt(wx, wz, fp, sc.season, env.lilyOpen, pad)
  const pa = pad.a
  const padF = Math.min(0.4, 0.03 + 0.97 * Math.pow(1 - Math.min(1, -dy), 5))
  for (let c = 0; c < 3; c++) {
    const refl = c === 0 ? rr : c === 1 ? rg : rb
    const E = L.sky[c] + L.sun[c] * sunUp
    let v = F * refl + (1 - F) * (WATER_BODY[c] / Math.PI) * E + L.sun[c] * glit * (1 - pa)
    if (pa > 0) {
      // pads are waxy: at a slant they give back the sky, which is why distant rafts look lilac
      const pc = c === 0 ? pad.r : c === 1 ? pad.g : pad.b
      v = v * (1 - pa) + ((pc / Math.PI) * E * (1 - padF) + padF * refl) * pa
    }
    if (pad.flower > 0) {
      const fc = c === 0 ? pad.fr : c === 1 ? pad.fg : pad.fb
      v = v * (1 - pad.flower) + (fc / Math.PI) * (E * 1.05 + L.sun[c] * 0.15 * shadow) * pad.flower
    }
    out.col[o + c] = v
  }
  air(L, out.col, o, cam.ox, cam.oy, cam.oz, dx, dy, dz, 0, tw, false)
  out.depth[i] = tw
  out.kind[i] = pad.flower > 0.5 ? KIND.flower : pa > 0.5 ? KIND.pad : KIND.water
  out.vert[i] = vert * (1 - pa)
}

function basePass(cam: Cam, mcam: Cam, sc: Scene, mirror: Layer, out: Layer): void {
  const ringFar = (x: number, z: number) => x * x + (z - RING_Z) * (z - RING_Z) > FAR * FAR
  for (let py = 0; py < out.h; py++)
    for (let px = 0; px < out.w; px++) {
      cam.ray(px, py, D)
      const dx = D[0]
      const dy = D[1]
      const dz = D[2]
      const i = py * out.w + px
      if (dy < -1e-6) {
        const tb = (BANK_Y - cam.oy) / dy
        const bx = cam.ox + dx * tb
        const bz = cam.oz + dz * tb
        if (ringFar(bx, bz)) {
          shadeFar(sc, cam.ox, cam.oy, cam.oz, dx, dy, dz, 0, out, i)
          continue
        }
        if (!inPond(bx, bz)) {
          shadeGround(sc, cam.ox, cam.oy, cam.oz, dx, dy, dz, tb, out, i)
          continue
        }
        const tw = -cam.oy / dy
        if (inPond(cam.ox + dx * tw, cam.oz + dz * tw)) shadeWater(sc, cam, mcam, mirror, dx, dy, dz, tw, out, i)
        else shadeBank(sc, cam.ox, cam.oy, cam.oz, dx, dy, dz, tb, tw, 0, out, i)
      } else shadeFar(sc, cam.ox, cam.oy, cam.oz, dx, dy, dz, 0, out, i)
    }
}

// ---------------------------------------------------------------------------------------------
// The Japanese footbridge: rails, posts, the trellis over it and its piles, as capsules

interface Capsule {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  r: number
}

let CAPS: Capsule[] | null = null

function bridgeCapsules(): Capsule[] {
  if (CAPS) return CAPS
  const caps: Capsule[] = []
  const half = (BRIDGE.z1 - BRIDGE.z0) / 2
  const zAt = (s: number) => BRIDGE.zc + s * half
  const along = (x: number, off: number, r: number, s0: number, s1: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const a = zAt(s0 + ((s1 - s0) * k) / n)
      const b = zAt(s0 + ((s1 - s0) * (k + 1)) / n)
      caps.push({ ax: x, ay: deckY(a) + off, az: a, bx: x, by: deckY(b) + off, bz: b, r })
    }
  }
  const up = (x: number, z: number, from: number, to: number, r: number) => caps.push({ ax: x, ay: deckY(z) + from, az: z, bx: x, by: deckY(z) + to, bz: z, r })
  for (const side of [-1, 1]) {
    const x = BRIDGE.x + side * 0.85
    along(x, 0.95, 0.045, -1, 1, 10)
    along(x, 0.5, 0.03, -1, 1, 10)
    along(x, -0.1, 0.12, -1, 1, 10)
    for (let k = 0; k <= 8; k++) up(x, zAt(-1 + k / 4), -0.1, 0.95, 0.045)
    // the trellis, added when the pond was enlarged in 1901; none at mid-span, where he stands
    for (const s of [-0.82, -0.4, 0.4, 0.82]) up(x, zAt(s), 0.95, 2.35, 0.045)
    along(x, 2.35, 0.04, -0.82, 0.82, 6)
  }
  for (const s of [-0.82, 0.82]) {
    const z = zAt(s)
    const y = deckY(z)
    caps.push({ ax: BRIDGE.x - 0.85, ay: y + 2.35, az: z, bx: BRIDGE.x, by: y + 2.6, bz: z, r: 0.04 })
    caps.push({ ax: BRIDGE.x, ay: y + 2.6, az: z, bx: BRIDGE.x + 0.85, by: y + 2.35, bz: z, r: 0.04 })
  }
  for (const s of [-0.55, 0.55]) for (const dx of [-0.6, 0.6]) caps.push({ ax: BRIDGE.x + dx, ay: -0.3, az: zAt(s), bx: BRIDGE.x + dx, by: deckY(zAt(s)) - 0.15, bz: zAt(s), r: 0.08 })
  for (const dx of [-0.5, 0, 0.5]) along(BRIDGE.x + dx, -0.15, 0.1, -1, 1, 8)
  CAPS = caps
  return caps
}

/** Ray against a capsule (Quilez's closed form); the hit distance or -1. */
function capsuleHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, c: Capsule): number {
  const bax = c.bx - c.ax
  const bay = c.by - c.ay
  const baz = c.bz - c.az
  const oax = ox - c.ax
  const oay = oy - c.ay
  const oaz = oz - c.az
  const baba = bax * bax + bay * bay + baz * baz
  const bard = bax * dx + bay * dy + baz * dz
  const baoa = bax * oax + bay * oay + baz * oaz
  const rdoa = dx * oax + dy * oay + dz * oaz
  const oaoa = oax * oax + oay * oay + oaz * oaz
  const a = baba - bard * bard
  let b = baba * rdoa - baoa * bard
  let cc = baba * oaoa - baoa * baoa - c.r * c.r * baba
  let h = b * b - a * cc
  if (h < 0) return -1
  let y = -1
  if (a > 1e-12) {
    const t = (-b - Math.sqrt(h)) / a
    y = baoa + t * bard
    if (y > 0 && y < baba) return t
  }
  const top = y > 0
  const ocx = top ? ox - c.bx : oax
  const ocy = top ? oy - c.by : oay
  const ocz = top ? oz - c.bz : oaz
  b = dx * ocx + dy * ocy + dz * ocz
  cc = ocx * ocx + ocy * ocy + ocz * ocz - c.r * c.r
  h = b * b - cc
  return h > 0 ? -b - Math.sqrt(h) : -1
}

// the bridge was painted green, like the house's shutters; a little blue in it
const BRIDGE_GREEN = [0.07, 0.2, 0.11]

function drawBridge(cam: Cam, sc: Scene, out: Layer, mirror: boolean): void {
  const { L, env } = sc
  const [sx, sy, sz] = L.sunDir
  for (const c of bridgeCapsules()) {
    if (!cam.project(c.ax, c.ay, c.az, P3)) continue
    const pax = P3[0]
    const pay = P3[1]
    const paz = P3[2]
    if (!cam.project(c.bx, c.by, c.bz, P3)) continue
    const rad = c.r / (Math.min(paz, P3[2]) * cam.pixelAngle) + 2
    const x0 = Math.max(0, Math.floor(Math.min(pax, P3[0]) - rad))
    const x1 = Math.min(out.w - 1, Math.ceil(Math.max(pax, P3[0]) + rad))
    const y0 = Math.max(out.y0, Math.floor(Math.min(pay, P3[1]) - rad))
    const y1 = Math.min(out.y1 - 1, Math.ceil(Math.max(pay, P3[1]) + rad))
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const i = py * out.w + px
        cam.ray(px, py, D)
        const dx = D[0]
        const dy = D[1]
        const dz = D[2]
        const t = capsuleHit(cam.ox, cam.oy, cam.oz, dx, dy, dz, c)
        if (t <= 0 || t >= out.depth[i]) continue
        const hx = cam.ox + dx * t
        const hy = cam.oy + dy * t
        const hzz = cam.oz + dz * t
        if (hy < 0) continue
        // normal: from the nearest point on the axis
        const bax = c.bx - c.ax
        const bay = c.by - c.ay
        const baz = c.bz - c.az
        const k = Math.max(0, Math.min(1, ((hx - c.ax) * bax + (hy - c.ay) * bay + (hzz - c.az) * baz) / (bax * bax + bay * bay + baz * baz)))
        const nx = (hx - c.ax - k * bax) / c.r
        const ny = (hy - c.ay - k * bay) / c.r
        const nz = (hzz - c.az - k * baz) / c.r
        const shadow = sc.sh.at(hx, hy, hzz, -1)
        const diff = Math.max(0, nx * sx + ny * sy + nz * sz) * shadow
        const dn = dx * nx + dy * ny + dz * nz
        const spec = Math.pow(Math.max(0, (dx - 2 * dn * nx) * sx + (dy - 2 * dn * ny) * sy + (dz - 2 * dn * nz) * sz), 30) * 0.06 * shadow
        const skyK = 0.5 + 0.5 * ny + 0.15 * Math.max(0, -ny)
        const sn = env.snow * smoothstep(0.4, 0.8, ny)
        const o = i * 3
        for (let ch = 0; ch < 3; ch++) {
          const a = BRIDGE_GREEN[ch] + (0.8 - BRIDGE_GREEN[ch]) * sn
          out.col[o + ch] = (a / Math.PI) * (L.sun[ch] * diff + L.sky[ch] * skyK) + L.sun[ch] * spec
        }
        air(L, out.col, o, cam.ox, cam.oy, cam.oz, dx, dy, dz, mirror ? -cam.oy / dy : 0, t, false)
        out.depth[i] = t
        out.kind[i] = KIND.bridge
        out.vert[i] = Math.abs(bay) > 0.6 * Math.sqrt(bax * bax + bay * bay + baz * baz) ? 0.6 : 0
      }
  }
}

// ---------------------------------------------------------------------------------------------
// Plants: billboards standing on the ground and turned to face him

interface Bill {
  shape: Shape
  x: number
  y: number
  z: number
  /** index in PLANTS (for its own shadow), or -3 for the wisteria */
  id: number
}

let BILLS: Bill[] | null = null

function billboards(): Bill[] {
  if (BILLS) return BILLS
  const out: Bill[] = PLANTS.map((p, i) => ({ shape: p, x: p.x, y: p.y, z: p.z, id: i }))
  const span = BRIDGE.z1 - BRIDGE.z0
  out.push({ shape: { kind: "wisteria", h: 1.7, w: span * 0.82, seed: 77, half: (span * 0.82) / 2, rise: BRIDGE.rise * 0.7 }, x: BRIDGE.x, y: deckY(BRIDGE.zc) + 1.75, z: BRIDGE.zc, id: -3 })
  BILLS = out
  return out
}

const smp: Sample = { a: 0, r: 0, g: 0, b: 0, nx: 0, ny: 0, nz: 1, trans: 0, ao: 1, vertical: 0 }

function drawPlants(cam: Cam, sc: Scene, out: Layer, mirror: boolean): void {
  const { L, env, season } = sc
  const [sx, sy, sz] = L.sunDir
  const order = billboards()
    .map((b) => ({ b, d: Math.hypot(b.x - cam.ox, b.z - cam.oz) }))
    .filter((e) => e.d > 1.2)
    .sort((p, q) => q.d - p.d)
  for (const { b, d: hd } of order) {
    const a3x = (b.x - cam.ox) / hd
    const a3z = (b.z - cam.oz) / hd
    const gx = a3z
    const gz = -a3x
    const ext = extent(b.shape)
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    let behind = 0
    for (const u of [ext.u0, ext.u1])
      for (const v of [ext.v0, ext.v1]) {
        if (cam.project(b.x + gx * u, b.y + v, b.z + gz * u, P3)) {
          x0 = Math.min(x0, P3[0])
          x1 = Math.max(x1, P3[0])
          y0 = Math.min(y0, P3[1])
          y1 = Math.max(y1, P3[1])
        } else behind++
      }
    if (behind === 4) continue
    if (behind > 0) {
      x0 = 0
      x1 = out.w
      y0 = 0
      y1 = out.h
    }
    const px0 = Math.max(0, Math.floor(x0))
    const px1 = Math.min(out.w - 1, Math.ceil(x1))
    const py0 = Math.max(out.y0, Math.floor(y0))
    const py1 = Math.min(out.y1 - 1, Math.ceil(y1))
    if (px0 > px1 || py0 > py1) continue
    const back = Math.max(0, a3x * sx + a3z * sz + 0.3 * sy)
    for (let py = py0; py <= py1; py++)
      for (let px = px0; px <= px1; px++) {
        const i = py * out.w + px
        cam.ray(px, py, D)
        const dx = D[0]
        const dy = D[1]
        const dz = D[2]
        const den = dx * a3x + dz * a3z
        if (den <= 1e-4) continue
        const t = hd / den
        if (t >= out.depth[i]) continue
        const qx = cam.ox + dx * t
        const qy = cam.oy + dy * t
        const qz = cam.oz + dz * t
        if (qy < 0) continue
        const u = (qx - b.x) * gx + (qz - b.z) * gz
        const v = qy - b.y
        if (u < ext.u0 || u > ext.u1 || v < ext.v0 || v > ext.v1) continue
        shadePlant(b.shape, u, v, season, smp)
        if (smp.a <= 0.003) continue
        const nx = gx * smp.nx - a3x * smp.nz
        const ny = smp.ny
        const nz = gz * smp.nx - a3z * smp.nz
        const shadow = sc.sh.at(qx, qy, qz, b.id)
        const wrap = Math.max(0, (nx * sx + ny * sy + nz * sz + 0.35) / 1.35)
        const trans = smp.trans * back * back * 0.7
        const sun = (wrap + trans) * shadow
        const skyK = smp.ao * (0.55 + 0.45 * ny)
        const sn = env.snow * smoothstep(0.3, 0.8, ny) * 0.6
        const a = Math.min(1, smp.a)
        const o = i * 3
        const prev0 = out.col[o]
        const prev1 = out.col[o + 1]
        const prev2 = out.col[o + 2]
        const albR = smp.r + (0.8 - smp.r) * sn
        const albG = smp.g + (0.82 - smp.g) * sn
        const albB = smp.b + (0.86 - smp.b) * sn
        out.col[o] = (albR / Math.PI) * (L.sun[0] * sun + L.sky[0] * skyK)
        out.col[o + 1] = (albG / Math.PI) * (L.sun[1] * sun + L.sky[1] * skyK)
        out.col[o + 2] = (albB / Math.PI) * (L.sun[2] * sun + L.sky[2] * skyK)
        air(L, out.col, o, cam.ox, cam.oy, cam.oz, dx, dy, dz, mirror ? -cam.oy / dy : 0, t, false)
        out.col[o] = prev0 * (1 - a) + out.col[o] * a
        out.col[o + 1] = prev1 * (1 - a) + out.col[o + 1] * a
        out.col[o + 2] = prev2 * (1 - a) + out.col[o + 2] * a
        if (a > 0.5) {
          out.depth[i] = t
          out.kind[i] = KIND.foliage
          out.vert[i] = smp.vertical
        }
      }
  }
}

// ---------------------------------------------------------------------------------------------
// Exposure: his eye adapts, but night stays dark and a grey day stays grey

function encode(x: number): number {
  const v = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(v * 255)))
}

function develop(base: Layer, L: Light, env: Env): { rgb: Uint8Array; luminance: number; exposure: number } {
  const n = base.w * base.h
  let sum = 0
  for (let i = 0; i < n; i++) {
    const Y = 0.2126 * base.col[i * 3] + 0.7152 * base.col[i * 3 + 1] + 0.0722 * base.col[i * 3 + 2]
    sum += Math.log(1e-4 + Math.min(Math.max(Y, 0), 1.5))
  }
  const luminance = Math.exp(sum / n)
  const fog = Math.max(env.mist, smoothstep(5000, 400, env.weather.visibility))
  const key = 0.2 + 0.16 * fog + 0.04 * L.cover
  const exposure = Math.min(50, key / luminance)
  const W2 = 3.5 * 3.5
  const rgb = new Uint8Array(n * 3)
  for (let k = 0; k < n * 3; k++) {
    const x = Math.max(0, base.col[k] * exposure)
    rgb[k] = encode((x * (1 + x / W2)) / (1 + x))
  }
  return { rgb, luminance, exposure }
}

/** Render his view from a camera at the instant and weather in env. */
export function renderView(camera: Camera, env: Env, w: number, h: number): View {
  const L = lighting(env)
  const sc: Scene = { env, L, sh: new Shadows(L, env.season), season: env.season }
  const cam = new Cam(camera, w, h)
  const mw = Math.max(32, Math.round(w / 2))
  const mh = Math.max(24, Math.round(h / 2))
  const mcam = new Cam(camera, mw, mh, true)
  const mirror = layer(mw, mh)
  // only rows where the eye looks down at the water need a reflection (with room for ripples)
  const sy0 = -cam.fy / (cam.uy || 1e-9)
  const horizon = ((1 - sy0 / mcam.ty) / 2) * mh - 0.5
  mirror.y0 = Math.max(0, Math.min(mh, Math.floor(horizon) - 6))
  if (mirror.y0 < mh) {
    mirrorPass(mcam, sc, mirror)
    drawBridge(mcam, sc, mirror, true)
    drawPlants(mcam, sc, mirror, true)
  }
  const base = layer(w, h)
  basePass(cam, mcam, sc, mirror, base)
  drawBridge(cam, sc, base, false)
  drawPlants(cam, sc, base, false)
  const dev = develop(base, L, env)
  return { w, h, rgb: dev.rgb, kind: base.kind, vertical: base.vert, luminance: dev.luminance, exposure: dev.exposure }
}

/**
 * Stroke directions for the painting engine, from what each pixel shows: lily pads and open water
 * lie flat and take horizontal touches; reflected willow curtains, reeds and iris blades take
 * vertical ones. Weights are hints, not orders: the engine blends them with the image's own
 * structure and his hand.
 */
export function hintsFor(view: View, w: number, h: number): Hints {
  const angle = new Float32Array(w * h)
  const weight = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = Math.min(view.h - 1, Math.floor(((y + 0.5) * view.h) / h)) * view.w + Math.min(view.w - 1, Math.floor(((x + 0.5) * view.w) / w))
      const k = view.kind[s]
      const v = view.vertical[s]
      const i = y * w + x
      if (k === KIND.pad || k === KIND.flower) {
        weight[i] = 0.5
      } else if (k === KIND.water) {
        if (v > 0.2) {
          angle[i] = Math.PI / 2
          weight[i] = 0.4 * v
        } else weight[i] = 0.3
      } else if (k === KIND.foliage && v > 0.05) {
        angle[i] = Math.PI / 2
        weight[i] = 0.45 * v
      } else if (k === KIND.ground) weight[i] = 0.15
    }
  return { angle, weight }
}
