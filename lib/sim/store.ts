// Every query the world makes. The tick holds a lease on the world row; each step writes in one
// transaction that first checks the lease is still its own, so two ticks can never both act.
import type { Sql } from "./db"
import type { WorldState } from "./state"
import type { WeatherHour } from "../world/weather"
import type { BeliefNote, CanvasNote, Light, MemoryNote, Provenance } from "../mind/types"
import type { Reflection } from "../mind/types"

export interface WorldRow {
  sim_at: Date
  state: WorldState
  lease_until: Date | null
  lease_id: string | null
  next_tick_at: Date
  live_since: Date | null
  code_hash: string | null
  code_since: Date | null
  core_hash: string
}

export class LeaseLost extends Error {
  constructor() {
    super("the lease on the world was lost; another tick has it")
  }
}

export async function loadWorld(sql: Sql): Promise<WorldRow | null> {
  const [w] = await sql<WorldRow[]>`select sim_at, state, lease_until, lease_id, next_tick_at, live_since, code_hash, code_since, core_hash from public.world where id = 1`
  return w ?? null
}

/** Take the world if no other tick holds it. Returns null when it is busy. */
export async function takeLease(sql: Sql, leaseId: string, seconds: number): Promise<WorldRow | null> {
  const [w] = await sql<WorldRow[]>`
    update public.world set lease_until = now() + make_interval(secs => ${seconds}), lease_id = ${leaseId}
    where id = 1 and (lease_until is null or lease_until < now())
    returning sim_at, state, lease_until, lease_id, next_tick_at, live_since, code_hash, code_since, core_hash`
  return w ?? null
}

export async function releaseLease(sql: Sql, leaseId: string, nextTick: Date) {
  await sql`update public.world set lease_until = null, lease_id = null, next_tick_at = ${nextTick} where id = 1 and lease_id = ${leaseId}`
}

/** Longer than the tick route's maxDuration (120 s), so a live tick never loses the world mid-step. */
export const LEASE_SECONDS = 150

/** Inside a step's transaction: lock the row, make sure the lease is still ours, and renew it. */
export async function holdLease(tx: Sql, leaseId: string, seconds = LEASE_SECONDS) {
  const [w] = await tx`update public.world set lease_until = greatest(lease_until, now() + make_interval(secs => ${seconds}))
    where id = 1 and lease_id = ${leaseId} returning lease_id`
  if (!w) throw new LeaseLost()
}

export async function saveWorld(tx: Sql, simAt: Date, state: WorldState) {
  await tx`update public.world set sim_at = ${simAt}, state = ${tx.json(state as never)}, updated_at = now() where id = 1`
}

export async function noteCode(sql: Sql, hash: string, at: Date) {
  await sql`update public.world set code_hash = ${hash}, code_since = ${at} where id = 1 and code_hash is distinct from ${hash}`
}

/** The first live tick marks where the rehearsal ends and the life he lives on the real clock begins. */
export async function markLive(sql: Sql, at: Date) {
  await sql`update public.world set live_since = ${at} where id = 1 and live_since is null`
}

// ---- canvases ------------------------------------------------------------------------------

export interface CanvasRow {
  id: number
  title: string
  motif: string
  series_key: string
  series: string
  light: Light
  kind: string
  status: CanvasNote["status"]
  begun_at: Date
  begun_day: string
  ended_at: Date | null
  intent: Record<string, unknown>
  engine_intent: Record<string, unknown>
  plan: Record<string, unknown>
  sittings: number
  minutes: number
  strokes: number
  coverage: number
  error: number | null
  thought: string | null
  faulted: boolean
  last_worked: string | null
}

/** Canvases he knows about: everything on the easel or set aside, and what he ended this fortnight. */
export async function knownCanvases(sql: Sql, at: Date): Promise<CanvasRow[]> {
  return sql<CanvasRow[]>`
    select c.id::int as id, c.title, c.motif, c.series_key, c.series, c.light, c.kind, c.status, c.begun_at, c.begun_day::text as begun_day, c.ended_at,
      c.intent, c.engine_intent, c.plan, c.sittings, c.minutes, c.strokes, c.coverage, c.error, c.thought, c.faulted,
      (select max(s.day)::text from public.sittings s where s.canvas_id = c.id) as last_worked
    from public.canvases c
    where not c.faulted and (c.status in ('in_progress', 'abandoned') or (c.status = 'finished' and c.ended_at > ${at}::timestamptz - interval '14 days'))
    order by c.begun_at`
}

export async function canvasById(sql: Sql, id: number): Promise<CanvasRow | null> {
  const [c] = await sql<CanvasRow[]>`
    select c.id::int as id, c.title, c.motif, c.series_key, c.series, c.light, c.kind, c.status, c.begun_at, c.begun_day::text as begun_day, c.ended_at,
      c.intent, c.engine_intent, c.plan, c.sittings, c.minutes, c.strokes, c.coverage, c.error, c.thought, c.faulted, null::text as last_worked
    from public.canvases c where c.id = ${id}`
  return c ?? null
}

export async function strokeChunks(sql: Sql, canvasId: number): Promise<{ seq: number; bytes: Buffer }[]> {
  return sql<{ seq: number; bytes: Buffer }[]>`select seq, bytes from public.canvas_strokes where canvas_id = ${canvasId} order by seq`
}

// ---- memory --------------------------------------------------------------------------------

export interface NewMemory {
  at: Date
  day: string
  kind: string
  text: string
  importance: number
  valence?: number
  mind: Provenance
  canvasId?: number
}

export async function remember(tx: Sql, m: NewMemory) {
  const imp = Math.max(1, Math.min(10, Math.round(m.importance)))
  await tx`insert into public.memories (at, day, kind, text, importance, valence, mind, canvas_id)
    values (${m.at}, ${m.day}, ${m.kind}, ${m.text}, ${imp}, ${m.valence ?? 0}, ${m.mind}, ${m.canvasId ?? null})`
}

/**
 * Generative Agents' retrieval (Park et al. 2023): recency + importance + relevance, each on 0..1.
 * Recency decays 0.995 per hour; relevance is Postgres full-text rank against the situation,
 * normalised by the best match among the candidates.
 */
export async function retrieve(sql: Sql, at: Date, situation: string, k = 8): Promise<MemoryNote[]> {
  const terms = [...new Set(situation.toLowerCase().match(/[a-z]{4,}/g) ?? [])].slice(0, 24)
  const query = terms.join(" or ")
  const rows = await sql<(MemoryNote & { score: number })[]>`
    with q as (select websearch_to_tsquery('english', ${query}) as q),
    c as (
      select m.id::int as id, m.at, m.kind, m.text, m.importance, m.valence,
        power(0.995, greatest(0, extract(epoch from (${at}::timestamptz - m.at)) / 3600)) as rec,
        ts_rank(m.tsv, q.q) as rel
      from public.memories m, q
      where m.at <= ${at} and not m.consolidated
      order by m.at desc
      limit 400
    )
    select id, at, kind, text, importance, valence,
      rec + importance / 10.0 + coalesce(rel / nullif(max(rel) over (), 0), 0) as score
    from c order by score desc limit ${k}`
  return rows.map((r) => ({ id: r.id, at: new Date(r.at).toISOString(), kind: r.kind, text: r.text, importance: r.importance, valence: r.valence }))
}

export async function memoriesOfDay(sql: Sql, day: string): Promise<MemoryNote[]> {
  const rows = await sql<MemoryNote[]>`select id::int as id, at, kind, text, importance, valence from public.memories where day = ${day} order by at`
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }))
}

/**
 * Nightly consolidation: memories older than three days that mattered little are folded into one
 * summary memory per day, so retrieval stays sharp and the table stays small.
 */
export async function consolidate(tx: Sql, before: string, at: Date): Promise<number> {
  const days = await tx<{ day: string; n: number }[]>`
    select day::text as day, count(*)::int as n from public.memories
    where day < ${before} and not consolidated and importance < 4 and kind <> 'summary'
    group by day order by day`
  let folded = 0
  for (const d of days) {
    const rows = await tx<{ text: string; importance: number }[]>`
      select text, importance from public.memories where day = ${d.day} and not consolidated and importance < 4 and kind <> 'summary' order by importance desc, at limit 6`
    const text = `Of ${d.day}, small things: ${rows.map((r) => r.text.replace(/\.$/, "")).join("; ")}.`
    await tx`insert into public.memories (at, day, kind, text, importance, valence, mind)
      values (${at}, ${d.day}, 'summary', ${text.slice(0, 1200)}, 3, 0, 'world')`
    const r = await tx`update public.memories set consolidated = true where day = ${d.day} and not consolidated and importance < 4 and kind <> 'summary'`
    folded += r.count
  }
  return folded
}

// ---- beliefs -------------------------------------------------------------------------------

export async function activeBeliefs(sql: Sql): Promise<BeliefNote[]> {
  return sql<BeliefNote[]>`select id::int as id, key, text, strength, kind from public.beliefs where retired_on is null order by abs(strength) desc limit 30`
}

/** Fold tonight's beliefs in: new ones form, held ones move toward the evidence, unsupported ones fade and retire. */
export async function updateBeliefs(tx: Sql, day: string, found: Reflection["beliefs"], mind: Provenance): Promise<{ formed: string[]; retired: string[] }> {
  const formed: string[] = []
  const retired: string[] = []
  const held = await tx<{ key: string; strength: number; text: string }[]>`select key, strength, text from public.beliefs where retired_on is null`
  const seen = new Set<string>()
  for (const b of found) {
    seen.add(b.key)
    const old = held.find((h) => h.key === b.key)
    if (!old) {
      formed.push(b.text)
      await tx`insert into public.beliefs (key, kind, text, strength, evidence, formed_on, updated_on, mind)
        values (${b.key}, ${b.kind}, ${b.text}, ${b.strength}, ${tx.json(b.evidence as never)}, ${day}, ${day}, ${mind})
        on conflict (key) do update set kind = excluded.kind, text = excluded.text, strength = excluded.strength, evidence = excluded.evidence,
          updated_on = excluded.updated_on, retired_on = null, mind = excluded.mind`
    } else {
      const s = old.strength * 0.5 + b.strength * 0.5
      await tx`update public.beliefs set strength = ${s}, text = ${b.text}, evidence = ${tx.json(b.evidence as never)}, updated_on = ${day}, mind = ${mind} where key = ${b.key}`
    }
  }
  for (const h of held) {
    if (seen.has(h.key)) continue
    const s = h.strength * 0.8
    if (Math.abs(s) < 0.12) {
      retired.push(h.text)
      await tx`update public.beliefs set strength = ${s}, retired_on = ${day}, updated_on = ${day} where key = ${h.key}`
    } else await tx`update public.beliefs set strength = ${s}, updated_on = ${day} where key = ${h.key}`
  }
  return { formed, retired }
}

export async function beliefCount(sql: Sql): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from public.beliefs where retired_on is null`
  return r.n
}

// ---- days ----------------------------------------------------------------------------------

export async function upsertDay(tx: Sql, day: string, worldDate: string, kind: "live" | "rehearsal", fields: Record<string, unknown>) {
  await tx`insert into public.days (day, world_date, kind) values (${day}, ${worldDate}, ${kind}) on conflict (day) do nothing`
  const keys = Object.keys(fields)
  if (!keys.length) return
  const vals: Record<string, unknown> = {}
  for (const k of keys) {
    const v = fields[k]
    vals[k] = v !== null && typeof v === "object" && !(v instanceof Date) ? tx.json(v as never) : v
  }
  await tx`update public.days set ${tx(vals as never, keys as never)} where day = ${day}`
}

export async function journalsBefore(sql: Sql, day: string, n = 7): Promise<string[]> {
  const rows = await sql<{ t: string }[]>`select concat_ws(' ', journal, reflection) as t from public.days where day < ${day} and day >= ${day}::date - ${n}::int order by day desc`
  return rows.map((r) => r.t).filter(Boolean)
}

// ---- weather -------------------------------------------------------------------------------

export async function weatherHours(sql: Sql, from: Date, to: Date): Promise<WeatherHour[]> {
  const rows = await sql<{ data: WeatherHour }[]>`select data from public.weather where hour >= ${from} and hour <= ${to} order by hour`
  return rows.map((r) => r.data)
}

export async function cacheWeather(sql: Sql, hours: WeatherHour[]) {
  if (!hours.length) return
  const rows = hours.map((h) => ({ hour: new Date(h.time), data: h, source: h.source }))
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200)
    await sql`insert into public.weather ${sql(part.map((r) => ({ hour: r.hour, data: sql.json(r.data as never), source: r.source })) as never)}
      on conflict (hour) do update set data = excluded.data, source = excluded.source, fetched_at = now()`
  }
}

export async function lastWeatherFetch(sql: Sql): Promise<Date | null> {
  const [r] = await sql<{ t: Date | null }[]>`select max(fetched_at) as t from public.weather where source = 'open-meteo'`
  return r?.t ?? null
}

// ---- ticks ---------------------------------------------------------------------------------

export async function startTick(sql: Sql, codeHash: string): Promise<number> {
  const [r] = await sql<{ id: number }[]>`insert into public.ticks (code_hash) values (${codeHash}) returning id::int as id`
  return r.id
}

export async function endTick(sql: Sql, id: number, f: { simFrom?: Date; simTo?: Date; steps: number; ok: boolean; busy?: boolean; error?: string; mind?: string; credits?: number; wallMs: number; cpuMs?: number; paintMs?: number; weatherSource?: string; status?: string }) {
  await sql`update public.ticks set finished_at = now(), sim_from = ${f.simFrom ?? null}, sim_to = ${f.simTo ?? null}, steps = ${f.steps}, ok = ${f.ok}, busy = ${f.busy ?? false},
    error = ${f.error ?? null}, mind = ${f.mind ?? null}, credits = ${f.credits ?? 0}, wall_ms = ${f.wallMs}, cpu_ms = ${f.cpuMs ?? null}, paint_ms = ${f.paintMs ?? null},
    weather_source = ${f.weatherSource ?? null}, status = ${f.status ?? null} where id = ${id}`
}
