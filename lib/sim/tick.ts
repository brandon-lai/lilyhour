// One tick of the world. Called by Supabase pg_cron (through pg_net) whenever the world's
// next_tick_at comes due; also by the local runner with a sim clock. It takes a lease on the
// world row (an overlapping call finds it taken and leaves), runs steps from where the world
// stopped up to now (so missed ticks catch up), writes each step in its own transaction, and
// schedules the next tick by what he is doing. An error ends the tick, is recorded, and the
// next try comes five minutes later; the world is left exactly as the last good step wrote it.
import { randomUUID } from "node:crypto"
import { addDays, local } from "../world/clock"
import { CORE_HASH } from "../mind/identity"
import { mindsFor, type MindSet } from "../mind"
import { CODE_HASH } from "./code-hash.generated"
import type { Sql } from "./db"
import { freshState, nextBell, wakeMinute, type WorldState } from "./state"
import { endTick, LEASE_SECONDS, LeaseLost, markLive, noteCode, releaseLease, startTick, takeLease } from "./store"
import { loadWeather } from "./weather"
import { lightEnds, step, type Ctx } from "./world"

export interface TickOptions {
  /** the sim clock; only the local runner passes it */
  now?: Date
  kind?: "live" | "rehearsal"
  /** wall-clock budget for starting new steps; the route's maxDuration is 120 s */
  wallMs?: number
  /** milliseconds of painting CPU per tick */
  paintBudgetMs?: number
  refreshWeather?: boolean
  fetcher?: typeof fetch
  log?: (line: string) => void
  /** tests inject minds; otherwise chosen by flag and today's spend */
  minds?: MindSet
  leaseSeconds?: number
}

export interface TickResult {
  ok: boolean
  busy: boolean
  steps: number
  simFrom?: string
  simTo?: string
  behind: boolean
  next?: string
  error?: string
  weather?: string
  mind?: string
  paintMs?: number
  wallMs: number
  status?: string
}

const MIN = 60000
/** the longest the world goes without a tick, so the health page and the weather stay fresh */
const HEARTBEAT_MIN = 60
const ERROR_RETRY_MIN = 5

/** A world that has never run: he is asleep until the next morning. */
async function ensureWorld(sql: Sql, now: Date) {
  const today = local(now).day
  const day = local(now).minute < wakeMinute(today) ? today : addDays(today, 1)
  const state = freshState(day)
  state.act.from = now.toISOString()
  await sql`insert into public.world (id, sim_at, state, next_tick_at, core_hash) values (1, ${now}, ${sql.json(state as never)}, ${now}, ${CORE_HASH}) on conflict (id) do nothing`
}

/**
 * When the world next needs a tick: the end of what he is doing, a bell, waking.
 *
 * While he paints, the world ticks on the heartbeat rather than at every step-back. A painting
 * tick replays the canvas's whole stroke log and renders his view afresh, and on Vercel that is
 * nearly all of the project's Active CPU, an allowance shared by every project on Brandon's team
 * (README, "Limits"). The step-backs inside the hour still happen at their own sim times, run by
 * the next tick's catch-up, so his day is the same; only the now line lags, and it says "as of"
 * when. A bell and the light's end keep their own ticks, so the now line never leaves him at the
 * easel through lunch or into the dark.
 */
export function nextTickAt(ctx: Pick<Ctx, "state" | "simAt">, now: Date, capped: boolean): Date {
  const s = ctx.state
  const beat = (capped ? 2 : 1) * HEARTBEAT_MIN
  let due = now.getTime() + beat * MIN
  const consider = (d: Date | string | undefined) => {
    if (d) due = Math.min(due, new Date(d).getTime())
  }
  if (s.act.verb === "sleep") consider(s.act.until)
  else if (s.sitting) {
    consider(nextBell(s, now))
    consider(lightEnds(now))
  } else consider(s.act.until)
  // never sooner than a minute (pg_cron's grain), and slowed when the credit cap is reached
  const floor = now.getTime() + (capped ? 2 : 1) * MIN
  return new Date(Math.max(due, floor))
}

/**
 * Three failed ticks in a row at the same moment means a step that cannot pass. The world steps
 * round it so he is never stuck: a canvas that cannot be painted is flagged as faulted and set
 * aside (never abandoned or finished for him), a night routine that cannot run is skipped, and
 * anything else becomes a short rest. Each recovery is written to the tick log and the canvas.
 */
async function recoverIfStuck(sql: Sql, leaseId: string, s: WorldState, simFrom: Date, log: (l: string) => void) {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from (select ok, sim_from from public.ticks where not busy and finished_at is not null order by started_at desc limit 3) t
    where not ok and sim_from = ${simFrom}`
  if (n < 3) return
  let what: string
  if (s.sitting) {
    const id = s.sitting.canvasId
    await sql`update public.canvases set faulted = true, note = concat_ws(' ', note, ${`Faulted at ${simFrom.toISOString()}: three ticks in a row failed while painting it, so the world set it aside. He did not abandon it.`}::text) where id = ${id}`
    s.sitting = undefined
    what = `canvas ${id} flagged as faulted`
  } else if (s.act.verb === "sleep" && s.lastNight !== s.day) {
    s.lastNight = s.day
    what = `night routine for ${s.day} skipped`
  } else what = `${s.act.verb} replaced by a rest`
  if (s.act.verb !== "sleep") {
    s.next = undefined
    s.act = { verb: "rest", place: s.place, from: simFrom.toISOString(), until: new Date(simFrom.getTime() + 15 * MIN).toISOString(), reason: "(The world stumbled here; he rests.)", mind: "world" }
  }
  await sql`update public.world set state = ${sql.json(s as never)} where id = 1 and lease_id = ${leaseId}`
  await sql`insert into public.ticks (code_hash, ok, status, error, sim_from, sim_to, finished_at) values (${CODE_HASH}, true, 'recovered', ${what}, ${simFrom}, ${simFrom}, now())`
  log(`recovered from a stuck step at ${simFrom.toISOString()}: ${what}`)
}

/** CPU this tick used (user + system), the unit Vercel bills as Active CPU. */
function cpuMs(from: NodeJS.CpuUsage): number {
  const d = process.cpuUsage(from)
  return Math.round((d.user + d.system) / 1000)
}

export async function tick(sql: Sql, opts: TickOptions = {}): Promise<TickResult> {
  const t0 = performance.now()
  const cpu0 = process.cpuUsage()
  const now = opts.now ?? new Date()
  const leaseId = randomUUID()
  const kind = opts.kind ?? "live"
  const log = opts.log ?? ((line: string) => console.log(line))
  let w = await takeLease(sql, leaseId, opts.leaseSeconds ?? LEASE_SECONDS)
  if (!w) {
    const [exists] = await sql`select 1 from public.world where id = 1`
    if (!exists) {
      await ensureWorld(sql, now)
      w = await takeLease(sql, leaseId, opts.leaseSeconds ?? LEASE_SECONDS)
    }
  }
  if (!w) {
    // another tick holds the world: leave it be, and say so
    const id = await startTick(sql, CODE_HASH)
    await endTick(sql, id, { steps: 0, ok: true, busy: true, wallMs: Math.round(performance.now() - t0), cpuMs: cpuMs(cpu0), status: "busy" })
    return { ok: true, busy: true, steps: 0, behind: false, wallMs: Math.round(performance.now() - t0), status: "busy" }
  }
  const tickId = await startTick(sql, CODE_HASH)
  if (kind === "live") {
    await noteCode(sql, CODE_HASH, now)
    await markLive(sql, now)
  }
  const simFrom = new Date(w.sim_at)
  await recoverIfStuck(sql, leaseId, w.state, simFrom, log)
  let steps = 0
  let ctx: Ctx | undefined
  let mindLabel = "simple"
  let weatherNote: string | undefined
  try {
    const weather = await loadWeather(sql, simFrom, now, { refresh: opts.refreshWeather ?? true, fetcher: opts.fetcher })
    weatherNote = weather.fetch === "failed" ? `${weather.source} (open-meteo failed: ${weather.error})` : weather.source
    if (weather.fetch === "failed") log(`weather: Open-Meteo failed (${weather.error}); using the cache and the seasonal model`)
    const state = w.state
    const spentToday = state.credits.day === local(now).day ? state.credits.spent : 0
    const m = opts.minds ?? (await mindsFor(spentToday))
    mindLabel = m.label
    ctx = {
      sql,
      leaseId,
      now,
      kind,
      minds: { strong: m.strong, routine: m.routine },
      simple: m.simple,
      hours: weather.hours,
      simAt: simFrom,
      state,
      // an hour at the easel on a mature canvas (replaying some 25,000 strokes, then painting)
      // takes about 9 s of a Vercel CPU; a tick that ran out would only open the canvas again
      paintBudgetMs: opts.paintBudgetMs ?? 20000,
      paintMs: 0,
      log,
      credits: 0,
    }
    // A step can wait on up to three model calls (plan, decide, intend), each cut off at about 25 s;
    // with the Copilot mind the tick starts new steps for 15 s only, so it ends inside maxDuration.
    const wall = opts.wallMs ?? (m.strong === m.simple ? 25000 : 15000)
    let r: Awaited<ReturnType<typeof step>> = "advanced"
    while (performance.now() - t0 < wall && steps < 5000) {
      r = await step(ctx)
      if (r !== "advanced") break
      steps++
    }
    const behind = ctx.simAt.getTime() < now.getTime() - MIN
    const capped = m.capped ?? false
    const next = behind ? now : nextTickAt(ctx, now, capped)
    const wallMs = Math.round(performance.now() - t0)
    const status = behind ? "behind" : "caught-up"
    await endTick(sql, tickId, { simFrom, simTo: ctx.simAt, steps, ok: true, mind: mindLabel, credits: ctx.credits, wallMs, cpuMs: cpuMs(cpu0), paintMs: Math.round(ctx.paintMs), weatherSource: weatherNote, status })
    await releaseLease(sql, leaseId, next)
    return { ok: true, busy: false, steps, simFrom: simFrom.toISOString(), simTo: ctx.simAt.toISOString(), behind, next: next.toISOString(), weather: weatherNote, mind: mindLabel, paintMs: Math.round(ctx.paintMs), wallMs, status }
  } catch (e) {
    const err = e as Error
    const lost = err instanceof LeaseLost
    const msg = `${err.name}: ${err.message}`.slice(0, 2000)
    log(`tick failed: ${msg}\n${err.stack ?? ""}`)
    const wallMs = Math.round(performance.now() - t0)
    const next = new Date(now.getTime() + ERROR_RETRY_MIN * MIN)
    await endTick(sql, tickId, { simFrom, simTo: ctx?.simAt, steps, ok: false, error: msg, mind: mindLabel, credits: ctx?.credits ?? 0, wallMs, cpuMs: cpuMs(cpu0), paintMs: Math.round(ctx?.paintMs ?? 0), weatherSource: weatherNote, status: lost ? "lease-lost" : "error" }).catch(() => {})
    if (!lost) await releaseLease(sql, leaseId, next).catch(() => {})
    return { ok: false, busy: false, steps, simFrom: simFrom.toISOString(), simTo: ctx?.simAt.toISOString(), behind: true, next: next.toISOString(), error: msg, mind: mindLabel, wallMs, status: lost ? "lease-lost" : "error" }
  }
}
