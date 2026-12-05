// The mind behind each move. The simple mind needs no model and no credential and runs the
// whole loop. The Copilot mind (LILYHOUR_MIND=copilot plus a token) takes plans, painting
// intents, judgements and reflections on the strong model and routine moves on the small one,
// under a daily credit cap. Past 70% of the cap routine moves go back to the simple mind; past
// the cap every move does, and the tick slows. Nothing about his time changes.
import { SimpleMind } from "./simple"
import type { Mind } from "./types"

/** Credits a sim-day may spend before the Copilot mind steps aside. Brandon's decision; see README. */
export const DAILY_CREDIT_CAP = Number(process.env.LILYHOUR_DAILY_CREDITS ?? 20)
export const ROUTINE_SHARE = 0.7

export interface MindSet {
  strong: Mind
  routine: Mind
  simple: SimpleMind
  /** for the tick log: which minds are in play */
  label: string
  /** the cap is reached: the tick slows */
  capped: boolean
}

export function copilotWanted(): boolean {
  return process.env.LILYHOUR_MIND === "copilot"
}

let copilot: { strong: Mind; routine: Mind } | null | undefined

/** The minds for a tick, given what today has already spent. */
export async function mindsFor(spentToday: number): Promise<MindSet> {
  const simple = new SimpleMind()
  const capped = spentToday >= DAILY_CREDIT_CAP
  if (!copilotWanted()) return { strong: simple, routine: simple, simple, label: "simple", capped }
  // past the cap the Copilot runtime is not even started
  if (capped) return { strong: simple, routine: simple, simple, label: "simple (credit cap)", capped }
  if (copilot === undefined) {
    try {
      const m = await import("./copilot")
      copilot = await m.copilotMinds()
    } catch (e) {
      console.error(`copilot mind unavailable, the simple mind runs: ${(e as Error).message}`)
      copilot = null
    }
  }
  if (!copilot) return { strong: simple, routine: simple, simple, label: "simple (copilot unavailable)", capped }
  const routine = spentToday >= DAILY_CREDIT_CAP * ROUTINE_SHARE ? simple : copilot.routine
  return { strong: copilot.strong, routine, simple, label: routine === simple ? "copilot strong, simple routine" : "copilot", capped }
}
