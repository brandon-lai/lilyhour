// One painter's world, a step at a time. A step runs the current activity forward to its end (or
// to now), then runs the Generative Agents loop: perceive, retrieve, decide, act, remember. Each
// step's writes go in one transaction that first checks the tick still holds the world; mind calls
// and painting happen outside it, so no transaction waits on a model.
import { addDays, atLocal, local, monthName, worldDate, worldYear } from "../world/clock"
import { motif as motifOf, MOTIFS, PLACES, walkMinutes, type PlaceId } from "../world/garden"
import { envAt, type Env } from "../world/light"
import { cameraFor, renderView } from "../world/render"
import { seasonWords } from "../world/season"
import { skyOf, weatherLine, type WeatherHour } from "../world/weather"
import { PALETTE_1903, PASS_COUNT } from "../engine/painter"
import { exert, feelings, jolt, mood, type Needs } from "../mind/needs"
import { bandAt, familyOf, FAMILY_WORDS, journalTime, PAINT_LIGHT, paintableAt, sameEffect, seriesKey, sunMinutes, viewNote, wetSky } from "../mind/perceive"
import { canPaintNow, JUDGE, MOTIF_WORDS, seeded, SimpleMind } from "../mind/simple"
import { checkJournal } from "../mind/journal-check"
import { CORE_HASH } from "../mind/identity"
import { OFFERED, type CanvasNote, type DaySummary, type Decision, type Judgement, type Light, type Look, type Mind, type PaintIntent, type Perception, type Provenance, type StepBackNote, type ViewNote } from "../mind/types"
import { DAILY_CREDIT_CAP } from "../mind"
import type { Sql } from "./db"
import { bedMinute, eventsAt, nextBell, nextMeal, wakeAt, wakeMinute, type Act, type Meal, type PendingDecision, type WorldState } from "./state"
import { activeBeliefs, beliefCount, canvasById, consolidate, holdLease, journalsBefore, knownCanvases, memoriesOfDay, remember, retrieve, saveWorld, updateBeliefs, upsertDay, type CanvasRow } from "./store"
import { archive, engineIntent, lookImage, openJob, referenceView, renderForArchive, saveChunk, stepBackLook, storedLog, targetFor, type LiveJob } from "./paint"

export interface Minds {
  /** plans, painting intents, step-back judgements, reflections */
  strong: Mind
  /** routine moves: what to do next, the journal */
  routine: Mind
}

export interface Ctx {
  sql: Sql
  leaseId: string
  /** the real clock in production; the local runner's sim clock in rehearsal */
  now: Date
  kind: "live" | "rehearsal"
  minds: Minds
  simple: SimpleMind
  hours: WeatherHour[]
  simAt: Date
  state: WorldState
  /** milliseconds of painting this tick may spend, and has spent */
  paintBudgetMs: number
  paintMs: number
  canvases?: CanvasRow[]
  live?: LiveJob
  log: (line: string) => void
  credits: number
}

type Write = (tx: Sql) => Promise<void>
export type StepResult = "advanced" | "caught-up" | "budget"

const MIN = 60000
const iso = (d: Date) => d.toISOString()
const minutesBetween = (a: Date, b: Date) => Math.max(0, (b.getTime() - a.getTime()) / MIN)
const addMin = (d: Date, m: number) => new Date(d.getTime() + m * MIN)
const minDate = (...ds: (Date | undefined)[]) => new Date(Math.min(...ds.filter((d): d is Date => !!d).map((d) => d.getTime())))
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

async function commit(ctx: Ctx, writes: Write[], simAt: Date) {
  await ctx.sql.begin(async (tx) => {
    await holdLease(tx as unknown as Sql, ctx.leaseId)
    for (const w of writes) await w(tx as unknown as Sql)
    await saveWorld(tx as unknown as Sql, simAt, ctx.state)
  })
  ctx.simAt = simAt
}

function env(ctx: Ctx, at: Date): Env {
  return envAt(at, ctx.hours)
}

function lightAt(e: Env): Light {
  const l = local(e.at)
  const { rise, set } = sunMinutes(l.day)
  return { family: familyOf(skyOf(e.weather), e), band: bandAt(l.minute, rise, set) }
}

/** How striking the light is to a painter: mist, a low sun in a clear sky, frost, the lilies open. */
function striking(e: Env): number {
  const sky = skyOf(e.weather)
  const lowSun = e.sun.elevation > 0 && e.sun.elevation < 14 && (sky === "clear" || sky === "bright" || sky === "broken cloud") ? 0.7 : 0
  return clamp(Math.max(e.mist * 0.9, lowSun, e.frost * 0.5, e.snow * 0.6) + e.lilyOpen * 0.2)
}

function glare(e: Env): number {
  const sky = skyOf(e.weather)
  if (e.sun.elevation <= 2) return 0
  return sky === "clear" ? 0.8 : sky === "bright" ? 0.55 : sky === "broken cloud" ? 0.3 : 0
}

/** Poor light to work by: a low sun under a heavy sky outside; indoors after dark, the lamp. */
function dim(e: Env, outdoors: boolean): number {
  if (e.sun.elevation <= 0) return outdoors ? 1 : 0.6
  const low = clamp((10 - e.sun.elevation) / 10)
  const heavy = clamp((e.weather.cloud - 60) / 40)
  return clamp(0.6 * low + 0.4 * heavy * (1 - 0.5 * clamp(e.sun.elevation / 25)))
}

function exertion(ctx: Ctx, act: Act, at: Date) {
  const e = env(ctx, at)
  const outdoors = act.place === "water-garden"
  const harsh = clamp((4 - e.weather.temp) / 8) + (e.rain > 0 ? 0.4 : 0)
  return { verb: act.verb, glare: outdoors ? glare(e) : 0, striking: outdoors ? striking(e) : 0, outdoors, harsh, dim: dim(e, outdoors) }
}

function putAwayToday(s: WorldState, day: string): number[] {
  return s.putAway?.day === day ? s.putAway.ids : []
}

function canvasNote(c: CanvasRow, now: Light, putAway: number[] = []): CanvasNote {
  return {
    id: c.id,
    title: c.title,
    motif: c.motif,
    series: c.series,
    light: c.light,
    status: c.status,
    sittings: c.sittings,
    minutes: c.minutes,
    coverage: c.coverage,
    error: c.error ?? 1,
    matches: sameEffect(c.light, now),
    lastWorked: c.last_worked ?? undefined,
    putAway: putAway.includes(c.id) || undefined,
    after: String((c.intent as { after?: string }).after ?? ""),
  }
}

async function canvases(ctx: Ctx): Promise<CanvasRow[]> {
  if (!ctx.canvases) ctx.canvases = await knownCanvases(ctx.sql, ctx.simAt)
  return ctx.canvases
}

function paintedDaysRunning(s: WorldState, today: string): number {
  let n = 0
  let d = addDays(today, -1)
  while (s.paintedDays.includes(d)) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** Perceive: the world around him at `at`, in words and a few numbers, with what he remembers of it. */
export async function perceive(ctx: Ctx, at: Date, view?: ViewNote): Promise<Perception> {
  const s = ctx.state
  const e = env(ctx, at)
  const l = local(at)
  const { rise, set } = sunMinutes(l.day)
  const sky = skyOf(e.weather)
  const light = lightAt(e)
  const cs = await canvases(ctx)
  const notes = cs.map((c) => canvasNote(c, light, putAwayToday(s, l.day)))
  const plan = s.plan && s.day === l.day ? s.plan : undefined
  const place = PLACES[s.place].name
  const situation = [place, sky, FAMILY_WORDS[light.family], ...(plan?.items.map((i) => (i.motif ? MOTIF_WORDS[i.motif] : i.verb)) ?? []), ...notes.filter((n) => n.matches && n.status === "in_progress").map((n) => n.title), ...seasonWords(e.season, l.minute)].join(" ")
  const [memories, beliefs] = await Promise.all([retrieve(ctx.sql, at, situation), activeBeliefs(ctx.sql)])
  return {
    at: iso(at),
    day: l.day,
    minute: l.minute,
    worldDate: worldDate(l.day),
    clock: `${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")}`,
    place: s.place,
    weather: e.weather,
    sky,
    weatherLine: weatherLine(e.weather),
    band: light.band,
    family: light.family,
    daylight: e.sun.elevation > -3,
    sunrise: rise,
    sunset: set,
    seasonWords: seasonWords(e.season, l.minute),
    events: eventsAt(s, at),
    nextBell: ((m) => m && { meal: m.meal, in: Math.round(minutesBetween(at, m.at)) })(nextMeal(s, at)),
    needs: s.needs,
    feelings: feelings(s.needs),
    mood: mood(s.needs),
    canvases: notes,
    plan,
    memories,
    beliefs,
    view,
    paintedToday: Math.round(s.paintedToday),
    wroteToday: s.wrote === l.day,
    paintedDaysRunning: paintedDaysRunning(s, l.day),
    recent: s.recent.slice(-6),
    creditsLeft: Math.max(0, DAILY_CREDIT_CAP - (s.credits.day === l.day ? s.credits.spent : 0)),
  }
}

/** Ask a mind; if it fails, the simple mind answers instead and the failure is noted. */
async function ask<T extends { mind: Provenance }>(ctx: Ctx, mind: Mind, call: (m: Mind) => Promise<T>): Promise<T> {
  if (mind === ctx.simple) return call(mind)
  const before = mind.spent()
  try {
    return await call(mind)
  } catch (err) {
    ctx.log(`mind ${mind.name} failed, the simple mind answers: ${(err as Error).message}`)
    return call(ctx.simple)
  } finally {
    const spent = mind.spent() - before
    ctx.credits += spent
    const s = ctx.state
    const day = local(ctx.simAt).day
    if (s.credits.day !== day) s.credits = { day, spent: 0, calls: 0 }
    s.credits.spent += spent
    s.credits.calls++
  }
}

// ---- the step ---------------------------------------------------------------------------------

export async function step(ctx: Ctx): Promise<StepResult> {
  const s = ctx.state
  if (ctx.simAt.getTime() >= ctx.now.getTime() - 1000) return "caught-up"
  if (s.act.verb === "sleep") return sleepStep(ctx)
  if (s.act.verb === "paint" && s.sitting) return paintStep(ctx)
  return activityStep(ctx)
}

async function sleepStep(ctx: Ctx): Promise<StepResult> {
  const s = ctx.state
  const at = ctx.simAt
  if (s.lastNight !== s.day) {
    // the night routine is its own step, so it reads the evening's journal and sittings committed
    const writes: Write[] = []
    await night(ctx, at, writes)
    await commit(ctx, writes, at)
    return "advanced"
  }
  const wake = new Date(s.act.until)
  const end = minDate(wake, ctx.now)
  s.needs = exert(s.needs, { verb: "sleep" }, minutesBetween(at, end))
  if (end < wake) {
    await commit(ctx, [], end)
    return "advanced"
  }
  // morning: he wakes and plans the day
  const l = local(wake)
  s.awake = true
  s.day = l.day
  s.paintedToday = 0
  s.place = "bedroom"
  s.plan = undefined
  const writes: Write[] = []
  const p = await perceive(ctx, wake)
  const plan = await ask(ctx, ctx.minds.strong, (m) => m.plan(p))
  s.plan = plan
  const wd = worldDate(l.day)
  writes.push((tx) => upsertDay(tx, l.day, wd, ctx.kind, { woke_at: wake, plan, plan_mind: plan.mind, weather: { dawn: weatherLine(p.weather) } }))
  writes.push((tx) => remember(tx, { at: wake, day: l.day, kind: "plan", text: plan.text, importance: 5, mind: plan.mind }))
  ctx.log(`${l.day} woke ${p.clock}; plan (${plan.mind}): ${plan.text}`)
  await next(ctx, wake, writes, { ...p, plan })
  await commit(ctx, writes, wake)
  return "advanced"
}

async function activityStep(ctx: Ctx): Promise<StepResult> {
  const s = ctx.state
  const at = ctx.simAt
  const until = new Date(s.act.until)
  const end = minDate(until, ctx.now)
  s.needs = exert(s.needs, exertion(ctx, s.act, at), minutesBetween(at, end))
  if (end < until) {
    await commit(ctx, [], end)
    return "advanced"
  }
  const writes: Write[] = []
  await complete(ctx, s.act, end, writes)
  await next(ctx, end, writes)
  await commit(ctx, writes, end)
  return "advanced"
}

/** The end of an activity: what came of it, and what he remembers. */
async function complete(ctx: Ctx, act: Act, at: Date, writes: Write[]) {
  const s = ctx.state
  const l = local(at)
  const e = env(ctx, at)
  const mem = (text: string, importance: number, kind = "action", valence = 0, mind: Provenance = act.mind, canvasId?: number) =>
    writes.push((tx) => remember(tx, { at, day: l.day, kind, text, importance, valence, mind, canvasId }))
  switch (act.verb) {
    case "walk":
      if (act.mind !== "world") mem(`A turn round the pond. ${cap(seasonWords(e.season, l.minute).slice(0, 2).join("; "))}.`, 2)
      break
    case "look": {
      if (act.target === "studio") {
        const cs = (await canvases(ctx)).filter((c) => c.status === "in_progress")
        const light = lightAt(e)
        const bad = cs.filter((c) => (c.error ?? 1) > 0.05 && c.sittings >= 3)
        const text = cs.length
          ? `Looked over the canvases in the studio: ${cs.length} on the go${bad.length ? `, ${bad.length} going badly` : ""}. ${cs.filter((c) => sameEffect(c.light, light)).length ? "One or two want this light." : ""}`.trim()
          : "Looked over the studio; nothing on the go."
        s.needs = jolt(s.needs, bad.length ? { frustration: 0.04 * bad.length, inspiration: 0.03 } : { inspiration: 0.05 })
        mem(text, 3, "observation")
      } else if (act.target && MOTIFS.some((m) => m.id === act.target)) {
        const v = renderView(cameraFor(motifOf(act.target)), e, 160, 120)
        const note = viewNote(act.target, v, e)
        const st = striking(e)
        s.needs = jolt(s.needs, { inspiration: 0.12 * (st - 0.3) })
        mem(`Looked at ${MOTIF_WORDS[act.target]}: ${note.words}.`, Math.round(3 + 4 * st), "observation", st - 0.3)
      }
      break
    }
    case "sketch": {
      if (act.target && MOTIFS.some((m) => m.id === act.target)) {
        const v = renderView(cameraFor(motifOf(act.target)), e, 160, 120)
        const note = viewNote(act.target, v, e)
        s.needs = jolt(s.needs, { inspiration: 0.06, satisfaction: 0.02 })
        mem(`A pencil note of ${MOTIF_WORDS[act.target]}: ${note.words}.`, 4, "action", 0.2)
      }
      break
    }
    case "garden":
      mem(`With the gardeners at the pond. ${cap(seasonWords(e.season, l.minute).slice(0, 2).join("; "))}.`, 2, "action", 0.1)
      break
    case "write": {
      const sum = await daySummary(ctx, l.day, at)
      const p = await perceive(ctx, at)
      const j = await ask(ctx, ctx.minds.routine, (m) => m.write(p, sum))
      s.wrote = l.day
      writes.push((tx) => upsertDay(tx, l.day, worldDate(l.day), ctx.kind, { journal: j.text, journal_mind: j.mind }))
      mem(j.text, 5, "journal", 0, j.mind)
      break
    }
    case "destroy": {
      const id = Number(act.target?.replace("canvas:", ""))
      const c = (await canvases(ctx)).find((x) => x.id === id)
      if (c && (c.status === "in_progress" || c.status === "abandoned")) {
        writes.push(async (tx) => {
          await tx`update public.canvases set status = 'destroyed', ended_at = coalesce(ended_at, ${at}), ended_day = coalesce(ended_day, ${l.day}), image = null, thumb = null, log = null where id = ${id}`
          await tx`delete from public.canvas_strokes where canvas_id = ${id}`
        })
        s.needs = jolt(s.needs, { frustration: -0.25, satisfaction: -0.05 })
        mem(`Destroyed ${c.title}. ${act.reason}`, 8, "action", -0.5, act.mind, id)
        // Until this step commits, the database still lists the canvas. Dropping the cache let the
        // next decision reload it and see the canvas still there (a scripted test destroyed it
        // twice), so the cache drops just this canvas, as the database will once the step commits.
        ctx.canvases = (await canvases(ctx)).filter((x) => x.id !== id)
        ctx.log(`destroyed canvas ${id} ${c.title}`)
      }
      break
    }
  }
}

/** What he does next: a pending plan first (after a walk), else a fresh decision. */
async function next(ctx: Ctx, at: Date, writes: Write[], p?: Perception) {
  const s = ctx.state
  const l = local(at)
  // the body's limit, a world rule: past half past eleven at night he is asleep, whatever he meant to do
  if (l.minute >= 23 * 60 + 30 || (l.day !== s.day && l.minute < 4 * 60)) {
    await toBed(ctx, at, writes, "Asleep in his chair; to bed.")
    return
  }
  let d: PendingDecision
  if (s.next) {
    d = s.next
    s.next = undefined
  } else {
    p = p ?? (await perceive(ctx, at))
    s.seq++
    const raw = await ask(ctx, ctx.minds.routine, (m) => m.decide(p!))
    d = await validate(ctx, raw, p)
  }
  await start(ctx, d, at, writes, p)
}

function placeFor(d: PendingDecision, here: PlaceId): PlaceId {
  switch (d.verb) {
    case "paint":
    case "sketch":
    case "garden":
    case "walk":
      return "water-garden"
    case "look":
      return d.target === "studio" ? "studio" : "water-garden"
    case "write":
    case "destroy":
      return "studio"
    case "eat":
      return "dining-room"
    case "rest":
      return d.target === "bed" ? "bedroom" : d.target && d.target in PLACES ? (d.target as PlaceId) : here
    default:
      return here
  }
}

/** The world's rules on a decision: which verbs exist, which places and canvases, what light allows. */
async function validate(ctx: Ctx, d: Decision, p: Perception): Promise<PendingDecision> {
  const refuse = (why: string): PendingDecision => {
    ctx.log(`world refused ${d.verb} ${d.target ?? ""}: ${why}`)
    return { verb: "rest", target: p.place, minutes: 15, reason: `(${why}) ${d.reason}`.slice(0, 300), mind: d.mind }
  }
  if (!OFFERED.includes(d.verb)) return refuse(`${d.verb} is not something he can do here`)
  const minutes = clamp(Math.round(d.minutes || 30), 5, 180)
  const cs = await canvases(ctx)
  const outdoorsOk = p.daylight && p.sky !== "storm" && p.sky !== "heavy rain"
  switch (d.verb) {
    case "paint": {
      if (!canPaintNow(p)) return refuse("no painting in the dark or the rain")
      if (d.target?.startsWith("canvas:")) {
        const c = cs.find((x) => x.id === Number(d.target!.slice(7)))
        if (!c || c.status !== "in_progress" || c.faulted) return refuse("no such canvas on the go")
        if (putAwayToday(ctx.state, p.day).includes(c.id)) return refuse("he put that canvas away for today")
      } else if (!d.target?.startsWith("motif:") || !MOTIFS.some((m) => `motif:${m.id}` === d.target)) return refuse("no such motif")
      return { ...d, minutes: 0 }
    }
    case "sketch":
    case "garden":
      if (!outdoorsOk) return refuse("too dark or too wet to be out")
      return { ...d, target: d.verb === "sketch" && !MOTIFS.some((m) => m.id === d.target) ? MOTIFS[0].id : d.target, minutes }
    case "look":
      if (d.target !== "studio" && !MOTIFS.some((m) => m.id === d.target)) return { ...d, target: "studio", minutes }
      if (d.target !== "studio" && !p.daylight) return refuse("nothing to see in the dark")
      return { ...d, minutes }
    case "walk":
      if (!p.daylight) return refuse("too dark for the garden")
      return { ...d, target: "water-garden", minutes }
    case "destroy": {
      const c = cs.find((x) => x.id === Number(d.target?.replace("canvas:", "")))
      if (!c || (c.status !== "in_progress" && c.status !== "abandoned")) return refuse("no such canvas to destroy")
      return { ...d, minutes: 15 }
    }
    case "rest":
      if (d.target === "bed" && !p.events.includes("bedtime") && p.needs.energy > 0.15) return { ...d, target: p.place, minutes }
      return { ...d, minutes }
    case "write":
      // write is the day's journal: one entry, kept in the evening (or at bedtime in the long days)
      if (p.wroteToday) return refuse("today's journal is written")
      if (!journalTime(p.minute, p.sunset) && !p.events.includes("bedtime")) return refuse("the journal waits for the evening")
      return { ...d, target: "studio", minutes }
    default:
      return { ...d, minutes }
  }
}

/** Begin an activity, walking there first if it is somewhere else. */
async function start(ctx: Ctx, d: PendingDecision, at: Date, writes: Write[], p?: Perception) {
  const s = ctx.state
  const place = placeFor(d, s.place)
  if (place !== s.place) {
    const mins = walkMinutes(s.place, place)
    s.next = d
    s.act = { verb: "walk", place, from: iso(at), until: iso(addMin(at, mins)), reason: `To ${PLACES[place].name}.`, mind: "world" }
    s.place = place
    return
  }
  const l = local(at)
  if (d.verb === "rest" && d.target === "bed") {
    await toBed(ctx, at, writes, d.reason, d.mind)
    return
  }
  if (d.verb === "paint") {
    await beginSitting(ctx, d, at, writes, p)
    return
  }
  if (d.verb === "eat") {
    const meal = (eventsAt(s, at).find((e) => e.startsWith("meal:"))?.slice(5) ?? undefined) as Meal | undefined
    if (meal) s.ate[meal] = l.day
  }
  s.act = { verb: d.verb, place, target: d.target, from: iso(at), until: iso(addMin(at, d.minutes)), reason: d.reason, mind: d.mind }
  s.recent = [...s.recent, `${l.day} ${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")} ${d.verb}${d.target ? ` ${d.target}` : ""}: ${d.reason}`].slice(-8)
}

/** Bed, then sleep until morning. The night's reflection, beliefs, consolidation and checks run as the first step of sleep. */
async function toBed(ctx: Ctx, at: Date, _writes: Write[], reason: string, mind: Provenance = "world") {
  const s = ctx.state
  const l = local(at)
  const tomorrow = l.minute < 12 * 60 ? l.day : addDays(l.day, 1)
  s.awake = false
  s.place = "bedroom"
  s.next = undefined
  s.act = { verb: "sleep", place: "bedroom", from: iso(at), until: iso(wakeAt(tomorrow)), reason, mind }
}

async function daySummary(ctx: Ctx, day: string, at: Date): Promise<DaySummary> {
  const [memories, sittings, ended, history, beliefs] = await Promise.all([
    memoriesOfDay(ctx.sql, day),
    ctx.sql<{ canvas: string; motif: string; minutes: number; light: Light; error_start: number | null; error_end: number | null; verdict: string | null }[]>`
      select c.title as canvas, c.motif, s.minutes, s.light, s.error_start, s.error_end, s.verdict from public.sittings s join public.canvases c on c.id = s.canvas_id where s.day = ${day} and s.ended_at is not null order by s.started_at`,
    ctx.sql<{ title: string; status: string }[]>`select title, status from public.canvases where ended_day = ${day}`,
    ctx.sql<{ motif: string; light: Light; error_start: number | null; error_end: number | null; minutes: number; day: string }[]>`
      select c.motif, s.light, s.error_start, s.error_end, s.minutes, s.day::text as day from public.sittings s join public.canvases c on c.id = s.canvas_id
      where s.ended_at is not null and s.day > ${day}::date - 42 and s.day <= ${day} and s.minutes >= 15 order by s.started_at`,
    activeBeliefs(ctx.sql),
  ])
  const progress = (a: number | null, b: number | null, minutes: number) => (a !== null && b !== null ? (a - b) / Math.max(0.5, minutes / 60) : 0)
  // the weather he lived through: from his waking to now, every three hours, each change once
  const woke = wakeMinute(day)
  const wl: string[] = []
  let lastSky = ""
  for (const h of [...ctx.hours].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
    const hl = local(new Date(h.time))
    if (hl.day !== day || hl.minute < woke || Date.parse(h.time) > at.getTime() || (hl.hh - Math.floor(woke / 60)) % 3 !== 0) continue
    const sky = skyOf(h)
    if (sky === lastSky) continue
    lastSky = sky
    wl.push(weatherLineShort(h))
  }
  return {
    day,
    worldDate: worldDate(day),
    weatherLines: wl,
    memories,
    sittings: sittings.map((x) => ({ canvas: x.canvas, motif: x.motif, minutes: x.minutes, light: x.light, progress: progress(x.error_start, x.error_end, x.minutes), verdict: x.verdict ?? undefined, satisfaction: 0, band: x.light.band, family: x.light.family })),
    finished: ended.filter((x) => x.status === "finished").map((x) => x.title),
    abandoned: ended.filter((x) => x.status === "abandoned").map((x) => x.title),
    destroyed: ended.filter((x) => x.status === "destroyed").map((x) => x.title),
    needs: ctx.state.needs,
    beliefs,
    history: history.map((h) => ({ motif: h.motif, band: h.light.band, family: h.light.family, progress: progress(h.error_start, h.error_end, h.minutes), satisfaction: 0, day: h.day })),
  }
}

function weatherLineShort(h: WeatherHour): string {
  const l = local(new Date(h.time))
  const sky = skyOf(h)
  return `${sky} at ${l.hh < 12 ? `${l.hh || 12} in the morning` : l.hh === 12 ? "noon" : `${l.hh - 12} in the afternoon`}`
}

async function night(ctx: Ctx, at: Date, writes: Write[]) {
  const s = ctx.state
  const day = s.day
  const sum = await daySummary(ctx, day, at)
  const p = await perceive(ctx, at)
  const refl = await ask(ctx, ctx.minds.strong, (m) => m.reflect(p, sum))
  const earlier = await journalsBefore(ctx.sql, day)
  const nBeliefs = await beliefCount(ctx.sql)
  const [{ core_hash }] = await ctx.sql<{ core_hash: string }[]>`select core_hash from public.world where id = 1`
  const [{ journal }] = (await ctx.sql<{ journal: string | null }[]>`select journal from public.days where day = ${day}`).concat([{ journal: null }])
  const flags = checkJournal({ text: [journal, refl.text].filter(Boolean).join(" "), earlier, beliefCount: nBeliefs, coreHash: core_hash })
  const sittings = sum.sittings.length
  const minutes = sum.sittings.reduce((a, x) => a + x.minutes, 0)
  // a day he meant to paint and could not is still with him in the morning
  if (s.plan?.paint && minutes < 20) s.needs = jolt(s.needs, { frustration: 0.1 })
  writes.push(async (tx) => {
    const { formed, retired } = await updateBeliefs(tx, day, refl.beliefs, refl.mind)
    for (const f of formed) await remember(tx, { at, day, kind: "belief", text: `I have come to think: ${f}`, importance: 7, mind: refl.mind })
    await remember(tx, { at, day, kind: "reflection", text: refl.text, importance: 7, mind: refl.mind })
    await upsertDay(tx, day, worldDate(day), ctx.kind, {
      reflection: refl.text,
      reflection_mind: refl.mind,
      summary: { sittings, minutes, finished: sum.finished.length, abandoned: sum.abandoned.length, destroyed: sum.destroyed.length, formed, retired },
      needs_end: s.needs,
      credits: s.credits.day === day ? s.credits.spent : 0,
    })
    const folded = await consolidate(tx, addDays(day, -3), at)
    await tx`insert into public.journal_checks (day, ok, flags) values (${day}, ${flags.length === 0}, ${tx.json({ flags, folded, beliefs: nBeliefs, core: CORE_HASH } as never)})`
  })
  if (flags.length) ctx.log(`journal check ${day}: ${flags.map((f) => `${f.kind}: ${f.detail}`).join("; ")}`)
  const nd = s.needs
  ctx.log(`${day} night (${refl.mind}): ${refl.text} [${sittings} sittings, ${minutes} min; energy ${nd.energy.toFixed(2)} hunger ${nd.hunger.toFixed(2)} strain ${nd.strain.toFixed(2)} frustration ${nd.frustration.toFixed(2)} satisfaction ${nd.satisfaction.toFixed(2)} inspiration ${nd.inspiration.toFixed(2)}]`)
  s.lastNight = day
}

// ---- painting ---------------------------------------------------------------------------------

function seedOf(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h
}

/** The world checks an intent's numbers and palette before the engine sees them. */
function sane(pi: PaintIntent): PaintIntent {
  const palette = pi.palette.filter((x) => PALETTE_1903.includes(x))
  if (!palette.includes("lead_white")) palette.unshift("lead_white")
  if (palette.length < 4) for (const x of ["cobalt_blue", "cadmium_yellow", "madder", "viridian"]) if (!palette.includes(x)) palette.push(x)
  return {
    ...pi,
    palette,
    minutes: clamp(Math.round(pi.minutes || 60), 20, 180),
    warmth: clamp(pi.warmth, -1, 1),
    looseness: clamp(pi.looseness),
    shadowViolet: clamp(pi.shadowViolet),
    key: clamp(pi.key, -1, 1),
    brokenness: clamp(pi.brokenness),
    impasto: clamp(pi.impasto),
    text: String(pi.text).slice(0, 600),
    after: String(pi.after).slice(0, 200),
  }
}

const FAMILY_TITLE: Record<string, string> = { sun: "sun", broken: "broken cloud", grey: "grey weather", mist: "mist", rain: "rain", snow: "snow" }

async function beginSitting(ctx: Ctx, d: PendingDecision, at: Date, writes: Write[], p?: Perception) {
  const s = ctx.state
  const l = local(at)
  const e = env(ctx, at)
  const light = lightAt(e)
  const existing = d.target?.startsWith("canvas:") ? await canvasById(ctx.sql, Number(d.target.slice(7))) : null
  const motifId = existing ? existing.motif : d.target!.slice(6)
  const view = referenceView(motifId, e)
  const note = viewNote(motifId, view, e)
  const r = seeded(`sit:${iso(at)}`)
  let lj: LiveJob
  let intended: number
  let dayIndex = 0
  if (existing) {
    lj = await openJob(ctx.sql, existing, view, seedOf(`${existing.id}:${iso(at)}`))
    intended = Number((existing.intent as { minutes?: number }).minutes ?? 60)
    dayIndex = Math.max(0, Math.round((Date.parse(l.day) - Date.parse(existing.begun_day)) / 86400000))
    // going back to a canvas is a decision like any other, and its reason is kept (the first
    // rehearsal kept only new canvases' reasons, so a day that broke its plan could not say why)
    writes.push((tx) => remember(tx, { at, day: l.day, kind: "action", text: `Back to ${existing.title}. ${d.reason}`, importance: 4, mind: d.mind, canvasId: existing.id }))
    ctx.log(`${l.day} ${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")} back to ${existing.title} (${d.mind}): ${d.reason}`)
  } else {
    const per = p ? { ...p, view: note } : await perceive(ctx, at, note)
    // a mind that can look gets the scene from the easel; the simple mind works from the numbers
    const look: Look | undefined = ctx.minds.strong !== ctx.simple ? { scene: await lookImage(view.rgb, view.w, view.h, 3) } : undefined
    const pi = sane(await ask(ctx, ctx.minds.strong, (m) => m.intend({ ...per, view: note }, motifId, note, m === ctx.simple ? undefined : look)))
    const seed = seedOf(`${motifId}:${iso(at)}`)
    const ei = engineIntent(pi, seed)
    const m = motifOf(motifId)
    const title = `${m.series}, ${monthName(l.m)} ${FAMILY_TITLE[light.family]}`
    const key = seriesKey(motifId, l.m, light.family)
    const thought = `${d.reason} ${pi.text}`.trim()
    const fresh = { id: 0, title, motif: motifId, series_key: key, series: m.series, light, kind: ctx.kind, status: "in_progress" as const, begun_at: at, begun_day: l.day, ended_at: null, intent: pi as unknown as Record<string, unknown>, engine_intent: ei as unknown as Record<string, unknown>, plan: { pass: 0, strokesInPass: 0, scans: 0, midScan: false }, sittings: 0, minutes: 0, strokes: 0, coverage: 0, error: null, thought, faulted: false, last_worked: null }
    lj = await openJob(ctx.sql, fresh, view, seed)
    intended = pi.minutes
    writes.push(async (tx) => {
      const [row] = await tx<{ id: number }[]>`insert into public.canvases (title, motif, series_key, series, light, kind, begun_at, begun_day, intent, engine_intent, plan, thought, thought_mind, weather)
        values (${title}, ${motifId}, ${key}, ${m.series}, ${tx.json(light as never)}, ${ctx.kind}, ${at}, ${l.day}, ${tx.json(pi as never)}, ${tx.json(ei as never)}, ${tx.json(fresh.plan as never)}, ${thought}, ${pi.mind}, ${tx.json([weatherLine(e.weather)] as never)})
        returning id::int as id`
      lj.canvasId = row.id
      s.sitting!.canvasId = row.id
      s.act.target = `canvas:${row.id}`
      s.act.canvasId = row.id
      await remember(tx, { at, day: l.day, kind: "intent", text: `Began ${title}. ${thought}`, importance: 6, mind: pi.mind, canvasId: row.id })
    })
    ctx.log(`${l.day} ${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")} new canvas ${title} (${d.mind}/${pi.mind}): ${d.reason} ${pi.text}`)
  }
  ctx.live = lj
  const err0 = lj.job.stepBack().error
  const first = addMin(at, 30 + Math.floor(r() * 16))
  s.sitting = {
    canvasId: lj.canvasId,
    sittingId: 0,
    startedAt: iso(at),
    intended,
    nextStepBack: iso(minDate(first, nextBell(s, at), lightEnds(at))),
    stepBacks: 0,
    errStart: err0,
    before: err0,
    scraped: false,
    changes: 0,
    paintedSec: 0,
    strokes: 0,
    dayIndex,
    renderedAt: iso(at),
  }
  lj.job.session(dayIndex, l.minute)
  s.act = { verb: "paint", place: "water-garden", target: `canvas:${lj.canvasId}`, canvasId: lj.canvasId, from: iso(at), until: iso(addMin(at, 600)), reason: d.reason, mind: d.mind }
  writes.push(async (tx) => {
    const [row] = await tx<{ id: number }[]>`insert into public.sittings (canvas_id, day, started_at, light, weather, error_start)
      values (${lj.canvasId}, ${l.day}, ${at}, ${tx.json(light as never)}, ${weatherLine(e.weather)}, ${err0}) returning id::int as id`
    s.sitting!.sittingId = row.id
    if (existing) await tx`update public.canvases set weather = weather || ${tx.json([weatherLine(e.weather)] as never)} where id = ${existing.id}`
  })
  writes.push(async (tx) => {
    const saved = await saveChunk(tx, lj)
    lj.savedLen = saved.savedLen
    lj.seqNext = saved.seqNext
  })
  ctx.canvases = undefined
}

/**
 * How often the reference is rendered afresh while he paints (besides each time a tick puts the
 * canvas back on the easel, and after every change of approach). A render at painting size costs
 * 1.5 to 2 s of a Vercel CPU, and at 15 minutes renders were the largest part of a painting
 * tick; half an hour still follows the clouds and the sun.
 */
const REFRESH_MIN = 30

/** When the light to paint by ends today: the world calls a step-back then, as a meal bell does. */
export function lightEnds(at: Date): Date {
  const l = local(at)
  return atLocal(l.day, sunMinutes(l.day).set + PAINT_LIGHT.afterSet)
}

/** Light and weather to paint in at an instant (the same rule as canPaintNow, from the world's side). */
function paintableNow(ctx: Ctx, at: Date): boolean {
  const l = local(at)
  const { rise, set } = sunMinutes(l.day)
  return paintableAt(l.minute, rise, set, skyOf(env(ctx, at).weather))
}

async function paintStep(ctx: Ctx): Promise<StepResult> {
  const s = ctx.state
  const sit = s.sitting!
  const at = ctx.simAt
  let lj = ctx.live && ctx.live.canvasId === sit.canvasId ? ctx.live : undefined
  let opened = false
  if (!lj) {
    const c = await canvasById(ctx.sql, sit.canvasId)
    if (!c || c.status !== "in_progress") {
      // the canvas is gone from the easel (destroyed or ended elsewhere): the sitting is over
      s.sitting = undefined
      const writes: Write[] = []
      await next(ctx, at, writes)
      await commit(ctx, writes, at)
      return "advanced"
    }
    // a tick that has already painted leaves the next canvas to the next tick
    if (ctx.paintMs >= ctx.paintBudgetMs) return "budget"
    const view = referenceView(c.motif, env(ctx, at))
    const t0 = performance.now()
    lj = await openJob(ctx.sql, c, view, seedOf(`${c.id}:${iso(at)}`))
    ctx.paintMs += performance.now() - t0
    sit.renderedAt = iso(at)
    ctx.live = lj
    opened = true
  } else if (minutesBetween(new Date(sit.renderedAt ?? sit.startedAt), at) >= REFRESH_MIN) {
    // the reference keeps up with the light: clouds move, the sun shifts
    lj.job.target = targetFor(referenceView(lj.motif, env(ctx, at)), lj.job.intent)
    sit.renderedAt = iso(at)
  }
  // rain (or the dark) between step-backs: he steps back now, and the world allows no more strokes
  if (!paintableNow(ctx, at) && Date.parse(sit.nextStepBack) > at.getTime()) sit.nextStepBack = iso(at)
  // every tick lays at least one chunk, however long opening the canvas took
  if (!opened && ctx.paintMs >= ctx.paintBudgetMs) return "budget"
  const startedAt = new Date(sit.startedAt)
  const stepEnd = minDate(new Date(sit.nextStepBack), ctx.now, addMin(new Date(sit.renderedAt ?? sit.startedAt), REFRESH_MIN))
  let owed = (stepEnd.getTime() - startedAt.getTime()) / 1000 - sit.paintedSec
  const t0 = performance.now()
  let outOfTime = false
  // the plan (lay-out passes, then a round of corrections) has nothing more to lay
  let spent = false
  while (owed > 0) {
    const r = lj.job.paint(30)
    sit.paintedSec += r.seconds
    sit.strokes += r.strokes
    owed -= r.seconds
    if (r.strokes === 0) {
      spent = true
      break
    }
    if (ctx.paintMs + (performance.now() - t0) >= ctx.paintBudgetMs) {
      outOfTime = owed > 0
      break
    }
  }
  ctx.paintMs += performance.now() - t0
  const reached = outOfTime || spent ? minDate(addMin(startedAt, sit.paintedSec / 60), stepEnd) : stepEnd
  const end = reached.getTime() < at.getTime() ? at : reached
  const mins = minutesBetween(at, end)
  s.needs = exert(s.needs, exertion(ctx, s.act, at), mins)
  s.paintedToday += mins
  const l = local(end)
  if (!s.paintedDays.includes(l.day)) s.paintedDays = [...s.paintedDays, l.day].slice(-14)
  const writes: Write[] = []
  const liveJob = lj
  const doStepBack = spent || end.getTime() >= Date.parse(sit.nextStepBack)
  if (doStepBack) await stepBack(ctx, liveJob, end, writes, spent)
  if (s.sitting) {
    writes.unshift(async (tx) => {
      const saved = await saveChunk(tx, liveJob)
      liveJob.savedLen = saved.savedLen
      liveJob.seqNext = saved.seqNext
    })
  }
  await commit(ctx, writes, end)
  if (outOfTime) return "budget"
  return "advanced"
}

/** He steps back from the easel and compares the canvas with the scene. */
async function stepBack(ctx: Ctx, lj: LiveJob, at: Date, writes: Write[], spent: boolean) {
  const s = ctx.state
  const sit = s.sitting!
  const sb = lj.job.stepBack()
  const e = env(ctx, at)
  const light = lightAt(e)
  const row = (await canvases(ctx)).find((c) => c.id === sit.canvasId) ?? (await canvasById(ctx.sql, sit.canvasId))
  if (!row) throw new Error(`canvas ${sit.canvasId} vanished during a sitting`)
  const note: StepBackNote = {
    canvas: canvasNote({ ...row, sittings: row.sittings + 1, coverage: sb.coverage, error: sb.error }, light),
    coverage: sb.coverage,
    error: sb.error,
    before: sit.before,
    minutesThisSitting: Math.round(minutesBetween(new Date(sit.startedAt), at)),
    intendedMinutes: sit.intended,
    planDone: lj.job.done,
    lightMatches: sameEffect(row.light, light),
    stepBacks: sit.stepBacks,
  }
  const p = await perceive(ctx, at)
  const look: Look | undefined = ctx.minds.strong !== ctx.simple ? await stepBackLook(lj, e) : undefined
  let j: Judgement = await ask(ctx, ctx.minds.strong, (m) => m.judge(p, note, m === ctx.simple ? undefined : look))
  // World rules on a verdict. They never finish, abandon or destroy anything for him: where a
  // verdict cannot be carried out, the neutral outcome (stop for today) stands in.
  const paintable = canPaintNow(p)
  if (!paintable && (j.verdict === "continue" || j.verdict === "change" || j.verdict === "scrape")) j = { ...j, verdict: "stop", words: `${j.words} (${wetSky(p.sky) ? "The rain came on" : "The light had gone"}; the easel came in.)` }
  if (j.verdict === "finish" && sb.coverage < 0.6) j = { ...j, verdict: "stop", words: `${j.words} (Not covered enough to call finished; left for another day.)` }
  if (j.verdict === "scrape" && sit.scraped) j = { ...j, verdict: "change", change: { looser: 0.08 } }
  if (j.verdict === "change" && sit.changes >= 3) j = { ...j, verdict: "stop", words: `${j.words} (Enough changes for one sitting.)` }
  sit.spentBacks = spent ? (sit.spentBacks ?? 0) + 1 : 0
  if (sit.spentBacks >= 2 && (j.verdict === "continue" || j.verdict === "change")) j = { ...j, verdict: "stop", words: `${j.words} (Nothing more he could see to do today.)` }
  sit.stepBacks++
  const gain = sit.before - sb.error
  const entry = { at: iso(at), coverage: +sb.coverage.toFixed(3), error: +sb.error.toFixed(4), verdict: j.verdict, words: j.words, mind: j.mind }
  writes.push((tx) => tx`update public.sittings set step_backs = step_backs || ${tx.json([entry] as never)} where id = ${sit.sittingId}`.then(() => {}))
  s.needs = jolt(s.needs, gain > 0.004 ? { satisfaction: 0.04, inspiration: 0.02, frustration: -0.02 } : { frustration: 0.06, satisfaction: -0.02 })
  // What galled him most, by his letters: the effect gone before the canvas was, and canvases
  // that will not come however often he goes back to them. (In the first rehearsal frustration
  // never rose above 0.17, so giving a canvas up was never even a thought.)
  if (j.verdict !== "finish" && (!note.lightMatches || !paintable)) s.needs = jolt(s.needs, { frustration: wetSky(p.sky) ? 0.1 : 0.07, satisfaction: -0.02 })
  if (row.sittings >= 3 && sb.error > JUDGE.poor) s.needs = jolt(s.needs, { frustration: 0.03 })
  const l = local(at)
  ctx.log(`${l.day} ${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")} step back ${row.title}: cov ${sb.coverage.toFixed(2)} err ${sb.error.toFixed(4)} (${gain >= 0 ? "-" : "+"}${Math.abs(gain).toFixed(4)}) -> ${j.verdict} (${j.mind}) ${j.words}`)
  const again = () => {
    sit.before = sb.error
    sit.nextStepBack = iso(minDate(addMin(at, 30 + Math.floor(seeded(`sb:${iso(at)}`)() * 16)), nextBell(s, at), lightEnds(at)))
  }
  switch (j.verdict) {
    case "continue":
      if (spent) lj.job.reopen()
      again()
      return
    case "change": {
      const looser = clamp(j.change?.looser ?? 0.08, -0.3, 0.3)
      const warmer = clamp(j.change?.warmer ?? 0, -0.3, 0.3)
      const intent = { ...lj.job.intent, looseness: clamp(lj.job.intent.looseness + looser), warmth: clamp(lj.job.intent.warmth + warmer, -1, 1) }
      lj.job.intent = intent
      lj.job.target = targetFor(referenceView(lj.motif, e), intent)
      lj.job.reopen()
      sit.changes++
      writes.push((tx) => remember(tx, { at, day: l.day, kind: "judgement", text: `${row.title}: ${j.words}`, importance: 4, mind: j.mind, canvasId: row.id }))
      again()
      return
    }
    case "scrape": {
      const r = lj.job.scrapeWorst()
      sit.scraped = true
      if (r) {
        sit.paintedSec += r.seconds
        sit.strokes += r.strokes
      }
      s.needs = jolt(s.needs, { frustration: 0.05 })
      writes.push((tx) => remember(tx, { at, day: l.day, kind: "judgement", text: `${row.title}: ${j.words}`, importance: 5, valence: -0.3, mind: j.mind, canvasId: row.id }))
      again()
      return
    }
    case "stop":
    case "abandon":
    case "finish":
      await endSitting(ctx, lj, at, j, sb, row, writes)
      return
  }
}

async function endSitting(ctx: Ctx, lj: LiveJob, at: Date, j: Judgement, sb: { coverage: number; error: number }, row: CanvasRow, writes: Write[]) {
  const s = ctx.state
  const sit = s.sitting!
  const l = local(at)
  const minutes = Math.round(minutesBetween(new Date(sit.startedAt), at))
  const status = j.verdict === "finish" ? "finished" : j.verdict === "abandon" ? "abandoned" : "in_progress"
  if (status === "finished" && j.sign) {
    const r = lj.job.sign(String(worldYear(at)))
    sit.strokes += r.strokes
  }
  const ended = status !== "in_progress"
  writes.push(async (tx) => {
    const saved = await saveChunk(tx, lj)
    lj.savedLen = saved.savedLen
    lj.seqNext = saved.seqNext
    await tx`update public.sittings set ended_at = ${at}, minutes = ${minutes}, strokes = ${sit.strokes}, error_end = ${sb.error}, coverage_end = ${sb.coverage}, verdict = ${j.verdict}, words = ${j.words}, mind = ${j.mind} where id = ${sit.sittingId}`
    await tx`update public.canvases set sittings = sittings + 1, minutes = minutes + ${minutes}, coverage = ${sb.coverage}, error = ${sb.error}, status = ${status},
      ended_at = ${ended ? at : null}, ended_day = ${ended ? l.day : null}, signed = ${status === "finished" ? !!j.sign : null} where id = ${row.id}`
  })
  if (ended) {
    const t0 = performance.now()
    const f = await renderForArchive(lj.job.log.bytes())
    ctx.paintMs += performance.now() - t0
    writes.push((tx) => archive(tx, row.id, f))
    ctx.log(`${status} ${row.title} after ${row.sittings + 1} sittings, ${row.minutes + minutes} min; webp PSNR ${f.psnr} dB; ${Math.round(performance.now() - t0)} ms to archive`)
  }
  const what = status === "finished" ? `Finished ${row.title}${j.sign ? ", and dated it" : ", unsigned"}.` : status === "abandoned" ? `Gave up ${row.title}.` : `${minutes} minutes at ${row.title}.`
  writes.push((tx) => remember(tx, { at, day: l.day, kind: "painting", text: `${what} ${j.words}`, importance: status === "in_progress" ? 5 : 8, valence: status === "finished" ? 0.6 : status === "abandoned" ? -0.6 : sb.error < sit.errStart ? 0.2 : -0.2, mind: j.mind, canvasId: row.id }))
  s.needs = jolt(s.needs, status === "finished" ? { satisfaction: 0.25, frustration: -0.15, inspiration: 0.05 } : status === "abandoned" ? { frustration: 0.15, satisfaction: -0.15 } : {})
  s.recent = [...s.recent, `${l.day} ${String(l.hh).padStart(2, "0")}:${String(l.mm).padStart(2, "0")} paint ${row.title}: ${j.verdict}`].slice(-8)
  s.sitting = undefined
  ctx.live = undefined
  // "Stop for today" means today: whatever the verdict, the canvas waits for tomorrow. It also keeps
  // this step from opening the canvas again before the writes above have committed.
  s.putAway = { day: l.day, ids: [...putAwayToday(s, l.day), row.id] }
  // until this step commits, the database still has the canvas as it was before the sitting
  ctx.canvases = (await knownCanvases(ctx.sql, at)).map((c) =>
    c.id === row.id ? { ...c, status, sittings: c.sittings + 1, minutes: c.minutes + minutes, coverage: sb.coverage, error: sb.error, last_worked: l.day } : c,
  )
  s.act = { verb: "rest", place: "water-garden", from: iso(at), until: iso(at), reason: "Packed up the easel.", mind: "world" }
  await next(ctx, at, writes)
}

export const PASSES = PASS_COUNT
export { bedMinute, storedLog }
export type { Needs }
