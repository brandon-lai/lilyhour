// Turning the world into what he perceives: the day's bands of light, the kind of light (the effect
// a canvas is kept for), and what he sees when he looks at a view on purpose.
import { local } from "../world/clock"
import type { Env } from "../world/light"
import type { View } from "../world/render"
import { KIND } from "../world/render"
import { sunTimes } from "../world/sun"
import { skyOf, type Sky } from "../world/weather"
import type { Band, Family, Light, ViewNote } from "./types"

export function sunMinutes(day: string): { rise: number; set: number } {
  const t = sunTimes(day)
  return { rise: local(t.rise).minute, set: local(t.set).minute }
}

/**
 * Light to paint by, a world rule: from a quarter of an hour before sunrise to ten minutes after
 * sunset, and never in rain or snow. (The first rehearsal used "the sun above -3 degrees" and only
 * checked it at step-backs, half an hour apart, so dusk sittings ran on to six in the dark.)
 */
export const PAINT_LIGHT = { beforeRise: 15, afterSet: 10 } as const
const WET: Sky[] = ["rain", "heavy rain", "storm", "snow"]

// The window is [rise - 15, set + 10): the world calls the light's end at set + 10 exactly, and in
// the second rehearsal an inclusive end left that minute "paintable", so step-backs fired six
// times at the same minute with nothing painted between them.
export function paintableAt(minute: number, rise: number, set: number, sky: Sky): boolean {
  if (minute < rise - PAINT_LIGHT.beforeRise || minute >= set + PAINT_LIGHT.afterSet) return false
  return !WET.includes(sky)
}

/** Minutes of painting light left today (0 once it has gone). */
export function lightLeft(minute: number, set: number): number {
  return Math.max(0, set + PAINT_LIGHT.afterSet - minute)
}

/** Whether the rain (not the dark) is what keeps him from the easel. */
export function wetSky(sky: Sky): boolean {
  return WET.includes(sky)
}

/**
 * The day's journal is kept in the evening: from sunset, or from the dinner hour in the long
 * days of summer, when the sun is still up at bedtime. (In the first rehearsal he could write
 * "the day" at half past six in the morning, with the afternoon's weather already in it.)
 */
export function journalTime(minute: number, sunset: number): boolean {
  return minute >= Math.min(sunset, 19 * 60)
}

export function bandAt(minute: number, rise: number, set: number): Band {
  if (minute < rise - 60 || minute > set + 60) return "night"
  if (minute < rise + 30) return "dawn"
  if (minute > set - 30) return "dusk"
  const third = (set - 30 - (rise + 30)) / 3
  if (minute < rise + 30 + third) return "early"
  if (minute < rise + 30 + 2 * third) return "mid"
  return "late"
}

export function familyOf(sky: Sky, env?: Pick<Env, "mist" | "snow">): Family {
  if (sky === "snow" || (env && env.snow > 0.5)) return "snow"
  if (sky === "drizzle" || sky === "rain" || sky === "heavy rain" || sky === "storm") return "rain"
  if (sky === "mist" || sky === "fog" || (env && env.mist > 0.45)) return "mist"
  if (sky === "overcast") return "grey"
  if (sky === "broken cloud") return "broken"
  return "sun"
}

export function lightOf(env: Env): Light {
  const l = local(env.at)
  const { rise, set } = sunMinutes(l.day)
  return { family: familyOf(skyOf(env.weather), env), band: bandAt(l.minute, rise, set) }
}

/** Two lights are the same effect when the kind of light and the time of day agree; a broken sky passes for either neighbour. */
export function sameEffect(a: Light, b: Light): boolean {
  if (a.band !== b.band) return false
  if (a.family === b.family) return true
  const near: Record<Family, Family[]> = { sun: ["broken"], broken: ["sun", "grey"], grey: ["broken", "mist"], mist: ["grey"], rain: [], snow: [] }
  return near[a.family].includes(b.family)
}

export const BAND_WORDS: Record<Band, string> = {
  night: "at night",
  dawn: "at dawn",
  early: "in the early light",
  mid: "in the middle of the day",
  late: "in the late light",
  dusk: "at dusk",
}

export const FAMILY_WORDS: Record<Family, string> = {
  sun: "sun",
  broken: "broken cloud",
  grey: "grey weather",
  mist: "mist",
  rain: "rain",
  snow: "snow",
}

/** The series a canvas belongs to: same motif, same month, same kind of light. */
export function seriesKey(motif: string, month: number, family: Family): string {
  return `${motif}:${month}:${family}`
}

function srgbToLinear(c: number): number {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

/** What he sees when he looks at a view on purpose, measured from a small render of it. */
export function viewNote(motif: string, view: View, env: Env): ViewNote {
  const n = view.w * view.h
  let sumL = 0
  let sumL2 = 0
  let warm = 0
  const lum = new Float32Array(n)
  let waterBright = 0
  let water = 0
  for (let i = 0; i < n; i++) {
    const r = srgbToLinear(view.rgb[i * 3])
    const g = srgbToLinear(view.rgb[i * 3 + 1])
    const b = srgbToLinear(view.rgb[i * 3 + 2])
    const L = Math.cbrt(0.2126 * r + 0.7152 * g + 0.0722 * b)
    lum[i] = L
    sumL += L
    sumL2 += L * L
    warm += (view.rgb[i * 3] - view.rgb[i * 3 + 2]) / 255
    const k = view.kind[i]
    if (k === KIND.water || k === KIND.pad) {
      water++
      if (L > 0.9) waterBright++
    }
  }
  const brightness = sumL / n
  const contrast = Math.sqrt(Math.max(0, sumL2 / n - brightness * brightness))
  // the darkest fifth: what colour are the shadows?
  const sorted = Float32Array.from(lum).sort()
  const cut = sorted[Math.floor(n * 0.2)]
  let sa = 0
  let sb = 0
  let sn = 0
  for (let i = 0; i < n; i++) {
    if (lum[i] > cut) continue
    const r = view.rgb[i * 3]
    const g = view.rgb[i * 3 + 1]
    const b = view.rgb[i * 3 + 2]
    sa += r - g
    sb += b - (r + g) / 2
    sn++
  }
  sa /= Math.max(1, sn)
  sb /= Math.max(1, sn)
  const shadowHue: ViewNote["shadowHue"] = Math.abs(sa) + Math.abs(sb) < 6 ? "grey" : sb > 4 && sa > 0 ? "violet" : sb > 4 ? "blue" : "green"
  const glare = water ? Math.min(1, (waterBright / water) * 8) : 0
  const ripple = Math.min(1, env.weather.wind / 25)
  const words: string[] = []
  const sky = skyOf(env.weather)
  if (env.mist > 0.5) words.push("everything drowned in mist")
  else if (env.mist > 0.2) words.push("a veil of mist on the water")
  if (env.sun.elevation > 0 && env.sun.elevation < 12 && (sky === "clear" || sky === "bright" || sky === "broken cloud")) words.push("low light, long shadows")
  if (glare > 0.3) words.push("glare off the water")
  if (env.rain > 0.1) words.push("rain pocking the surface")
  else if (ripple > 0.4) words.push("the wind breaking up the reflections")
  else if (ripple < 0.1) words.push("the reflections perfectly still")
  if (env.snow > 0.3) words.push("snow on the banks")
  else if (env.frost > 0.4) words.push("frost on the grass")
  words.push(`the shadows ${shadowHue === "grey" ? "grey" : shadowHue}`)
  words.push(brightness > 0.62 ? "high and bright" : brightness < 0.38 ? "dark and low" : "a middle key")
  return {
    motif,
    brightness: round(brightness),
    warmth: round(warm / n),
    contrast: round(contrast),
    mist: round(env.mist),
    glare: round(glare),
    ripple: round(ripple),
    shadowHue,
    words: words.join(", "),
  }
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000
}

/** "a quarter past nine" */
export function clockWords(minute: number): string {
  const h = Math.floor(minute / 60) % 24
  const m = minute % 60
  const names = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"]
  const r = Math.round(m / 15) * 15
  const hh = r === 60 ? (h + 1) % 24 : h
  const name = names[hh % 12]
  const part = hh < 12 ? "in the morning" : hh < 18 ? "in the afternoon" : "in the evening"
  if (r === 0 || r === 60) return `${name} o'clock ${part}`
  if (r === 15) return `a quarter past ${name}`
  if (r === 30) return `half past ${name}`
  return `a quarter to ${names[(hh + 1) % 12]}`
}
