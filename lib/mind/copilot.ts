// The Copilot mind: the same perception, verbs and answers as the simple mind, through GitHub
// Copilot's official SDK on Brandon's Copilot plan. The strong model takes the morning plan, the
// painting intent, the step-back judgement and the night's reflection (the PRD's "decisions,
// painting intent and reflection"); the small model takes routine moves and the journal.
//
// Every answer is parsed and clamped here, and the world checks it again before acting, so a model
// can only choose among the things the world allows. It never sees or writes anything but his
// perception and his answers. A visitor can never cause a call: only the world's tick asks.
//
// Transport: on this Mac the SDK runtime runs in-process under the signed-in user (the SDK's
// default auth). On Vercel the runtime (179 MB) cannot share a function with the painting engine,
// so the tick posts each question to /api/mind, a function that carries only the SDK and signs in
// with COPILOT_GITHUB_TOKEN, a fine-grained token Brandon makes himself. README, "The Copilot mind".
import { PALETTE_1903 } from "../engine/painter"
import { hhmm, local } from "../world/clock"
import { MOTIFS, PLACES } from "../world/garden"
import { coreText } from "./identity"
import { BAND_WORDS, FAMILY_WORDS, journalTime, lightLeft, sameEffect } from "./perceive"
import { JUDGE, MOTIF_WORDS, canPaintNow, formBeliefs } from "./simple"
import type { Band, DayPlan, DaySummary, Decision, Family, Judgement, Look, Mind, PaintIntent, Perception, PlanItem, Provenance, Reflection, StepBackNote, Verb, Verdict, ViewNote } from "./types"

export const STRONG_MODEL = process.env.LILYHOUR_STRONG_MODEL || "claude-sonnet-5.5"
export const ROUTINE_MODEL = process.env.LILYHOUR_ROUTINE_MODEL || "claude-haiku-5.5"
/** /api/mind answers for these models only. */
export const ALLOWED_MODELS = [STRONG_MODEL, ROUTINE_MODEL]
const TIMEOUT_MS = Number(process.env.LILYHOUR_MIND_TIMEOUT_MS || 20000)

/** Published AI Credit prices per million tokens (input, output), for when a call reports no price. */
const PRICES: Record<string, [number, number]> = {
  "claude-haiku-5.5": [10, 50],
  "claude-sonnet-5.5": [200, 1000],
}

export function estimateCredits(model: string, input: number, output: number): number {
  const [i, o] = PRICES[model] ?? [200, 1000]
  return (input * i + output * o) / 1e6
}

export interface AskRequest {
  model: string
  system: string
  prompt: string
  schema: Record<string, unknown>
  /** base64 WebP images: what he is looking at */
  images?: string[]
  timeoutMs: number
}

export interface AskResult {
  /** the model's JSON answer, as text */
  text: string
  credits: number
  inputTokens: number
  outputTokens: number
  /** true when the runtime reported no price and the credits come from the published prices */
  estimated: boolean
}

export interface Transport {
  ask(r: AskRequest): Promise<AskResult>
}

/** Posts the question to /api/mind with the tick secret. */
export function remote(url: string, secret: string): Transport {
  return {
    async ask(r) {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(r),
        signal: AbortSignal.timeout(r.timeoutMs + 5000),
      })
      if (!res.ok) throw new Error(`/api/mind ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return (await res.json()) as AskResult
    },
  }
}

async function transport(): Promise<Transport> {
  const url = process.env.LILYHOUR_MIND_URL || (process.env.VERCEL && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/api/mind` : "")
  if (url) {
    const secret = process.env.LILYHOUR_TICK_SECRET
    if (!secret) throw new Error("LILYHOUR_TICK_SECRET is not set")
    return remote(url, secret)
  }
  const { inProcess } = await import("./copilot-sdk")
  return inProcess({ token: process.env.COPILOT_GITHUB_TOKEN || undefined, baseDirectory: process.env.LILYHOUR_COPILOT_HOME || `${process.env.HOME ?? "/tmp"}/.lilyhour/copilot` })
}

// ---- what the model reads --------------------------------------------------------------------

const SYSTEM = (words: number) => `You are the mind of the painter in Lilyhour, an AI simulation inspired by Claude Monet. He lives on his own at Giverny on the real clock and the real weather. You are not Claude Monet, and nothing made here is his work; inside the simulation you think as this painter and decide what he does next.

His fixed core, which nothing can change:
${coreText()}

The world, as it is now: the house (his bedroom, the yellow dining room, the studio) and the water garden across the road (the lily pond, the Japanese footbridge, the willows, the bamboo). Nobody else to talk to and no letters. He paints out of doors at the pond, in daylight, never in rain or snow; he keeps a canvas for each effect of light and comes back to it when the effect comes back. He may rest, take days off, scrape down, abandon or destroy his own canvases when he truly wants to; nobody makes him, and nobody stops him.

Answer with JSON only, matching the schema. Any words you write are his, in the first person, short and plain, as in a notebook: at most ${words} words. No modern ideas, no mention of the simulation, models or AI, and never call yourself Claude Monet.`

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
function weekday(day: string): string {
  const [y, m, d] = day.split("-").map(Number)
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}
const hm = (min: number) => hhmm(Math.round(min))
const pct = (x: number) => `${Math.round(x * 100)}%`

function eventWords(e: string): string {
  if (e === "bedtime") return "it is past his bedtime"
  if (e.startsWith("meal:")) return `the bell for ${e.slice(5)}`
  return e
}

function canvasLine(c: Perception["canvases"][number], p: Perception): string {
  const light = `${FAMILY_WORDS[c.light.family]}, ${BAND_WORDS[c.light.band]}`
  const now = sameEffect(c.light, { band: p.band, family: p.family }) ? "the light now is its light" : "not its light now"
  return `canvas:${c.id} "${c.title}" (${c.status.replace("_", " ")}; ${light}; ${c.sittings} sittings, ${c.minutes} min; covered ${pct(c.coverage)}${c.lastWorked ? `; last worked ${c.lastWorked}` : ""}${c.putAway ? "; put away for today" : ""}; ${now}) after "${c.after}"`
}

/** His perception as text. Third person: the model is his mind, not his voice, until it writes. */
function scene(p: Perception): string {
  const out: string[] = []
  out.push(`${hm(p.minute)} on ${weekday(p.day)}, ${p.worldDate}. ${BAND_WORDS[p.band][0].toUpperCase()}${BAND_WORDS[p.band].slice(1)}. Sunrise ${hm(p.sunrise)}, sunset ${hm(p.sunset)}.`)
  out.push(`Weather: ${p.weatherLine}. The light: ${FAMILY_WORDS[p.family]}.`)
  if (p.seasonWords.length) out.push(`The garden now: ${p.seasonWords.join("; ")}.`)
  out.push(`He is in ${PLACES[p.place].name}.`)
  if (p.events.length) out.push(`Now: ${p.events.map(eventWords).join("; ")}.`)
  const soon: string[] = []
  const left = lightLeft(p.minute, p.sunset)
  if (left > 0 && left <= 45) soon.push(`about ${left} minutes of light left to paint by`)
  if (p.nextBell && p.nextBell.in <= 30) soon.push(`the bell for ${p.nextBell.meal} in ${p.nextBell.in} minutes`)
  if (soon.length) out.push(`Soon: ${soon.join("; ")}.`)
  out.push(`He feels: ${p.feelings.join(", ") || "nothing in particular"}. Mood: ${p.mood}.`)
  out.push(`Painted today: ${p.paintedToday} minutes. Days running he has painted: ${p.paintedDaysRunning}. Journal written today: ${p.wroteToday ? "yes" : "no"}.`)
  if (p.plan) out.push(`His plan this morning: ${p.plan.text}`)
  const cs = p.canvases.filter((c) => c.status === "in_progress" || c.status === "abandoned")
  if (cs.length) out.push("Canvases on the go or set aside:", ...cs.slice(0, 14).map((c) => `- ${canvasLine(c, p)}`))
  else out.push("No canvases on the go.")
  if (p.recent.length) out.push("Just before:", ...p.recent.slice(-5).map((r) => `- ${r}`))
  if (p.memories.length) out.push("What comes back to him:", ...p.memories.slice(0, 8).map((m) => `- [${local(new Date(m.at)).day}] ${m.text}`))
  if (p.beliefs.length) out.push("What he has come to believe:", ...p.beliefs.slice(0, 8).map((b) => `- ${b.text} (${b.strength.toFixed(2)})`))
  return out.join("\n")
}

function viewLines(v: ViewNote): string {
  return `What he sees at ${MOTIF_WORDS[v.motif] ?? v.motif}: ${v.words} (brightness ${v.brightness.toFixed(2)}, warmth ${v.warmth.toFixed(2)}, contrast ${v.contrast.toFixed(2)}, mist ${v.mist.toFixed(2)}, glare ${v.glare.toFixed(2)}, ripple ${v.ripple.toFixed(2)}; the shadows lean ${v.shadowHue}).`
}

const MOTIF_LIST = MOTIFS.map((m) => `${m.id}: ${m.name} (${m.holds})`).join("\n")

// ---- schemas and checks -----------------------------------------------------------------------

const str = (maxLength: number) => ({ type: "string", maxLength })
const num = (minimum: number, maximum: number) => ({ type: "number", minimum, maximum })
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false })
const nullable = (s: Record<string, unknown>) => ({ anyOf: [s, { type: "null" }] })

/**
 * The schema as the API will take it. Anthropic's structured outputs (behind Copilot) refuse numeric
 * bounds and array sizes other than minItems 0 or 1, and document string lengths as unsupported:
 * the prompt gate's first run failed 22 of 23 calls on exactly this. The bounds go to the model as
 * words in the description; the checks after parsing (clamp, words, slice) are what enforce them.
 */
export function portable(s: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const said: string[] = []
  if (typeof s.minimum === "number" && typeof s.maximum === "number") said.push(`from ${s.minimum} to ${s.maximum}`)
  else if (typeof s.minimum === "number") said.push(`at least ${s.minimum}`)
  else if (typeof s.maximum === "number") said.push(`at most ${s.maximum}`)
  for (const [k, v] of Object.entries(s)) {
    if (k === "properties") out[k] = Object.fromEntries(Object.entries(v as Record<string, Record<string, unknown>>).map(([name, p]) => [name, portable(p)]))
    else if (k === "items") out[k] = portable(v as Record<string, unknown>)
    else if (k === "anyOf") out[k] = (v as Record<string, unknown>[]).map(portable)
    else if (k === "minimum" || k === "maximum" || k === "exclusiveMinimum" || k === "exclusiveMaximum" || k === "multipleOf" || k === "minLength") continue
    else if (k === "maxLength") said.push(`at most ${v} characters`)
    else if (k === "maxItems") said.push(`at most ${v} items`)
    else if (k === "minItems") {
      if (v === 0 || v === 1) out[k] = v
      else said.push(`at least ${v} items`)
    } else out[k] = v
  }
  if (said.length) out.description = [s.description, said.join(", ")].filter(Boolean).join("; ")
  return out
}

function parse(text: string): Record<string, unknown> {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "")
  const v = JSON.parse(t)
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("answer is not an object")
  return v as Record<string, unknown>
}

const clamp = (x: unknown, a: number, b: number, d: number) => {
  const n = typeof x === "number" && Number.isFinite(x) ? x : d
  return n < a ? a : n > b ? b : n
}
/**
 * His words as the world keeps them. Under structured output the model sometimes "closes" the JSON
 * inside the string, so a judge note ends "…when the pearl returns.}" (three of four in prompt gate
 * run 2) or "…returns.2" (the first Copilot sim day). Only digits and brackets after the last
 * sentence's own punctuation are dropped; a closing quote stays.
 */
export const words = (x: unknown, max: number) => {
  const s = typeof x === "string" ? x.replace(/\s+/g, " ").trim().replace(/([.!?…])[\s\d{}[\]]+$/u, "$1").replace(/\s*[{}[\]]+$/, "") : ""
  if (!s) throw new Error("empty words")
  return s.slice(0, max)
}

/** The things the world allows him now, as ids the model chooses among (mirrors the world's rules). */
export function options(p: Perception): { id: string; say: string }[] {
  const o: { id: string; say: string }[] = []
  const night = p.events.includes("bedtime") || (!p.daylight && p.minute < 6 * 60)
  if (night) {
    o.push({ id: "rest bed", say: "go to bed" })
    if (!p.wroteToday) o.push({ id: "write studio", say: "a few lines in the journal before bed" })
    return o
  }
  const meal = p.events.find((e) => e.startsWith("meal:"))
  if (meal) o.push({ id: "eat dining-room", say: `go in for ${meal.slice(5)}` })
  const outside = p.daylight && p.sky !== "heavy rain" && p.sky !== "storm"
  const here = { band: p.band, family: p.family }
  const open = p.canvases.filter((c) => c.status === "in_progress")
  if (canPaintNow(p) && p.needs.energy > 0.12) {
    for (const c of open) if (sameEffect(c.light, here) && !c.putAway) o.push({ id: `paint canvas:${c.id}`, say: `go on with "${c.title}"` })
    if (open.length < 12) for (const m of MOTIFS) o.push({ id: `paint motif:${m.id}`, say: `begin a fresh canvas of ${MOTIF_WORDS[m.id]}` })
  }
  if (outside) {
    for (const m of MOTIFS) o.push({ id: `sketch ${m.id}`, say: `a sketchbook note of ${MOTIF_WORDS[m.id]}` })
    for (const m of MOTIFS) o.push({ id: `look ${m.id}`, say: `stand and look at ${MOTIF_WORDS[m.id]}` })
    o.push({ id: "garden water-garden", say: "see to the pond with the gardener" })
    o.push({ id: "walk water-garden", say: "a turn round the pond" })
  }
  if (p.canvases.some((c) => c.status === "in_progress" || c.status === "abandoned")) o.push({ id: "look studio", say: "look over the canvases in the studio" })
  for (const c of p.canvases) if (c.status === "abandoned" || (c.status === "in_progress" && c.sittings >= 2)) o.push({ id: `destroy canvas:${c.id}`, say: `destroy "${c.title}"` })
  o.push({ id: `rest ${p.place === "water-garden" ? "studio" : p.place}`, say: "rest a while" })
  if (!p.wroteToday && journalTime(p.minute, p.sunset)) o.push({ id: "write studio", say: "write the day's journal" })
  if (!meal && p.needs.hunger > 0.6) o.push({ id: "eat dining-room", say: "find something to eat" })
  return o
}

const PLAN_VERBS: Verb[] = ["paint", "sketch", "look", "garden", "walk", "rest", "write"]
const PLAN_BANDS: Band[] = ["dawn", "early", "mid", "late", "dusk"]
const VERDICTS: Verdict[] = ["continue", "change", "scrape", "stop", "abandon", "finish"]
const FAMILIES: Family[] = ["sun", "broken", "grey", "mist", "rain", "snow"]
const BELIEF_KEY = new RegExp(
  `^(best:(${MOTIFS.map((m) => m.id).join("|")}):(${PLAN_BANDS.join("|")})|poor:(${MOTIFS.map((m) => m.id).join("|")}):(${FAMILIES.join("|")})|weather:(${FAMILIES.join("|")})|loose:(${FAMILIES.join("|")})|(habit|note):[a-z0-9-]{3,40})$`,
)

// ---- the mind ---------------------------------------------------------------------------------

export class CopilotMind implements Mind {
  readonly name: Provenance
  private total = 0
  /** every call's cost, for the rehearsal report */
  readonly calls: { method: string; model: string; credits: number; inputTokens: number; outputTokens: number; estimated: boolean; ms: number }[] = []

  constructor(
    private readonly model: string,
    private readonly t: Transport,
  ) {
    this.name = `copilot:${model}`
  }

  spent(): number {
    return this.total
  }

  private async ask(method: string, maxWords: number, prompt: string, schema: Record<string, unknown>, images?: string[]): Promise<Record<string, unknown>> {
    const t0 = Date.now()
    const r = await this.t.ask({ model: this.model, system: SYSTEM(maxWords), prompt, schema: portable(schema), images, timeoutMs: TIMEOUT_MS })
    this.total += r.credits
    this.calls.push({ method, model: this.model, credits: r.credits, inputTokens: r.inputTokens, outputTokens: r.outputTokens, estimated: r.estimated, ms: Date.now() - t0 })
    return parse(r.text)
  }

  async plan(p: Perception): Promise<DayPlan> {
    const open = p.canvases.filter((c) => c.status === "in_progress")
    const prompt = `${scene(p)}

He has just woken. Make his plan for the day: whether he means to paint, and what he means to do in each part of the day if the light allows. A plan is an intention, not a promise; he may change his mind as the day goes.
Motifs at the pond:
${MOTIF_LIST}
For a canvas already on the go, give its canvasId; for a fresh canvas give the motif and no canvasId. "text" is his plan as he would note it, in his words.`
    const schema = obj({
      paint: { type: "boolean" },
      items: { type: "array", maxItems: 5, items: obj({ band: { enum: PLAN_BANDS }, verb: { enum: PLAN_VERBS }, motif: nullable({ enum: MOTIFS.map((m) => m.id) }), canvasId: nullable({ type: "integer" }) }) },
      text: str(500),
    })
    const a = await this.ask("plan", 70, prompt, schema)
    const items: PlanItem[] = []
    for (const raw of Array.isArray(a.items) ? a.items.slice(0, 5) : []) {
      const it = raw as Record<string, unknown>
      const band = PLAN_BANDS.includes(it.band as Band) ? (it.band as Band) : null
      const verb = PLAN_VERBS.includes(it.verb as Verb) ? (it.verb as Verb) : null
      if (!band || !verb) continue
      const c = typeof it.canvasId === "number" ? open.find((x) => x.id === it.canvasId) : undefined
      const motif = c?.motif ?? (MOTIFS.some((m) => m.id === it.motif) ? (it.motif as string) : undefined)
      items.push({ band, verb, motif, canvasId: c?.id, family: verb === "paint" ? p.family : undefined })
    }
    return { paint: a.paint === true, items, text: words(a.text, 500), mind: this.name, family: p.family }
  }

  async decide(p: Perception): Promise<Decision> {
    const opts = options(p)
    const prompt = `${scene(p)}

What does he do now? Choose one of these, by its id:
${opts.map((o) => `- ${o.id}: ${o.say}`).join("\n")}
"minutes" is how long he means to give it (ignored for painting, which runs until he steps back and stops). "reason" is why, in his words.`
    const schema = obj({ choice: { enum: [...new Set(opts.map((o) => o.id))] }, minutes: { type: "integer", minimum: 5, maximum: 180 }, reason: str(240) })
    const a = await this.ask("decide", 30, prompt, schema)
    const choice = String(a.choice)
    if (!opts.some((o) => o.id === choice)) throw new Error(`not an option: ${choice}`)
    const [verb, ...rest] = choice.split(" ")
    const target = rest.join(" ")
    return { verb: verb as Verb, target: verb === "paint" || verb === "destroy" || target ? target : undefined, minutes: Math.round(clamp(a.minutes, 5, 180, 30)), reason: words(a.reason, 240), mind: this.name }
  }

  async intend(p: Perception, motifId: string, view: ViewNote, look?: Look): Promise<PaintIntent> {
    const prompt = `${scene(p)}

He has set up his easel for a fresh canvas of ${MOTIF_WORDS[motifId] ?? motifId}. ${viewLines(view)}${look?.scene ? " The image is what he sees from the easel." : ""}
Decide his intent for this canvas:
- "after": what he is after, in a few words ("the violet in the shadows under the bridge").
- "palette": the colours he sets out, from: ${PALETTE_1903.join(", ")}.
- "minutes": how long he means to work at it in this sitting (20 to 180).
- "warmth": -1 cool to 1 warm. "looseness": 0 tight to 1 loose. "shadowViolet": 0 to 1, how far the shadows go to violet and blue. "key": -1 low and dark to 1 high and pale. "brokenness": 0 to 1, how broken the colour is (separate touches against blended). "impasto": 0 thin to 1 thick paint.
- "text": his intent as he would note it, in his words.`
    const schema = obj({
      after: str(160),
      palette: { type: "array", minItems: 3, maxItems: PALETTE_1903.length, items: { enum: PALETTE_1903 } },
      minutes: { type: "integer", minimum: 20, maximum: 180 },
      warmth: num(-1, 1),
      looseness: num(0, 1),
      shadowViolet: num(0, 1),
      key: num(-1, 1),
      brokenness: num(0, 1),
      impasto: num(0, 1),
      text: str(400),
    })
    const a = await this.ask("intend", 50, prompt, schema, look?.scene ? [look.scene] : undefined)
    const palette = Array.isArray(a.palette) ? [...new Set(a.palette.filter((x): x is string => PALETTE_1903.includes(x as string)))] : []
    // lead white is the ground of every mixture; a palette without it cannot be painted
    if (!palette.includes("lead_white")) palette.unshift("lead_white")
    return {
      motif: motifId,
      after: words(a.after, 160),
      palette: palette.length >= 3 ? palette : PALETTE_1903,
      minutes: Math.round(clamp(a.minutes, 20, 180, 60)),
      warmth: clamp(a.warmth, -1, 1, 0),
      looseness: clamp(a.looseness, 0, 1, 0.5),
      shadowViolet: clamp(a.shadowViolet, 0, 1, 0.5),
      key: clamp(a.key, -1, 1, 0),
      brokenness: clamp(a.brokenness, 0, 1, 0.55),
      impasto: clamp(a.impasto, 0, 1, 0.45),
      text: words(a.text, 400),
      mind: this.name,
    }
  }

  async judge(p: Perception, s: StepBackNote, look?: Look): Promise<Judgement> {
    const gain = s.before - s.error
    const close = s.error <= JUDGE.good ? "close to the scene: it holds up" : s.error >= JUDGE.poor ? "far from the scene" : "between: not there yet"
    const prompt = `${scene(p)}

He steps back from "${s.canvas.title}" (${s.canvas.sittings} sittings; after "${s.canvas.after}").${look?.canvas ? " The first image is the canvas; the second is the scene in front of him now." : ""}
- Covered: ${pct(s.coverage)} of the canvas.
- How far the canvas is from the scene, as a painter's eye would measure it: ${s.error.toFixed(4)} (lower is closer; ${JUDGE.good} and below holds up as a finished picture, ${JUDGE.poor} and above is far off). Now ${close}.
- Since he last stepped back: ${gain >= 0 ? "closer by" : "further by"} ${Math.abs(gain).toFixed(4)}.
- This sitting: ${s.minutesThisSitting} of the ${s.intendedMinutes} minutes he meant to give it. Step-backs so far: ${s.stepBacks}.
- ${s.planDone ? "The whole canvas is laid in; what is left is correction and finish." : "He is still laying in the canvas."}
- ${s.lightMatches ? "The light is still the canvas's light." : "The light has changed: it is no longer the canvas's light."}
Decide: "continue" as he is; "change" his approach (looser: -0.2 to 0.2, warmer: -0.2 to 0.2); "scrape" the worst passage off with the knife and paint it again; "stop" for today and come back another day; "abandon" the canvas (it stays in the studio, unfinished); or "finish" it, and say whether he signs it with the date ("sign"). A canvas needs most of its surface covered before it can be finished. "words" is what he says to himself, in a painter's words: never these numbers.`
    const schema = obj({ verdict: { enum: VERDICTS }, looser: nullable(num(-0.2, 0.2)), warmer: nullable(num(-0.2, 0.2)), sign: nullable({ type: "boolean" }), words: str(240) })
    const images = look?.canvas && look.scene ? [look.canvas, look.scene] : undefined
    const a = await this.ask("judge", 30, prompt, schema, images)
    const verdict = VERDICTS.includes(a.verdict as Verdict) ? (a.verdict as Verdict) : null
    if (!verdict) throw new Error(`not a verdict: ${String(a.verdict)}`)
    const j: Judgement = { verdict, words: words(a.words, 240), mind: this.name }
    if (verdict === "change") j.change = { looser: clamp(a.looser, -0.2, 0.2, 0.1), warmer: clamp(a.warmer, -0.2, 0.2, 0) }
    if (verdict === "finish") j.sign = a.sign === true
    return j
  }

  async reflect(p: Perception, d: DaySummary): Promise<Reflection> {
    const record = formBeliefs(d)
    const held = d.beliefs
    const prompt = `${scene(p)}

The day is over. ${daySummaryText(d)}
Beliefs he holds now (key: text, strength):
${held.length ? held.map((b) => `- ${b.key}: ${b.text} (${b.strength.toFixed(2)})`).join("\n") : "- none yet"}
What the record of his sittings suggests (counts of progress by motif, light and weather):
${record.length ? record.map((b) => `- ${b.key}: ${b.text} (${b.strength.toFixed(2)})`).join("\n") : "- not enough sittings yet to say anything"}
Reflect on the day in his words ("text"). Then give the beliefs and habits he holds after tonight (at most 8), each with a key, the words, a strength from -1 to 1, and the days or memories it rests on. Keep a belief he still holds by giving it again with the same key; one he leaves out fades. Keys: best:<motif>:<${PLAN_BANDS.join("|")}>, poor:<motif>:<${FAMILIES.join("|")}>, weather:<family>, loose:<family>, or habit:<a-few-words> / note:<a-few-words> for anything else. Motifs: ${MOTIFS.map((m) => m.id).join(", ")}. Only what his days have shown him; nothing he has not lived.`
    const schema = obj({
      text: str(700),
      beliefs: { type: "array", maxItems: 8, items: obj({ key: str(60), text: str(200), strength: num(-1, 1), kind: { enum: ["belief", "habit"] }, evidence: { type: "array", maxItems: 6, items: str(40) } }) },
    })
    const a = await this.ask("reflect", 110, prompt, schema)
    const beliefs: Reflection["beliefs"] = []
    for (const raw of Array.isArray(a.beliefs) ? a.beliefs : []) {
      const b = raw as Record<string, unknown>
      const key = String(b.key ?? "").trim()
      if (!BELIEF_KEY.test(key) || beliefs.some((x) => x.key === key)) continue
      beliefs.push({ key, text: words(b.text, 200), strength: Math.round(clamp(b.strength, -1, 1, 0.2) * 100) / 100, kind: b.kind === "habit" ? "habit" : "belief", evidence: (Array.isArray(b.evidence) ? b.evidence : []).map((x) => String(x).slice(0, 40)).slice(0, 6) })
      if (beliefs.length >= 8) break
    }
    return { text: words(a.text, 700), beliefs, mind: this.name }
  }

  async write(p: Perception, d: DaySummary): Promise<{ text: string; mind: Provenance }> {
    const prompt = `${scene(p)}

He sits down to his journal. ${daySummaryText(d)}
Write tonight's entry ("text"), dated, in his words: what the weather did, what he worked at and how it went, what he felt. Only what happened today.`
    const a = await this.ask("write", 120, prompt, obj({ text: str(900) }))
    return { text: words(a.text, 900), mind: this.name }
  }
}

function daySummaryText(d: DaySummary): string {
  const out: string[] = [`${weekday(d.day)}, ${d.worldDate}.`]
  if (d.weatherLines.length) out.push(`Weather: ${[...new Set(d.weatherLines)].slice(0, 4).join("; then ")}.`)
  if (d.sittings.length)
    out.push(
      "Sittings:",
      ...d.sittings.map((s) => `- ${s.canvas} (${MOTIF_WORDS[s.motif] ?? s.motif}, ${FAMILY_WORDS[s.family]}, ${BAND_WORDS[s.band]}): ${s.minutes} min, came ${s.progress > 0.004 ? "on well" : s.progress > 0.0015 ? "on a little" : "to nothing"}${s.verdict ? `, ended: ${s.verdict}` : ""}`),
    )
  else out.push("He did not paint.")
  if (d.finished.length) out.push(`Finished: ${d.finished.join(", ")}.`)
  if (d.abandoned.length) out.push(`Abandoned: ${d.abandoned.join(", ")}.`)
  if (d.destroyed.length) out.push(`Destroyed: ${d.destroyed.join(", ")}.`)
  const mem = d.memories.filter((m) => m.importance >= 4).slice(-8)
  if (mem.length) out.push("The day's moments:", ...mem.map((m) => `- ${hhmm(local(new Date(m.at)).minute)} ${m.text}`))
  return out.join("\n")
}

/** The two Copilot minds: strong and routine, sharing one transport. */
export async function copilotMinds(): Promise<{ strong: CopilotMind; routine: CopilotMind }> {
  const t = await transport()
  return { strong: new CopilotMind(STRONG_MODEL, t), routine: new CopilotMind(ROUTINE_MODEL, t) }
}

