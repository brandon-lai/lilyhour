// What a mind sees and what it may answer. Both minds (the simple one and the Copilot one) take the
// same perception and answer in the same shapes; the world checks every answer before acting on it.
import type { PlaceId } from "../world/garden"
import type { Sky, WeatherHour } from "../world/weather"
import type { Needs } from "./needs"

/**
 * The PRD's fixed verbs. Phase 1 has nobody to talk to and no letters, so `talk` exists but is never
 * offered, and `write` means his own journal. (README, "His mind".)
 */
export const VERBS = ["walk", "look", "sketch", "paint", "rest", "eat", "talk", "write", "garden", "destroy"] as const
export type Verb = (typeof VERBS)[number]
export const OFFERED: Verb[] = ["walk", "look", "sketch", "paint", "rest", "eat", "write", "garden", "destroy"]

/** Who made a decision or wrote a line: the world's rules, the simple mind, or a named model. */
export type Provenance = "world" | "simple" | `copilot:${string}`

/** The day split by the sun, the way a painter of light divides it. */
export type Band = "night" | "dawn" | "early" | "mid" | "late" | "dusk"
/** The kind of light, coarsely: canvases are kept per effect. */
export type Family = "sun" | "broken" | "grey" | "mist" | "rain" | "snow"

export interface Light {
  family: Family
  band: Band
}

export interface CanvasNote {
  id: number
  title: string
  motif: string
  series: string
  light: Light
  status: "in_progress" | "finished" | "abandoned" | "destroyed"
  sittings: number
  minutes: number
  coverage: number
  error: number
  /** the light now is the light it was begun in */
  matches: boolean
  lastWorked?: string
  /** a sitting at it ended today: "stop for today" means today, so it waits for tomorrow */
  putAway?: boolean
  after: string
}

export interface MemoryNote {
  id: number
  at: string
  kind: string
  text: string
  importance: number
  valence: number
}

export interface BeliefNote {
  id: number
  key: string
  text: string
  strength: number
  kind: "belief" | "habit"
}

export interface PlanItem {
  band: Band
  verb: Verb
  motif?: string
  canvasId?: number
  /** only if the light is this */
  family?: Family
}

export interface DayPlan {
  paint: boolean
  items: PlanItem[]
  text: string
  mind: Provenance
  /** the sky he planned by; a day planned without painting turns only if this changes */
  family?: Family
  /** why a day is planned without painting (the simple mind's plans); it sets how easily the day turns */
  rest?: "rain" | "frustration" | "tired" | "off"
}

/** What he sees when he looks at a view on purpose: measured from a small render. */
export interface ViewNote {
  motif: string
  brightness: number
  warmth: number
  contrast: number
  mist: number
  glare: number
  ripple: number
  /** the dominant hue family of the shadows, for the intent */
  shadowHue: "violet" | "blue" | "green" | "grey"
  words: string
}

export interface Perception {
  at: string
  day: string
  /** local minute of the day */
  minute: number
  worldDate: string
  clock: string
  place: PlaceId
  spot?: string
  weather: WeatherHour
  sky: Sky
  weatherLine: string
  band: Band
  family: Family
  daylight: boolean
  sunrise: number
  sunset: number
  seasonWords: string[]
  /** world events at this moment: "the bell for lunch" */
  events: string[]
  /** the next meal bell today, if one is still to ring */
  nextBell?: { meal: string; in: number }
  needs: Needs
  feelings: string[]
  mood: string
  canvases: CanvasNote[]
  plan?: DayPlan
  memories: MemoryNote[]
  beliefs: BeliefNote[]
  view?: ViewNote
  /** minutes painted today */
  paintedToday: number
  wroteToday: boolean
  paintedDaysRunning: number
  recent: string[]
  /** credits left today for model calls; the simple mind ignores it */
  creditsLeft: number
}

export interface Decision {
  verb: Verb
  /** a place for walk/rest/eat/write, a motif for paint/sketch/look, a canvas id for destroy or look */
  target?: string
  minutes: number
  reason: string
  mind: Provenance
}

/** His intent for a canvas: the words, and the engine's settings they come to. */
export interface PaintIntent {
  motif: string
  after: string
  palette: string[]
  minutes: number
  warmth: number
  looseness: number
  shadowViolet: number
  key: number
  brokenness: number
  impasto: number
  text: string
  mind: Provenance
}

export type Verdict = "continue" | "change" | "scrape" | "stop" | "abandon" | "finish"

export interface Judgement {
  verdict: Verdict
  /** for "change": which way */
  change?: { looser?: number; warmer?: number }
  sign?: boolean
  words: string
  mind: Provenance
}

export interface StepBackNote {
  canvas: CanvasNote
  coverage: number
  error: number
  /** error at the last step back, or at the start of the sitting */
  before: number
  minutesThisSitting: number
  intendedMinutes: number
  planDone: boolean
  lightMatches: boolean
  stepBacks: number
}

export interface Reflection {
  text: string
  beliefs: { key: string; text: string; strength: number; kind: "belief" | "habit"; evidence: string[] }[]
  mind: Provenance
}

export interface DaySummary {
  day: string
  worldDate: string
  weatherLines: string[]
  memories: MemoryNote[]
  sittings: { canvas: string; motif: string; minutes: number; light: Light; progress: number; verdict?: string; satisfaction: number; band: Band; family: Family }[]
  finished: string[]
  abandoned: string[]
  destroyed: string[]
  needs: Needs
  beliefs: BeliefNote[]
  /** sittings over all days, for patterns */
  history: { motif: string; band: Band; family: Family; progress: number; satisfaction: number; day: string }[]
}

/**
 * What he sees, as small images (base64 WebP, about 384x288), for a mind that can look: the scene
 * from the easel, and at a step back the canvas beside it. The world makes them only for the
 * Copilot mind; the simple mind works from the numbers.
 */
export interface Look {
  scene?: string
  canvas?: string
}

export interface Mind {
  readonly name: Provenance
  plan(p: Perception): Promise<DayPlan>
  decide(p: Perception): Promise<Decision>
  intend(p: Perception, motif: string, view: ViewNote, look?: Look): Promise<PaintIntent>
  judge(p: Perception, s: StepBackNote, look?: Look): Promise<Judgement>
  reflect(p: Perception, d: DaySummary): Promise<Reflection>
  write(p: Perception, d: DaySummary): Promise<{ text: string; mind: Provenance }>
  /** credits spent by this mind since it was made */
  spent(): number
}
