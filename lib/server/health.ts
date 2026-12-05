// What the health page and /api/health show: whether the world is ticking on its own, with no
// secrets in it. "Days with no fix" counts from the latest of: going live, the world's code
// changing (every deploy that touches the world counts as a fix), and any recorded intervention.
import { CORE_HASH } from "../mind/identity"
import { DAILY_CREDIT_CAP } from "../mind"
import { atLocal, local } from "../world/clock"
import { CODE_HASH } from "../sim/code-hash.generated"
import type { Sql } from "../sim/db"

/**
 * The scheduler asks every minute whether a step is due, and a failed tick is retried five minutes
 * later, so a world this far past its own next step has stopped. Measured against the world's
 * schedule rather than the last tick's age, because the gap between ticks varies: an hour while he
 * sleeps, twice that when the daily cap slows him.
 */
const OVERDUE_MIN = 20
const DAY = 86400000

export interface Health {
  /** he is running on his own: the world is stepping on schedule (a failed tick that is being retried still counts) */
  ok: boolean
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
  const [iv] = await sql<{ at: Date; what: string }[]>`select at, what from public.interventions order by at desc limit 1`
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
    ok: !!w && !!last && !overdue,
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
    code: { deployed: CODE_HASH, ticking: w?.code_hash ?? null, identityCoreUnchanged: w ? w.core_hash === CORE_HASH : null },
    cron,
  }
}
