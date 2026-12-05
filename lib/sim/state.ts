// The world's own state between ticks: where he is, what he is doing and until when, how he
// feels, and the sitting in progress. One jsonb row; everything else lives in its own table.
import type { PlaceId } from "../world/garden"
import { addDays, atLocal, local } from "../world/clock"
import type { DayPlan, Provenance, Verb } from "../mind/types"
import { FRESH, type Needs } from "../mind/needs"
import { sunMinutes } from "../mind/perceive"

export interface Act {
  verb: Verb | "sleep"
  place: PlaceId
  target?: string
  from: string
  until: string
  reason: string
  mind: Provenance
  canvasId?: number
}

export interface Sitting {
  canvasId: number
  sittingId: number
  startedAt: string
  /** minutes he meant to give it */
  intended: number
  nextStepBack: string
  stepBacks: number
  errStart: number
  /** error at the last step back */
  before: number
  scraped: boolean
  changes: number
  /** sim seconds of paint laid this sitting, and strokes */
  paintedSec: number
  strokes: number
  /** days since the canvas was begun, for how wet the paint underneath is */
  dayIndex: number
  /** step backs in a row that found the plan with nothing left to lay */
  spentBacks?: number
  /** when the reference view was last rendered */
  renderedAt?: string
}

export interface PendingDecision {
  verb: Verb
  target?: string
  minutes: number
  reason: string
  mind: Provenance
}

export interface WorldState {
  v: 1
  place: PlaceId
  awake: boolean
  act: Act
  /** what he set out to do when a walk had to come first */
  next?: PendingDecision
  needs: Needs
  /** the local day he woke into */
  day: string
  plan?: DayPlan
  sitting?: Sitting
  /** minutes painted on `day` */
  paintedToday: number
  /** the last day he wrote in his journal */
  wrote?: string
  /** the last day of each meal */
  ate: { breakfast?: string; lunch?: string; dinner?: string }
  /** days he painted, newest last, kept for a fortnight */
  paintedDays: string[]
  /** the last few things he did, in his words */
  recent: string[]
  /** model credits spent on `day` (the Copilot mind only) */
  credits: { day: string; spent: number; calls: number }
  /** decisions made, for seeds */
  seq: number
  /** the last night whose routine (reflection, consolidation, checks) has run */
  lastNight?: string
  /** canvases whose sitting ended today: put away until tomorrow */
  putAway?: { day: string; ids: number[] }
}

/** Wake an hour before sunrise, not before half past four nor after six. */
export function wakeMinute(day: string): number {
  const { rise } = sunMinutes(day)
  return Math.max(270, Math.min(360, rise - 60))
}

/** To bed at nine in the dark months, half past nine in the light ones. */
export function bedMinute(day: string): number {
  const m = Number(day.slice(5, 7))
  return m >= 4 && m <= 9 ? 21 * 60 + 30 : 21 * 60
}

export function wakeAt(day: string): Date {
  return atLocal(day, wakeMinute(day))
}

/** The household's meals, at the household's hours: the only fixed points of his day. */
export const MEALS = {
  breakfast: { from: (day: string) => wakeMinute(day) + 20, to: (day: string) => wakeMinute(day) + 120 },
  lunch: { from: () => 11 * 60 + 30, to: () => 13 * 60 },
  dinner: { from: () => 19 * 60, to: () => 20 * 60 + 30 },
} as const

export type Meal = keyof typeof MEALS

/** World events at an instant: the meal bells and bedtime. */
export function eventsAt(s: WorldState, at: Date): string[] {
  const l = local(at)
  const out: string[] = []
  for (const k of Object.keys(MEALS) as Meal[]) {
    const m = MEALS[k]
    if (l.minute >= m.from(l.day) && l.minute < m.to(l.day) && s.ate[k] !== l.day) out.push(`meal:${k}`)
  }
  if (l.minute >= bedMinute(l.day) || l.day !== s.day) out.push("bedtime")
  return out
}

/** The next meal bell he might be called away by, after `at`, the same day. */
export function nextMeal(s: WorldState, at: Date): { meal: Meal; at: Date } | undefined {
  const l = local(at)
  let best: { meal: Meal; from: number } | undefined
  for (const k of Object.keys(MEALS) as Meal[]) {
    if (s.ate[k] === l.day) continue
    const from = MEALS[k].from(l.day)
    if (from > l.minute && (best === undefined || from < best.from)) best = { meal: k, from }
  }
  return best && { meal: best.meal, at: atLocal(l.day, best.from) }
}

export function nextBell(s: WorldState, at: Date): Date | undefined {
  return nextMeal(s, at)?.at
}

/** A fresh world: he wakes on `day` in his bedroom. */
export function freshState(day: string): WorldState {
  const at = wakeAt(day)
  return {
    v: 1,
    place: "bedroom",
    awake: false,
    act: { verb: "sleep", place: "bedroom", from: atLocal(addDays(day, -1), bedMinute(day)).toISOString(), until: at.toISOString(), reason: "Asleep.", mind: "world" },
    needs: { ...FRESH },
    day: addDays(day, -1),
    paintedToday: 0,
    ate: {},
    paintedDays: [],
    recent: [],
    credits: { day, spent: 0, calls: 0 },
    seq: 0,
    // the night before the world began is not his to reflect on
    lastNight: addDays(day, -1),
  }
}
