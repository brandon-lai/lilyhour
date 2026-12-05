// His needs and mood: numbers the world engine moves, shown to him only as feelings.
import type { Verb } from "./types"

export interface Needs {
  /** 1 rested .. 0 spent */
  energy: number
  /** 0 fed .. 1 starving */
  hunger: number
  /** eyesight strain, 0 .. 1 */
  strain: number
  frustration: number
  satisfaction: number
  inspiration: number
}

export const FRESH: Needs = { energy: 0.85, hunger: 0.3, strain: 0.05, frustration: 0.15, satisfaction: 0.45, inspiration: 0.5 }

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** Where each slow need settles when nothing pushes it. */
const REST_POINT = { frustration: 0.12, satisfaction: 0.4, inspiration: 0.35 }

export interface Exertion {
  verb: Verb | "sleep"
  /** 0..1: sun glare off the water, for the eyes */
  glare?: number
  /** 0..1: how striking the light is, for inspiration */
  striking?: number
  outdoors?: boolean
  /** cold or wet out of doors */
  harsh?: number
  /** 0..1: poor light to work by (dusk, a dark winter sky, the lamp) */
  dim?: number
}

/**
 * Rates per hour for each activity. Calibrated on the rehearsal: at the first rates a man of
 * sixty-two ended eight days of six-hour painting days with energy to spare and eyes that never
 * tired, and his moods were gone within the afternoon. Painting now tires him by late afternoon,
 * close work in poor light strains his eyes, and a bad day still weighs on him the next morning.
 */
const RATES: Record<Exertion["verb"], Partial<Record<keyof Needs, number>>> = {
  sleep: { energy: 0.12, hunger: 0.015, strain: -0.3 },
  rest: { energy: 0.07, hunger: 0.05, strain: -0.16, frustration: -0.04 },
  eat: { energy: 0.06, hunger: -1.4, strain: -0.08, frustration: -0.04, satisfaction: 0.02 },
  walk: { energy: -0.05, hunger: 0.07, strain: -0.04 },
  look: { energy: -0.02, hunger: 0.05, strain: 0.06 },
  sketch: { energy: -0.05, hunger: 0.06, strain: 0.08, inspiration: 0.03 },
  paint: { energy: -0.12, hunger: 0.075, strain: 0.12 },
  write: { energy: -0.02, hunger: 0.05, strain: 0.06, frustration: -0.04 },
  garden: { energy: -0.08, hunger: 0.09, strain: -0.05, frustration: -0.09, satisfaction: 0.03 },
  destroy: { energy: -0.03, hunger: 0.05 },
  talk: { energy: -0.02, hunger: 0.05 },
}

/** Move his needs on by `minutes` of an activity. */
export function exert(n: Needs, e: Exertion, minutes: number): Needs {
  const h = minutes / 60
  const r = RATES[e.verb]
  const out = { ...n }
  for (const k of Object.keys(r) as (keyof Needs)[]) out[k] = clamp(out[k] + (r[k] ?? 0) * h)
  if (e.verb === "paint" || e.verb === "sketch" || e.verb === "look") out.strain = clamp(out.strain + 0.12 * (e.glare ?? 0) * h)
  if (e.verb === "paint" || e.verb === "sketch" || e.verb === "write") out.strain = clamp(out.strain + 0.1 * (e.dim ?? 0) * h)
  if (e.outdoors && e.harsh) out.energy = clamp(out.energy - 0.04 * e.harsh * h)
  // striking light lifts him when he is out in it and awake
  if (e.verb !== "sleep" && e.outdoors) out.inspiration = clamp(out.inspiration + 0.08 * ((e.striking ?? 0) - 0.35) * h)
  // the slow needs drift back to where they settle: a half-life of fourteen hours awake, nine
  // asleep, so a black day is still with him at breakfast but mostly gone in two
  const k = 1 - Math.pow(0.5, h / (e.verb === "sleep" ? 9 : 14))
  for (const key of ["frustration", "satisfaction", "inspiration"] as const) out[key] = clamp(out[key] + (REST_POINT[key] - out[key]) * k)
  return out
}

/** A jolt from an event: a canvas going well, rain on the palette, a canvas destroyed. */
export function jolt(n: Needs, d: Partial<Needs>): Needs {
  const out = { ...n }
  for (const k of Object.keys(d) as (keyof Needs)[]) out[k] = clamp(out[k] + (d[k] ?? 0))
  return out
}

/** How he feels, in words: what the mind is shown instead of the numbers. */
export function feelings(n: Needs): string[] {
  const f: string[] = []
  if (n.energy < 0.15) f.push("worn out")
  else if (n.energy < 0.35) f.push("tired")
  else if (n.energy > 0.8) f.push("rested")
  if (n.hunger > 0.75) f.push("very hungry")
  else if (n.hunger > 0.5) f.push("hungry")
  if (n.strain > 0.65) f.push("his eyes ache")
  else if (n.strain > 0.4) f.push("his eyes are tired")
  if (n.frustration > 0.7) f.push("in a black temper with the work")
  else if (n.frustration > 0.45) f.push("irritable")
  if (n.satisfaction > 0.7) f.push("pleased with the work")
  else if (n.satisfaction < 0.2) f.push("dissatisfied with everything he has done")
  if (n.inspiration > 0.7) f.push("itching to paint")
  else if (n.inspiration < 0.2) f.push("flat, with no wish to paint")
  return f
}

/** One word for the mood the needs add up to. */
export function mood(n: Needs): string {
  const v = n.satisfaction - n.frustration + 0.5 * (n.inspiration - 0.35)
  if (n.energy < 0.2) return "weary"
  if (n.frustration > 0.7) return "despairing"
  if (v > 0.45) return "elated"
  if (v > 0.2) return "content"
  if (v > -0.05) return "even"
  if (v > -0.3) return "restless"
  return "low"
}
