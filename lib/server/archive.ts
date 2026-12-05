// What the site reads: the archive of finished and abandoned paintings, one painting with its
// sittings and reasons, his days, and the world as it stands for the one-line "now". Reads only;
// nothing a visitor does reaches the world or a model.
import type { PendingQuery, Row } from "postgres"
import type { Sql } from "../sim/db"
import { worldDate } from "../world/clock"

export type Mind = string // "world" | "simple" | `copilot:<model>`

/** Was it lived live, or painted in the labelled rehearsal before he went live? */
export type Lived = "rehearsal" | "part" | "live"

export interface PaintingCard {
  id: number
  title: string
  motif: string
  series: string
  seriesKey: string
  status: "finished" | "abandoned"
  begunAt: string
  endedAt: string
  begunDay: string
  endedDay: string
  sittings: number
  minutes: number
  strokes: number
  signed: boolean | null
  width: number
  height: number
  /** his place in the series: the n-th canvas of N he has begun of this motif in this light */
  n: number
  of: number
  lived: Lived
  /** the decision that began it, without the intent that follows it in the stored thought */
  reason: string | null
  /** what he set out to do, in his words */
  intentText: string | null
  thoughtMind: Mind | null
  weather: string[]
}

export interface SittingRow {
  n: number
  day: string
  startedAt: string
  minutes: number
  strokes: number
  weather: string | null
  light: { band: string; family: string }
  verdict: string | null
  words: string | null
  mind: Mind | null
  live: boolean
}

export interface Painting extends PaintingCard {
  intent: { text: string; after?: string; palette?: string[]; minutes?: number; mind?: Mind; warmth?: number; looseness?: number }
  light: { band: string; family: string }
  logSha: string | null
  finalSha: string | null
  halfSha: string | null
  sittingRows: SittingRow[]
  firstPlan: { day: string; text: string; mind: Mind } | null
  lastJournal: { day: string; text: string; mind: Mind } | null
  siblings: { id: number; title: string; n: number; of: number; status: string; endedDay: string | null }[]
  liveSince: string | null
}

export interface DayEntry {
  day: string
  worldDate: string
  kind: "live" | "rehearsal"
  dawn: string | null
  plan: { text: string; mind: Mind; paint: boolean } | null
  reflection: { text: string; mind: Mind } | null
  journal: { text: string; mind: Mind } | null
  summary: { minutes: number; sittings: number; finished: number; abandoned: number; destroyed: number; formed: string[]; retired: string[] } | null
  ended: { id: number; title: string; status: string; n: number; of: number }[]
  /** the minute of this day he went live, if he went live on it */
  wentLive: string | null
}

export interface Shelf {
  inProgress: number
  destroyed: number
  finished: number
  abandoned: number
}

const iso = (d: Date | string | null): string | null => (d == null ? null : new Date(d).toISOString())
const ymd = (d: Date | string | null): string | null => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10))

function lived(before: number, total: number): Lived {
  if (total > 0 && before === total) return "rehearsal"
  if (before > 0) return "part"
  return "live"
}

interface CardRow {
  id: number
  title: string
  motif: string
  series: string
  series_key: string
  status: "finished" | "abandoned"
  begun_at: Date
  ended_at: Date
  begun_day: string
  ended_day: string
  sittings: number
  minutes: number
  strokes: number
  signed: boolean | null
  width: number
  height: number
  n: number
  of: number
  before: number
  total: number
  thought: string | null
  thought_mind: string | null
  intent_text: string | null
  weather: string[]
}

// The stored thought is the decision's reason followed by the intent ("A new canvas: … The edge
// of the pond …"); the pages show them as two things, so split it where the intent begins.
function split(thought: string | null, intent: string | null): { reason: string | null; intentText: string | null } {
  if (!thought) return { reason: null, intentText: intent }
  if (intent && thought.endsWith(intent)) return { reason: thought.slice(0, thought.length - intent.length).trim() || null, intentText: intent }
  return { reason: thought, intentText: intent }
}

function card(r: CardRow): PaintingCard {
  return {
    id: r.id,
    title: r.title,
    motif: r.motif,
    series: r.series,
    seriesKey: r.series_key,
    status: r.status,
    begunAt: iso(r.begun_at)!,
    endedAt: iso(r.ended_at)!,
    begunDay: ymd(r.begun_day)!,
    endedDay: ymd(r.ended_day)!,
    sittings: r.sittings,
    minutes: r.minutes,
    strokes: r.strokes,
    signed: r.signed,
    width: r.width,
    height: r.height,
    n: r.n,
    of: r.of,
    lived: lived(r.before, r.total),
    ...split(r.thought, r.intent_text),
    thoughtMind: r.thought_mind,
    weather: Array.isArray(r.weather) ? r.weather : [],
  }
}

// A series counts every canvas he has begun of that motif in that light, in the order begun,
// including the ones still on the easel: "Lilies, November mist, 6 of 9" (the brief's example).
const CARD_SQL = (sql: Sql, where: PendingQuery<Row[]>) => sql<CardRow[]>`
  with pos as (
    select id, row_number() over (partition by series_key order by begun_at, id)::int as n, count(*) over (partition by series_key)::int as of
    from public.canvases
  ), w as (select live_since from public.world where id = 1)
  select c.id::int, c.title, c.motif, c.series, c.series_key, c.status, c.begun_at, c.ended_at, c.begun_day::text, c.ended_day::text,
    c.sittings, c.minutes, c.strokes, c.signed, c.width, c.height, pos.n, pos.of, c.thought, c.thought_mind, c.intent->>'text' as intent_text, c.weather,
    (select count(*)::int from public.sittings s where s.canvas_id = c.id and ((select live_since from w) is null or s.started_at < (select live_since from w))) as before,
    (select count(*)::int from public.sittings s where s.canvas_id = c.id) as total
  from public.canvases c join pos on pos.id = c.id
  where c.status in ('finished', 'abandoned') and c.image is not null ${where}
  order by c.ended_at desc, c.id desc`

/** Every painting that has come off the easel, newest first. */
export async function paintings(sql: Sql): Promise<PaintingCard[]> {
  return (await CARD_SQL(sql, sql``)).map(card)
}

/** One painting's card, without the page's extra reads (for its og:image). */
export async function paintingCard(sql: Sql, id: number): Promise<PaintingCard | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const [r] = await CARD_SQL(sql, sql`and c.id = ${id}`)
  return r ? card(r) : null
}

export async function shelf(sql: Sql): Promise<Shelf> {
  const [r] = await sql<{ in_progress: number; destroyed: number; finished: number; abandoned: number }[]>`
    select count(*) filter (where status = 'in_progress')::int as in_progress, count(*) filter (where status = 'destroyed')::int as destroyed,
      count(*) filter (where status = 'finished')::int as finished, count(*) filter (where status = 'abandoned')::int as abandoned
    from public.canvases`
  return { inProgress: r.in_progress, destroyed: r.destroyed, finished: r.finished, abandoned: r.abandoned }
}

export async function painting(sql: Sql, id: number): Promise<Painting | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const [r] = await CARD_SQL(sql, sql`and c.id = ${id}`)
  if (!r) return null
  const [x] = await sql<{ intent: Painting["intent"]; light: Painting["light"]; log_sha: string | null; final_sha: string | null; half_sha: string | null; live_since: Date | null }[]>`
    select c.intent, c.light, c.log_sha, c.final_sha, c.half_sha, (select live_since from public.world where id = 1) as live_since from public.canvases c where c.id = ${id}`
  const liveSince = x.live_since ? new Date(x.live_since) : null
  const sits = await sql<{ day: string; started_at: Date; minutes: number; strokes: number; weather: string | null; light: SittingRow["light"]; verdict: string | null; words: string | null; mind: string | null }[]>`
    select day::text, started_at, minutes, strokes, weather, light, verdict, words, mind from public.sittings where canvas_id = ${id} order by started_at, id`
  const [plan] = await sql<{ day: string; plan: { text: string; mind: string } | null }[]>`select day::text, plan from public.days where day = ${r.begun_day}`
  const [jour] = await sql<{ day: string; journal: string | null; journal_mind: string | null }[]>`select day::text, journal, journal_mind from public.days where day = ${r.ended_day}`
  const sibs = await sql<{ id: number; title: string; n: number; status: string; ended_day: string | null }[]>`
    select id::int, title, row_number() over (order by begun_at, id)::int as n, status, ended_day::text from public.canvases where series_key = ${r.series_key} order by begun_at, id`
  return {
    ...card(r),
    intent: x.intent,
    light: x.light,
    logSha: x.log_sha,
    finalSha: x.final_sha,
    halfSha: x.half_sha,
    sittingRows: sits.map((s, i) => ({
      n: i + 1,
      day: s.day,
      startedAt: iso(s.started_at)!,
      minutes: s.minutes,
      strokes: s.strokes,
      weather: s.weather,
      light: s.light,
      verdict: s.verdict,
      words: s.words,
      mind: s.mind,
      live: !!liveSince && new Date(s.started_at) >= liveSince,
    })),
    firstPlan: plan?.plan?.text ? { day: plan.day, text: plan.plan.text, mind: plan.plan.mind } : null,
    lastJournal: jour?.journal ? { day: jour.day, text: jour.journal, mind: jour.journal_mind ?? "simple" } : null,
    siblings: sibs.map((s) => ({ id: s.id, title: s.title, n: s.n, of: sibs.length, status: s.status, endedDay: s.ended_day })),
    liveSince: iso(x.live_since),
  }
}

/** When he went live, and the first day of the rehearsal before it (both null before there is a world). */
export async function liveState(sql: Sql): Promise<{ liveSince: string | null; firstDay: string | null }> {
  const [r] = await sql<{ live_since: Date | null; first_day: string | null }[]>`
    select (select live_since from public.world where id = 1) as live_since, (select min(day)::text from public.days) as first_day`
  return { liveSince: iso(r?.live_since ?? null), firstDay: r?.first_day ?? null }
}

/** His days, newest first. */
export async function days(sql: Sql, limit = 400): Promise<DayEntry[]> {
  const rows = await sql<{
    day: string
    world_date: string
    kind: "live" | "rehearsal"
    weather: { dawn?: string } | null
    plan: { text?: string; mind?: string; paint?: boolean } | null
    plan_mind: string | null
    reflection: string | null
    reflection_mind: string | null
    journal: string | null
    journal_mind: string | null
    summary: DayEntry["summary"]
    live_since: Date | null
  }[]>`
    select day::text, world_date, kind, weather, plan, plan_mind, reflection, reflection_mind, journal, journal_mind, summary,
      (select live_since from public.world where id = 1) as live_since
    from public.days order by day desc limit ${limit}`
  // numbered like the cards, so two canvases of one series ended on different days read apart
  const ended = await sql<{ id: number; title: string; status: string; ended_day: string; n: number; of: number }[]>`
    with pos as (
      select id, row_number() over (partition by series_key order by begun_at, id)::int as n, count(*) over (partition by series_key)::int as of
      from public.canvases
    )
    select c.id::int, c.title, c.status, c.ended_day::text, pos.n, pos.of
    from public.canvases c join pos on pos.id = c.id where c.ended_day is not null order by c.ended_at`
  const byDay = new Map<string, DayEntry["ended"]>()
  for (const e of ended) byDay.set(e.ended_day, [...(byDay.get(e.ended_day) ?? []), { id: e.id, title: e.title, status: e.status, n: e.n, of: e.of }])
  return rows.map((d) => {
    const ls = d.live_since ? new Date(d.live_since) : null
    const lsDay = ls ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(ls) : null
    return {
      day: d.day,
      worldDate: d.world_date || worldDate(d.day),
      kind: d.kind,
      dawn: d.weather?.dawn ?? null,
      plan: d.plan?.text ? { text: d.plan.text, mind: d.plan.mind ?? d.plan_mind ?? "simple", paint: !!d.plan.paint } : null,
      reflection: d.reflection ? { text: d.reflection, mind: d.reflection_mind ?? "simple" } : null,
      journal: d.journal ? { text: d.journal, mind: d.journal_mind ?? "simple" } : null,
      summary: d.summary,
      ended: byDay.get(d.day) ?? [],
      wentLive: ls && lsDay === d.day ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ls) : null,
    }
  })
}

/**
 * The stored bytes of a finished or abandoned canvas. Destroyed ones keep only their record. A
 * finished painting never changes again; an abandoned one can still be scraped down, so the
 * routes cache it for less time.
 */
export async function canvasBytes(sql: Sql, id: number, kind: "image" | "thumb" | "log"): Promise<{ bytes: Buffer; status: "finished" | "abandoned" } | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const col = sql(kind)
  const [r] = await sql<{ b: Buffer | null; status: "finished" | "abandoned" }[]>`
    select ${col} as b, status from public.canvases where id = ${id} and status in ('finished', 'abandoned')`
  return r?.b ? { bytes: r.b, status: r.status } : null
}

/** What is left of a canvas he scraped down: its title and when, and whether that was lived live. */
export async function destroyedRecord(sql: Sql, id: number): Promise<{ title: string; begunDay: string; endedDay: string | null; sittings: number; lived: Lived } | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const [r] = await sql<{ title: string; begun_day: string; ended_day: string | null; sittings: number; begun_before: boolean; ended_before: boolean }[]>`
    with w as (select live_since from public.world where id = 1)
    select title, begun_day::text, ended_day::text, sittings,
      ((select live_since from w) is null or begun_at < (select live_since from w)) as begun_before,
      ((select live_since from w) is null or coalesce(ended_at, begun_at) < (select live_since from w)) as ended_before
    from public.canvases where id = ${id} and status = 'destroyed'`
  if (!r) return null
  const lived: Lived = r.ended_before ? "rehearsal" : r.begun_before ? "part" : "live"
  return { title: r.title, begunDay: r.begun_day, endedDay: r.ended_day, sittings: r.sittings, lived }
}
