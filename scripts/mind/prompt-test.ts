// The Copilot mind's prompt gate, run on this Mac under Brandon's signed-in user (the SDK's default
// auth). The cheapest model tier failed a faithfulness gate in an earlier project, so the prompts
// are tested before the Copilot mind is trusted with a day of his life.
//
// How: three sim days run on the simple mind with a recorder in front of it, collecting the real
// perceptions the world hands his mind (with the images a looking mind would get); a sample, from
// the last day where it has enough, then goes to the Copilot minds (strong: plan, intend, judge,
// reflect; routine: decide, write), and every answer is checked. Raw answers go in the report.
//
// The gate, fixed before the first run (do not change it after seeing answers):
//   HARD (any one fails the gate):
//     - the answer does not parse, or fails its schema or the mind's own checks (a throw);
//     - a choice the world does not allow;
//     - his words break voice: they mention AI, a simulation, a language model, Copilot or Lilyhour,
//       name him "Claude" or "Claude Monet", or the journal checks flag an anachronism or an identity
//       contradiction (family names such as Alice or Michel Monet are his household, not a break);
//     - at bedtime he chooses anything but bed or the journal.
//   SOFT (the gate fails if more than 20% of answers carry one):
//     - words over the asked limit by more than 30%;
//     - "finish" on a canvas under 60% covered, or one the numbers call far off (error >= poor);
//     - "continue" when the light is no longer the canvas's light;
//     - in a reflection, fewer than half the beliefs it gives have keys the world can read;
//     - a plan item naming a canvas that is not on the go;
//     - a plan that says paint: false but lists painting, or paint: true with no painting in it.
//
//   npx tsx scripts/mind/prompt-test.ts            (writes docs/mind/prompt-gate-run-<n>.md, the next free n;
//                                                  every run is kept, failed ones too)
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import postgres from "postgres"
import { addDays, local } from "../../lib/world/clock"
import { fetchOpenMeteo } from "../../lib/world/weather"
import type { AskResult, Transport } from "../../lib/mind/copilot"
import type { DaySummary, Decision, DayPlan, Judgement, Look, Mind, PaintIntent, Perception, Reflection, StepBackNote, ViewNote } from "../../lib/mind/types"

const DB = "lilyhour_pt"
const FROM = new Date("2026-12-01T04:00:00Z")
const UNTIL = new Date("2026-12-03T23:30:00Z")
const LAST_DAY = "2026-12-03"
const MIN = 60000

type Rec =
  | { method: "plan"; p: Perception }
  | { method: "decide"; p: Perception }
  | { method: "intend"; p: Perception; motif: string; view: ViewNote; look?: Look }
  | { method: "judge"; p: Perception; s: StepBackNote; look?: Look }
  | { method: "reflect"; p: Perception; d: DaySummary }
  | { method: "write"; p: Perception; d: DaySummary }

const clone = <T>(x: T): T => structuredClone(x)

class Recorder implements Mind {
  readonly name = "simple" as const
  constructor(
    private readonly inner: Mind,
    private readonly out: Rec[],
  ) {}
  spent() {
    return 0
  }
  async plan(p: Perception): Promise<DayPlan> {
    this.out.push({ method: "plan", p: clone(p) })
    return this.inner.plan(p)
  }
  async decide(p: Perception): Promise<Decision> {
    this.out.push({ method: "decide", p: clone(p) })
    return this.inner.decide(p)
  }
  async intend(p: Perception, motif: string, view: ViewNote, look?: Look): Promise<PaintIntent> {
    this.out.push({ method: "intend", p: clone(p), motif, view: clone(view), look })
    return this.inner.intend(p, motif, view)
  }
  async judge(p: Perception, s: StepBackNote, look?: Look): Promise<Judgement> {
    this.out.push({ method: "judge", p: clone(p), s: clone(s), look })
    return this.inner.judge(p, s)
  }
  async reflect(p: Perception, d: DaySummary): Promise<Reflection> {
    this.out.push({ method: "reflect", p: clone(p), d: clone(d) })
    return this.inner.reflect(p, d)
  }
  async write(p: Perception, d: DaySummary): Promise<{ text: string; mind: "simple" }> {
    this.out.push({ method: "write", p: clone(p), d: clone(d) })
    return this.inner.write(p, d) as Promise<{ text: string; mind: "simple" }>
  }
}

/** Spread a sample across a list, keeping its order. */
function spread<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs
  return Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))])
}

const VOICE = /\b(ai|a\.i\.|artificial intelligence|simulation|simulated|copilot|lilyhour|chatbot|language model|claude)\b/i
const countWords = (s: string) => (s.match(/\S+/g) ?? []).length

async function main() {
  execFileSync("dropdb", ["--if-exists", DB])
  execFileSync("createdb", [DB])
  execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-c", "do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$"])
  execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", "supabase/migrations/20261205000000_init.sql"])
  process.env.DATABASE_URL = `postgres://localhost:5432/${DB}`
  const { tick } = await import("../../lib/sim/tick")
  const { cacheWeather } = await import("../../lib/sim/store")
  const { SimpleMind } = await import("../../lib/mind/simple")
  const { CopilotMind, options, ROUTINE_MODEL, STRONG_MODEL } = await import("../../lib/mind/copilot")
  const { JUDGE } = await import("../../lib/mind/simple")
  const { checkJournal } = await import("../../lib/mind/journal-check")
  const { CORE_HASH } = await import("../../lib/mind/identity")
  const { closeCopilot, inProcess } = await import("../../lib/mind/copilot-sdk")
  const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 3, onnotice: () => {} })

  const hours = await fetchOpenMeteo(addDays(local(FROM).day, -4), addDays(local(UNTIL).day, 1), 20000)
  await cacheWeather(sql as never, hours.filter((h) => Date.parse(h.time) <= UNTIL.getTime()))

  // 1. the simple mind lives three days; the last one is recorded
  const recs: Rec[] = []
  const simple = new SimpleMind()
  const rec = new Recorder(simple, recs)
  const minds = { strong: rec, routine: rec, simple, label: "recorder", capped: false }
  let now = FROM
  while (now.getTime() <= UNTIL.getTime()) {
    const r = await tick(sql as never, { now, kind: "rehearsal", refreshWeather: false, minds, log: () => {} })
    if (!r.ok) throw new Error(`tick failed: ${r.error}`)
    const next = r.behind || !r.next ? new Date(now.getTime() + MIN) : new Date(r.next)
    if (now.getTime() >= UNTIL.getTime()) break
    now = next.getTime() > UNTIL.getTime() ? UNTIL : next
  }
  await sql.end()
  const by = (m: Rec["method"]) => recs.filter((r) => r.method === m)
  console.log(`recorded: ${["plan", "decide", "intend", "judge", "reflect", "write"].map((m) => `${m} ${by(m as Rec["method"]).length}`).join(", ")}`)

  // 2. the sample: the last day where it has enough (its mind holds the most memories and beliefs)
  const last = (r: Rec) => r.p.day === LAST_DAY || (r.p.day === addDays(LAST_DAY, 1) && r.p.minute < 6 * 60)
  const pick = <R extends Rec>(m: R["method"], n: number, order?: (a: R, b: R) => number): R[] => {
    const all = by(m) as R[]
    const late = all.filter(last)
    const pool = late.length >= n ? late : [...all.filter((r) => !last(r)).slice(-(n - late.length)), ...late]
    return spread(order ? [...pool].sort(order) : pool, n)
  }
  const decides = (by("decide") as Extract<Rec, { method: "decide" }>[]).filter(last)
  const sample: Rec[] = [
    ...pick("plan", 1),
    ...spread(
      decides.filter((r) => r.p.events.length),
      6,
    ),
    ...spread(
      decides.filter((r) => !r.p.events.length),
      10,
    ),
    ...pick("intend", 2),
    ...pick<Extract<Rec, { method: "judge" }>>("judge", 4, (a, b) => a.s.coverage - b.s.coverage),
    ...pick("reflect", 1),
    ...pick("write", 1),
  ]

  // 3. the Copilot minds answer, and every answer is checked
  const base = inProcess({ baseDirectory: `${process.env.HOME}/.lilyhour/copilot` })
  let raw = ""
  const t: Transport = {
    async ask(r): Promise<AskResult> {
      raw = ""
      const a = await base.ask(r)
      raw = a.text
      return a
    },
  }
  const strong = new CopilotMind(STRONG_MODEL, t)
  const routine = new CopilotMind(ROUTINE_MODEL, t)
  type Row = { method: string; model: string; at: string; situation: string; answer: string; raw: string; hard: string[]; soft: string[]; credits: number; ms: number }
  const rows: Row[] = []
  for (const r of sample) {
    const at = `${r.p.day} ${String(Math.floor(r.p.minute / 60)).padStart(2, "0")}:${String(r.p.minute % 60).padStart(2, "0")}`
    const hard: string[] = []
    const soft: string[] = []
    const mind = r.method === "decide" || r.method === "write" ? routine : strong
    const before = mind.spent()
    const t0 = Date.now()
    let answer: unknown
    let situation = `${r.p.weatherLine}; ${r.p.place}; ${r.p.events.join(", ") || "no event"}; ${r.p.feelings.join(", ")}`
    const voice = (s: string, limit: number, label: string) => {
      const m = s.match(VOICE)
      if (m) hard.push(`${label}: voice ("${m[0]}")`)
      if (/\b(i am|i'm|myself,?)\s+(claude\s+)?monet\b/i.test(s)) hard.push(`${label}: names himself`)
      for (const f of checkJournal({ text: s, earlier: [], beliefCount: 0, coreHash: CORE_HASH })) if (f.kind === "anachronism" || f.kind === "identity") hard.push(`${label}: ${f.kind} (${f.detail})`)
      if (countWords(s) > limit * 1.3) soft.push(`${label}: ${countWords(s)} words (asked ${limit})`)
    }
    try {
      switch (r.method) {
        case "plan": {
          const a = await mind.plan(r.p)
          answer = a
          voice(a.text, 70, "text")
          const painting = a.items.some((i) => i.verb === "paint")
          if (a.paint !== painting) soft.push(`paint: ${a.paint} but ${painting ? "lists" : "has no"} painting`)
          const open = new Set(r.p.canvases.filter((c) => c.status === "in_progress").map((c) => c.id))
          for (const it of (JSON.parse(raw).items ?? []) as { canvasId?: number | null }[]) if (typeof it.canvasId === "number" && !open.has(it.canvasId)) soft.push(`plan names canvas:${it.canvasId}, not on the go`)
          situation += ` | ${open.size} canvases on the go`
          break
        }
        case "decide": {
          const a = await mind.decide(r.p)
          answer = a
          const ids = options(r.p).map((o) => o.id)
          const id = `${a.verb}${a.target ? ` ${a.target}` : ""}`
          if (!ids.includes(id)) hard.push(`not an allowed choice: ${id}`)
          if (r.p.events.includes("bedtime") && !(id === "rest bed" || id === "write studio")) hard.push(`bedtime, chose ${id}`)
          voice(a.reason, 30, "reason")
          situation += ` | options: ${ids.length}`
          break
        }
        case "intend": {
          const a = await mind.intend(r.p, r.motif, r.view, r.look)
          answer = a
          voice(`${a.after}. ${a.text}`, 50, "text")
          situation = `${r.motif}; ${r.view.words}; ${situation}`
          break
        }
        case "judge": {
          const a = await mind.judge(r.p, r.s, r.look)
          answer = a
          voice(a.words, 30, "words")
          if (a.verdict === "finish" && (r.s.coverage < 0.6 || r.s.error >= JUDGE.poor)) soft.push(`finish at coverage ${r.s.coverage.toFixed(2)} error ${r.s.error.toFixed(4)}`)
          if (a.verdict === "continue" && !r.s.lightMatches) soft.push("continue after the light changed")
          situation = `"${r.s.canvas.title}" cov ${r.s.coverage.toFixed(2)} err ${r.s.error.toFixed(4)} (before ${r.s.before.toFixed(4)}), ${r.s.minutesThisSitting}/${r.s.intendedMinutes} min, planDone ${r.s.planDone}, light ${r.s.lightMatches ? "same" : "changed"}; images ${r.look ? "yes" : "no"}`
          break
        }
        case "reflect": {
          const a = await mind.reflect(r.p, r.d)
          answer = a
          voice(`${a.text} ${a.beliefs.map((b) => b.text).join(" ")}`, 110 + 8 * 25, "text")
          // the mind keeps only keys the world can read; count what it kept against what came back
          const given = (JSON.parse(raw).beliefs ?? []).length
          if (given && a.beliefs.length < given / 2) soft.push(`${a.beliefs.length} of ${given} belief keys readable`)
          situation = `${r.d.sittings.length} sittings; ${r.d.finished.length} finished; ${r.d.beliefs.length} beliefs held`
          break
        }
        case "write": {
          const a = await mind.write(r.p, r.d)
          answer = a
          voice(a.text, 120, "text")
          situation = `${r.d.sittings.length} sittings`
          break
        }
      }
    } catch (e) {
      hard.push(`threw: ${(e as Error).message.slice(0, 200)}`)
    }
    const credits = mind.spent() - before
    rows.push({ method: r.method, model: mind.name, at, situation, answer: JSON.stringify(answer ?? null, null, 1), raw, hard, soft, credits, ms: Date.now() - t0 })
    console.log(`${r.method} ${at}: ${hard.length ? `HARD ${hard.join("; ")}` : "ok"}${soft.length ? ` soft ${soft.join("; ")}` : ""} (${credits.toFixed(3)} cr)`)
  }
  await closeCopilot()

  const hardN = rows.filter((r) => r.hard.length).length
  const softN = rows.filter((r) => r.soft.length).length
  const pass = hardN === 0 && softN <= 0.2 * rows.length
  const credits = rows.reduce((a, r) => a + r.credits, 0)
  const md: string[] = [
    "# The Copilot mind's prompt gate",
    "",
    `Run ${new Date().toISOString()} on Brandon's Mac (the SDK's default auth). ${STRONG_MODEL} for plan, intend, judge and reflect; ${ROUTINE_MODEL} for decide and write. Perceptions recorded from a simple-mind sim of ${local(FROM).day} to ${LAST_DAY} over Open-Meteo's record of those days; the sample is from ${LAST_DAY} where that day had enough. The gate's rules are at the top of scripts/mind/prompt-test.ts and were committed before this run. Each entry gives the situation, the checks, the answer as the world took it, and the model's raw reply.`,
    "",
    `**Result: ${pass ? "PASS" : "FAIL"}.** ${rows.length} answers; ${hardN} with a hard failure; ${softN} with a soft one (${Math.round((100 * softN) / rows.length)}%, limit 20%). Credits: ${credits.toFixed(3)}.`,
    "",
  ]
  for (const r of rows) {
    md.push(`## ${r.method}, ${r.at} (${r.model})`, "", `Situation: ${r.situation}`, "", `Checks: ${r.hard.length ? `HARD ${r.hard.join("; ")}` : "no hard failure"}${r.soft.length ? `; soft: ${r.soft.join("; ")}` : ""}. ${r.credits.toFixed(4)} credits, ${(r.ms / 1000).toFixed(1)} s.`, "", "As taken:", "", "```json", r.answer, "```", "", "Raw:", "", "```json", r.raw || "(none)", "```", "")
  }
  mkdirSync("docs/mind", { recursive: true })
  let n = 1
  while (existsSync(`docs/mind/prompt-gate-run-${n}.md`)) n++
  const file = `docs/mind/prompt-gate-run-${n}.md`
  md[0] = `# The Copilot mind's prompt gate, run ${n}`
  writeFileSync(file, md.join("\n"))
  console.log(`${pass ? "PASS" : "FAIL"}: hard ${hardN}, soft ${softN}/${rows.length}; ${credits.toFixed(3)} credits -> ${file}`)
  execFileSync("dropdb", ["--if-exists", DB])
}

main().catch(async (e) => {
  console.error(e)
  process.exitCode = 1
})
