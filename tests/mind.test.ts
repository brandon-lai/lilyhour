import assert from "node:assert/strict"
import test from "node:test"
import { CopilotMind, words, type AskRequest, type Transport } from "../lib/mind/copilot"
import { FRESH } from "../lib/mind/needs"
import type { CanvasNote, DaySummary, Perception, StepBackNote, ViewNote } from "../lib/mind/types"

// Anthropic's structured outputs (behind Copilot) answer 400 to these; the prompt gate's first run
// failed 22 of 23 calls on them. Bounds may only reach the model as words.
const REFUSED = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems"]

function refused(s: unknown, path: string, out: string[]) {
  if (!s || typeof s !== "object") return
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if (k === "properties") {
      for (const [name, p] of Object.entries(v as Record<string, unknown>)) refused(p, `${path}.${name}`, out)
      continue
    }
    if (REFUSED.includes(k) || (k === "minItems" && v !== 0 && v !== 1)) out.push(`${path} ${k}`)
    if (Array.isArray(v)) v.forEach((x, i) => refused(x, `${path}.${k}[${i}]`, out))
    else if (v && typeof v === "object") refused(v, `${path}.${k}`, out)
  }
}

const canvas: CanvasNote = {
  id: 3,
  title: "The bridge, grey morning",
  motif: "bridge",
  series: "bridge:grey",
  light: { family: "grey", band: "early" },
  status: "in_progress",
  sittings: 2,
  minutes: 140,
  coverage: 0.8,
  error: 0.04,
  matches: true,
  after: "the grey light on the planks",
}

const p = {
  at: "2026-12-03T09:00:00.000Z",
  day: "2026-12-03",
  minute: 600,
  worldDate: "3 December 1903",
  clock: "10:00",
  place: "water-garden",
  weather: { time: "2026-12-03T09:00:00.000Z", temp: 6, humidity: 90, precip: 0, snowfall: 0, code: 3, cloud: 100, cloudLow: 90, visibility: 9000, wind: 8, windDir: 240 },
  sky: "overcast",
  weatherLine: "6°C, overcast, a light breeze",
  band: "early",
  family: "grey",
  daylight: true,
  sunrise: 520,
  sunset: 1015,
  seasonWords: ["the willows bare"],
  events: [],
  needs: { ...FRESH },
  feelings: ["rested"],
  mood: "steady",
  canvases: [canvas],
  memories: [],
  beliefs: [],
  paintedToday: 0,
  wroteToday: false,
  paintedDaysRunning: 1,
  recent: [],
  creditsLeft: 20,
} as unknown as Perception

const view: ViewNote = { motif: "bridge", brightness: 0.5, warmth: 0, contrast: 0.3, mist: 0.1, glare: 0, ripple: 0.2, shadowHue: "blue", words: "the bridge in a grey light" }
const step: StepBackNote = { canvas, coverage: 0.8, error: 0.04, before: 0.042, minutesThisSitting: 40, intendedMinutes: 90, planDone: true, lightMatches: true, stepBacks: 1 }
const day: DaySummary = { day: p.day, worldDate: p.worldDate, weatherLines: [p.weatherLine], memories: [], sittings: [], finished: [], abandoned: [], destroyed: [], needs: p.needs, beliefs: [], history: [] }

test("every schema the Copilot mind sends is one the API takes", async () => {
  const sent: { method: string; schema: Record<string, unknown> }[] = []
  let method = ""
  const t: Transport = {
    async ask(r: AskRequest) {
      sent.push({ method, schema: r.schema })
      throw new Error("captured")
    },
  }
  const mind = new CopilotMind("test-model", t)
  const calls: [string, () => Promise<unknown>][] = [
    ["plan", () => mind.plan(p)],
    ["decide", () => mind.decide(p)],
    ["intend", () => mind.intend(p, "bridge", view)],
    ["judge", () => mind.judge(p, step)],
    ["reflect", () => mind.reflect(p, day)],
    ["write", () => mind.write(p, day)],
  ]
  for (const [m, call] of calls) {
    method = m
    await assert.rejects(call, /captured/)
  }
  assert.equal(sent.length, calls.length)
  const bad: string[] = []
  for (const s of sent) refused(s.schema, s.method, bad)
  assert.deepEqual(bad, [])
  // the bounds still reach the model, as words
  const intend = sent.find((s) => s.method === "intend")!.schema as { properties: Record<string, { description?: string }> }
  assert.equal(intend.properties.warmth.description, "from -1 to 1")
  assert.equal(intend.properties.palette.description, "at least 3 items, at most 8 items")
})

test("a note keeps his words and drops the JSON debris the model leaves after them", () => {
  // as answered in prompt gate run 2 and the first Copilot sim day
  assert.equal(words("Look again when the pearl-grey comes back.}", 240), "Look again when the pearl-grey comes back.")
  assert.equal(words("Look again when that effect returns.2", 240), "Look again when that effect returns.")
  assert.equal(words("Leave it be }", 240), "Leave it be")
  // what is his stays
  assert.equal(words('He said "enough."', 240), 'He said "enough."')
  assert.equal(words("Total 307 minutes", 240), "Total 307 minutes")
  assert.equal(words("Up at 6.", 240), "Up at 6.")
})
