// What the health page and /api/health show: whether the world is ticking on its own, with no
// secrets in it. "Days with no fix" counts from the latest of: going live, the world's code
// changing (every deploy that touches the world counts as a fix), and any recorded intervention.
import { CORE_HASH } from "../mind/identity"
import { DAILY_CREDIT_CAP } from "../mind"
import { addDays, atLocal, local } from "../world/clock"
import { CODE_HASH } from "../sim/code-hash.generated"
import type { Sql } from "../sim/db"

/**
 * The scheduler asks every minute whether a step is due, and a failed tick is retried five minutes
 * later, so a world this far past its own next step has stopped. Measured against the world's
 * schedule rather than the last tick's age, because the gap between ticks varies: an hour while he
 * sleeps, twice that when the daily cap slows him.
 */
const OVERDUE_MIN = 20
/**
 * A failed tick is retried five minutes later, so a world whose every tick fails is never overdue.
 * Three failures in a row (about fifteen minutes) means it is not running, whatever the schedule
 * says; three is also the point at which the tick steps round a stuck step (lib/sim/tick.ts).
 */
export const FAIL_STREAK = 3
const DAY = 86400000

export interface Health {
  /** he is running on his own: the world is stepping on schedule, and fewer than three ticks in a row have failed */
  ok: boolean
  /** ticks that failed since the last good one (a 'recovered' row, written when the world steps round a stuck step, does not count as good) */
  failedInARow: number
  checkedAt: string
  giverny: { day: string; time: string }
  live: boolean
  liveSince: string | null
  world: { simAt: string; behindMinutes: number; nextTickAt: string } | null
  lastTick: { at: string; ok: boolean; status: string | null; steps: number; wallMs: number | null; mind: string | null; weather: string | null; error: string | null } | null
  today: { ticks: number; busy: number; errors: number; steps: number; credits: number; creditCap: number; cpuSeconds: number }
  /** what running him costs: AI Credits (none while the simple mind runs) and hosting, which is free */
  cost: { creditsToday: number; creditsLast30Days: number; hostingUsd: 0; cpuSecondsLast30Days: number }
  noFix: { days: number; since: string; reason: "went live" | "world code changed" | "intervention" } | null
  lastIntervention: { at: string; what: string } | null
  /**
   * The PRD's success metrics the world can count for itself, over the last seven days in Giverny
   * (or since he went live, if that is sooner). Canvases count by the day they came off the easel;
   * one he gave up and later destroyed counts as destroyed.
   */
  week: { since: string; begun: number; finished: number; abandoned: number; destroyed: number; daysPainted: number } | null
  /** Cost per sim-day: each of the last seven days in Giverny, newest first, by the day each tick lived through. */
  days: { day: string; ticks: number; errors: number; credits: number; cpuSeconds: number }[]
  code: { deployed: string; ticking: string | null; identityCoreUnchanged: boolean | null }
  cron: { lastRun: string | null; status: string | null } | null
}

export async function health(sql: Sql, now = new Date()): Promise<Health> {
  const l = local(now)
  const dayStart = atLocal(l.day, 0)
  const [w] = await sql<{ sim_at: Date; next_tick_at: Date; live_since: Date | null; code_hash: string | null; code_since: Date | null; core_hash: string }[]>`
    select sim_at, next_tick_at, live_since, code_hash, code_since, core_hash from public.world where id = 1`
  const [last] = await sql<{ started_at: Date; finished_at: Date | null; ok: boolean; status: string | null; steps: number; wall_ms: number | null; mind: string | null; weather_source: string | null; error: string | null }[]>`
    select started_at, finished_at, ok, status, steps, wall_ms, mind, weather_source, error from public.ticks
    where not busy and finished_at is not null order by started_at desc limit 1`
  const [t] = await sql<{ ticks: number; busy: number; errors: number; steps: number; credits: string; cpu_ms: number }[]>`
    select count(*) filter (where not busy)::int as ticks, count(*) filter (where busy)::int as busy,
      count(*) filter (where not ok and not busy and finished_at is not null)::int as errors,
      coalesce(sum(steps), 0)::int as steps, coalesce(sum(credits), 0)::text as credits, coalesce(sum(cpu_ms), 0)::int as cpu_ms
    from public.ticks where started_at >= ${dayStart}`
  const [m] = await sql<{ credits: string; cpu_ms: number }[]>`
    select coalesce(sum(credits), 0)::text as credits, coalesce(sum(cpu_ms), 0)::int as cpu_ms
    from public.ticks where started_at >= ${new Date(now.getTime() - 30 * DAY)}`
  const [f] = await sql<{ n: number }[]>`
    select count(*)::int as n from public.ticks
    where not busy and finished_at is not null and not ok
      and started_at > (select coalesce(max(started_at), '-infinity') from public.ticks where not busy and finished_at is not null and ok and status is distinct from 'recovered')`
  const [iv] = await sql<{ at: Date; what: string }[]>`select at, what from public.interventions order by at desc limit 1`
  const weekStart = atLocal(addDays(l.day, -6), 0)
  // the sim time a tick lived through, so a catch-up after an outage is charged to the day it caught up
  const days = await sql<{ day: string; ticks: number; errors: number; credits: string; cpu_ms: number }[]>`
    select to_char((coalesce(sim_from, started_at) at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') as day,
      count(*) filter (where not busy)::int as ticks,
      count(*) filter (where not ok and not busy and finished_at is not null)::int as errors,
      coalesce(sum(credits), 0)::text as credits, coalesce(sum(cpu_ms), 0)::int as cpu_ms
    from public.ticks where coalesce(sim_from, started_at) >= ${weekStart} and coalesce(sim_from, started_at) <= ${now}
    group by 1 order by 1 desc`
  let week: Health["week"] = null
  if (w?.live_since) {
    const since = new Date(Math.max(weekStart.getTime(), new Date(w.live_since).getTime()))
    const [c] = await sql<{ begun: number; finished: number; abandoned: number; destroyed: number }[]>`
      select count(*) filter (where begun_at >= ${since})::int as begun,
        count(*) filter (where status = 'finished' and ended_at >= ${since})::int as finished,
        count(*) filter (where status = 'abandoned' and ended_at >= ${since})::int as abandoned,
        count(*) filter (where status = 'destroyed' and ended_at >= ${since})::int as destroyed
      from public.canvases where begun_at <= ${now}`
    const [p] = await sql<{ n: number }[]>`
      select count(distinct day)::int as n from public.sittings where started_at >= ${since} and started_at <= ${now}`
    week = { since: since.toISOString(), ...c, daysPainted: p.n }
  }
  let cron: Health["cron"] = null
  try {
    const [c] = await sql<{ start_time: Date | null; status: string | null }[]>`
      select d.start_time, d.status from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where j.jobname = 'lilyhour-tick' order by d.start_time desc limit 1`
    cron = { lastRun: c?.start_time ? new Date(c.start_time).toISOString() : null, status: c?.status ?? null }
  } catch {
    cron = null // no pg_cron here (a local database)
  }

  let noFix: Health["noFix"] = null
  if (w?.live_since) {
    const marks: { at: Date; reason: NonNullable<Health["noFix"]>["reason"] }[] = [{ at: new Date(w.live_since), reason: "went live" }]
    if (w.code_since) marks.push({ at: new Date(w.code_since), reason: "world code changed" })
    if (iv) marks.push({ at: new Date(iv.at), reason: "intervention" })
    const latest = marks.reduce((a, b) => (b.at > a.at ? b : a))
    noFix = { days: Math.max(0, Math.floor((now.getTime() - latest.at.getTime()) / DAY)), since: latest.at.toISOString(), reason: latest.reason }
  }
  const lastAt = last ? new Date(last.finished_at ?? last.started_at) : null
  const overdue = !w || now.getTime() - new Date(w.next_tick_at).getTime() > OVERDUE_MIN * 60000
  return {
    ok: !!w && !!last && !overdue && f.n < FAIL_STREAK,
    failedInARow: f.n,
    checkedAt: now.toISOString(),
    giverny: { day: l.day, time: `${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")}` },
    live: !!w?.live_since,
    liveSince: w?.live_since ? new Date(w.live_since).toISOString() : null,
    world: w ? { simAt: new Date(w.sim_at).toISOString(), behindMinutes: Math.max(0, Math.round((now.getTime() - new Date(w.sim_at).getTime()) / 60000)), nextTickAt: new Date(w.next_tick_at).toISOString() } : null,
    lastTick: last
      ? { at: lastAt!.toISOString(), ok: last.ok, status: last.status, steps: last.steps, wallMs: last.wall_ms, mind: last.mind, weather: last.weather_source, error: last.error ? last.error.slice(0, 200) : null }
      : null,
    today: { ticks: t.ticks, busy: t.busy, errors: t.errors, steps: t.steps, credits: Number(t.credits), creditCap: DAILY_CREDIT_CAP, cpuSeconds: Math.round(t.cpu_ms / 100) / 10 },
    cost: { creditsToday: Number(t.credits), creditsLast30Days: Number(m.credits), hostingUsd: 0, cpuSecondsLast30Days: Math.round(m.cpu_ms / 1000) },
    noFix,
    lastIntervention: iv ? { at: new Date(iv.at).toISOString(), what: iv.what } : null,
    week,
    days: days.map((d) => ({ day: d.day, ticks: d.ticks, errors: d.errors, credits: Number(d.credits), cpuSeconds: Math.round(d.cpu_ms / 100) / 10 })),
    code: { deployed: CODE_HASH, ticking: w?.code_hash ?? null, identityCoreUnchanged: w ? w.core_hash === CORE_HASH : null },
    cron,
  }
}
