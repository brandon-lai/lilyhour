// The water garden as a plan, in metres: x east, z north, y up, water at y = 0. Not a survey of
// the real garden (a historically exact reconstruction is a non-goal), but its parts in their
// places: an east-west pond fed from the west, the Japanese footbridge over its narrow western
// neck, weeping willows on the banks, bamboo, azaleas and irises at the edge, poplars along the
// stream beyond.

export const BANK_Y = 0.35
export const EYE = 1.62

function n1(x: number, s: number): number {
  return Math.sin(x * 1.7 + s) * 0.5 + Math.sin(x * 0.63 + s * 2.1) * 0.35 + Math.sin(x * 3.1 + s * 0.7) * 0.15
}

export const POND_X0 = -44
export const POND_X1 = 42

/** The pond's centreline. */
export function pondZ(x: number): number {
  return 2.5 * Math.sin(x / 19) + 1.0 * Math.sin(x / 7.3 + 1)
}

/** Half the pond's width at x (0 outside it). The neck at x = -30 is where the bridge crosses. */
export function pondHalf(x: number): number {
  if (x <= POND_X0 || x >= POND_X1) return 0
  const t = (x - (POND_X0 + POND_X1) / 2) / ((POND_X1 - POND_X0) / 2)
  const taper = Math.sqrt(Math.max(0, 1 - t ** 6))
  return Math.max(0, (12 + 3 * Math.sin(x / 11 + 0.5) - 6.1 * Math.exp(-(((x + 30) / 4.5) ** 2)) + 0.6 * n1(x / 3, 1)) * taper)
}

export function inPond(x: number, z: number): boolean {
  const h = pondHalf(x)
  return h > 0 && Math.abs(z - pondZ(x)) < h
}

/** Distance (m) from a point on the water to the nearest bank, roughly. */
export function shoreDistance(x: number, z: number): number {
  const h = pondHalf(x)
  const across = h - Math.abs(z - pondZ(x))
  const along = Math.min(x - POND_X0, POND_X1 - x)
  return Math.max(0, Math.min(across, along))
}

export type PlantKind = "willow" | "poplar" | "tree" | "bamboo" | "shrub" | "yew" | "iris" | "reeds"

export interface Plant {
  kind: PlantKind
  x: number
  z: number
  /** height of the ground it stands on */
  y: number
  /** metres */
  h: number
  w: number
  seed: number
}

export const BRIDGE = (() => {
  const x = -30
  const zc = pondZ(x)
  const half = pondHalf(x) + 1.3
  return { x, z0: zc - half, z1: zc + half, rise: 1.35, width: 1.7, zc }
})()

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function bank(x: number, side: 1 | -1, off: number): { x: number; z: number } {
  return { x, z: pondZ(x) + side * (pondHalf(x) + off) }
}

export const PLANTS: Plant[] = (() => {
  const r = rng(1903)
  const out: Plant[] = []
  let seed = 1
  const add = (kind: PlantKind, p: { x: number; z: number }, h: number, w: number, y = BANK_Y) => out.push({ kind, x: p.x, z: p.z, y, h, w, seed: seed++ })
  // weeping willows, the garden's great shapes
  add("willow", bank(-12, 1, 2.2), 11, 12)
  add("willow", bank(14, -1, 2), 10, 11)
  add("willow", bank(27, 1, 1.8), 9.5, 10)
  add("willow", bank(-40, -1, 1.5), 8.5, 9)
  add("willow", bank(38, -1, 1.2), 9, 9.5)
  // poplars along the stream to the south, and round-headed trees closing the garden
  for (let x = -70; x <= 70; x += 7 + r() * 3) add("poplar", { x, z: -34 - r() * 4 }, 22 + r() * 7, 4 + r() * 1.5, 0.2)
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2
    const rad = 46 + r() * 16
    const p = { x: Math.cos(a) * rad * 1.25, z: Math.sin(a) * rad * 0.9 + 4 }
    if (p.z < -28) continue
    add("tree", p, 12 + r() * 8, 9 + r() * 6, 0.6)
  }
  // bamboo grove on the north-east bank
  for (let i = 0; i < 7; i++) add("bamboo", bank(26 + i * 1.9 + r(), 1, 4 + r() * 4), 5 + r() * 2.5, 2.2 + r() * 1.2)
  // azaleas and rhododendrons along the north bank, a few dark yews
  for (let x = -24; x < 8; x += 2.6 + r() * 2) add("shrub", bank(x, 1, 1.2 + r() * 1.5), 1.4 + r() * 1.2, 2 + r() * 1.5)
  for (let x = -6; x < 24; x += 4 + r() * 3) add("shrub", bank(x, -1, 2.5 + r() * 2.5), 1.6 + r() * 1.2, 2.4 + r() * 1.5)
  add("yew", bank(-21, -1, 3.5), 4.5, 3)
  add("yew", bank(4, 1, 5), 5, 3.2)
  // the planting that closes the pond in: shrubs behind the path, small trees behind them
  for (const side of [-1, 1] as const)
    for (let x = -46; x < 44; x += 3 + r() * 3.5) add("shrub", bank(x, side, 4.3 + r() * 3), 1.7 + r() * 1.8, 2.4 + r() * 2.2)
  for (const side of [-1, 1] as const)
    for (let x = -50; x < 48; x += 6 + r() * 6) add("tree", bank(x, side, 9 + r() * 8), 7 + r() * 6, 6 + r() * 5)
  // the west end where the stream comes in, behind the bridge: bamboo and a thicket
  for (let i = 0; i < 6; i++) add("bamboo", { x: -48 - r() * 5, z: pondZ(-44) - 6 + i * 2.3 + r() }, 5 + r() * 3, 2.4 + r())
  for (let i = 0; i < 4; i++) add("tree", { x: -56 - r() * 6, z: pondZ(-44) - 9 + i * 6 + r() * 2 }, 9 + r() * 5, 7 + r() * 4)
  // irises and sedges at the water's edge
  for (let x = -22; x < 34; x += 2.2 + r() * 3) add("iris", bank(x, r() < 0.55 ? -1 : 1, 0.25 + r() * 0.4), 0.75 + r() * 0.3, 1.2 + r() * 1.4)
  for (let x = -43; x < -33; x += 1.6 + r() * 1.4) add("reeds", bank(x, r() < 0.5 ? -1 : 1, 0.3), 1.6 + r() * 0.8, 1.4 + r() * 1)
  return out
})()

export interface Motif {
  id: string
  /** what he would call it */
  name: string
  /** short noun phrase for series titles: "Lilies", "The footbridge" */
  series: string
  x: number
  z: number
  /** eye height above the water */
  eye: number
  /** degrees clockwise from north */
  yaw: number
  /** degrees, negative looks down */
  pitch: number
  /** horizontal field of view, degrees */
  fov: number
  /** what is in the frame, for perception */
  holds: string
}

function toward(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return ((Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI + 360) % 360
}

export const MOTIFS: Motif[] = (() => {
  const m: Motif[] = []
  const eye = BANK_Y + EYE
  const b1 = bank(-17, 1, 0.9)
  m.push({ id: "bridge", name: "the footbridge from the north bank", series: "The footbridge", ...b1, eye, yaw: toward(b1, { x: BRIDGE.x, z: BRIDGE.zc - 1 }), pitch: -7, fov: 50, holds: "the green footbridge arching over the neck of the pond, lilies below it, willows behind" })
  const b2 = bank(-6, -1, 0.8)
  m.push({ id: "willow", name: "the willow across the water", series: "The willow", ...b2, eye, yaw: toward(b2, { x: -12, z: pondZ(-12) + pondHalf(-12) }), pitch: -9, fov: 50, holds: "the great willow on the far bank and its reflection, lily pads in the foreground" })
  m.push({ id: "length", name: "the pond's length from the bridge", series: "From the bridge", x: BRIDGE.x + 0.2, z: BRIDGE.zc, eye: BANK_Y + BRIDGE.rise + EYE, yaw: 92, pitch: -9, fov: 52, holds: "the whole length of the pond going away east between the willows, the pads in long drifts" })
  const b4 = bank(3, 1, 0.6)
  m.push({ id: "surface", name: "the water close to", series: "Lilies", ...b4, eye, yaw: 168, pitch: -27, fov: 46, holds: "the water itself, pads and reflected sky, the far bank only at the top" })
  const b5 = bank(24, -1, 0.7)
  m.push({ id: "east", name: "the east end, willows and bamboo", series: "The east end", ...b5, eye, yaw: toward(b5, { x: 32, z: pondZ(32) + pondHalf(32) }), pitch: -6, fov: 50, holds: "the willows and the bamboo at the east end over still water" })
  const b6 = bank(10, -1, 0.5)
  m.push({ id: "edge", name: "the edge of the pond", series: "At the edge", ...b6, eye, yaw: 318, pitch: -15, fov: 48, holds: "the bank at his feet (iris leaves from spring to autumn), the water going across to the azaleas" })
  return m
})()

export function motif(id: string): Motif {
  const m = MOTIFS.find((x) => x.id === id)
  if (!m) throw new Error(`no motif ${id}`)
  return m
}

/** Phase 1 has two places (the roadmap), each with a few spots. */
export type PlaceId = "bedroom" | "dining-room" | "studio" | "water-garden"

export const PLACES: Record<PlaceId, { name: string; house: boolean }> = {
  bedroom: { name: "his bedroom", house: true },
  "dining-room": { name: "the yellow dining room", house: true },
  studio: { name: "the studio", house: true },
  "water-garden": { name: "the water garden", house: false },
}

/** Minutes on foot between places (house to the pond is across the road and the railway line). */
export function walkMinutes(from: PlaceId, to: PlaceId): number {
  if (from === to) return 0
  const fromHouse = PLACES[from].house
  const toHouse = PLACES[to].house
  if (fromHouse && toHouse) return 1
  return 7
}
