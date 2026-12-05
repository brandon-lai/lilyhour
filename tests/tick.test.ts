// The tick's failure paths, against a real local Postgres (skipped when none is running): an
// overlapping tick leaves the world alone, missed ticks catch up, an Open-Meteo failure falls back
// to the seasonal model, the credit cap slows him and never stops him, and a step that keeps
// failing is stepped round rather than holding him still (and the health check says so meanwhile).
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import postgres from "postgres"
import { DAILY_CREDIT_CAP, type MindSet } from "../lib/mind"
import { canPaintNow, SimpleMind } from "../lib/mind/simple"
import type { Mind } from "../lib/mind/types"
import { local } from "../lib/world/clock"
import { MOTIFS } from "../lib/world/garden"
import { health } from "../lib/server/health"
import { loadWorld, releaseLease, takeLease } from "../lib/sim/store"
import { tick, type TickOptions } from "../lib/sim/tick"
import type { Sql } from "../lib/sim/db"

const DB = "lilyhour_test"
const H = 3600000
let up = false
try {
  execFileSync("pg_isready", ["-q"])
  up = true
} catch {
  up = false
}
const skip = up ? false : "no local Postgres"
let sql: Sql

before(async () => {
  if (!up) return
  execFileSync("dropdb", ["--if-exists", DB])
  execFileSync("createdb", [DB])
  execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-c", "do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$"])
  execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", "supabase/migrations/20261205000000_init.sql"])
  sql = postgres(`postgres://localhost:5432/${DB}`, { prepare: false, max: 3, onnotice: () => {} }) as unknown as Sql
})

after(async () => {
  if (!up) return
  await (sql as unknown as postgres.Sql).end()
  execFileSync("dropdb", ["--if-exists", DB])
})

const quiet = () => {}
const opts = (now: Date, more: Partial<TickOptions> = {}): TickOptions => ({ now, kind: "rehearsal", refreshWeather: false, log: quiet, ...more })
const simAt = async () => (await loadWorld(sql))!.sim_at.getTime()

test("an overlapping tick finds the world leased and leaves it alone", { skip }, async () => {
  // before dawn in Giverny, so the hours that follow hold a waking, a plan and a working day
  const t0 = new Date("2026-12-01T03:30:00Z")
  const first = await tick(sql, opts(t0))
  assert.equal(first.ok, true)
  const before = await simAt()

  const other = randomUUID()
  assert.ok(await takeLease(sql, other, 150))
  const r = await tick(sql, opts(new Date(t0.getTime() + 2 * H)))
  assert.equal(r.busy, true)
  assert.equal(r.steps, 0)
  assert.equal(await simAt(), before, "the busy tick moved the world")
  await releaseLease(sql, other, t0)

  // two at once: exactly one runs
  const later = new Date(t0.getTime() + 3 * H)
  const both = await Promise.all([tick(sql, opts(later)), tick(sql, opts(later))])
  assert.equal(both.filter((x) => x.busy).length, 1)
  assert.equal(both.filter((x) => !x.busy && x.ok).length, 1)
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from public.ticks where busy`
  assert.equal(n, 2, "each busy tick is in the log")
})

test("missed ticks catch up: the world steps from where it stopped to now", { skip }, async () => {
  const from = await simAt()
  const now = new Date(from + 7 * H)
  // a tick cut short leaves him behind and asks to be called again at once
  const short = await tick(sql, opts(now, { wallMs: 0 }))
  assert.equal(short.ok, true)
  assert.equal(short.behind, true)
  assert.equal(short.next, now.toISOString())
  let r = short
  let steps = 0
  for (let i = 0; i < 40 && r.behind; i++) {
    r = await tick(sql, opts(now))
    steps += r.steps
  }
  assert.equal(r.ok, true)
  assert.equal(r.behind, false)
  assert.ok(steps > 5, `only ${steps} steps in seven hours of his day`)
  assert.ok(now.getTime() - (await simAt()) < 60000, "the world did not reach now")
})

test("an Open-Meteo failure falls back to the seasonal model, and he goes on", { skip }, async () => {
  await sql`delete from public.weather`
  for (const fetcher of [
    (async () => {
      throw new TypeError("fetch failed")
    }) as typeof fetch,
    (async () => new Response("upstream down", { status: 502 })) as typeof fetch,
  ]) {
    const from = await simAt()
    const now = new Date(from + 2 * H)
    const r = await tick(sql, opts(now, { refreshWeather: true, fetcher }))
    assert.equal(r.ok, true, r.error)
    assert.match(r.weather ?? "", /^seasonal \(open-meteo failed: /)
    assert.ok((await simAt()) > from, "the world stopped")
  }
})

test("the daily credit cap slows his ticks and never stops him", { skip }, async () => {
  const was = process.env.LILYHOUR_MIND
  process.env.LILYHOUR_MIND = "copilot"
  try {
    const w = (await loadWorld(sql))!
    const now = new Date(w.sim_at.getTime() + 3 * H)
    w.state.credits = { day: local(now).day, spent: DAILY_CREDIT_CAP, calls: 40 }
    await sql`update public.world set state = ${sql.json(w.state as never)} where id = 1`
    const r = await tick(sql, opts(now))
    assert.equal(r.ok, true, r.error)
    assert.equal(r.mind, "simple (credit cap)")
    assert.ok(r.steps > 0, "he stopped")
    assert.ok(now.getTime() - (await simAt()) < 60000, "his time slowed: it must not")
    // the next tick is never sooner than two minutes away (one, uncapped)
    assert.ok(new Date(r.next!).getTime() - now.getTime() >= 2 * 60000)
  } finally {
    if (was === undefined) delete process.env.LILYHOUR_MIND
    else process.env.LILYHOUR_MIND = was
  }
})

test("a step that fails three ticks running is stepped round, not left to hold him", { skip }, async () => {
  const broken = new Proxy({} as Mind, {
    get: (_t, k) => (k === "name" ? "simple" : k === "spent" ? () => 0 : async () => Promise.reject(new Error("a broken mind"))),
  })
  const bad: MindSet = { strong: broken, routine: broken, simple: broken as unknown as SimpleMind, label: "broken", capped: false }
  // wake him into a day that needs decisions
  const from = await simAt()
  const now = new Date(from + 30 * H)
  let failed = 0
  for (let i = 0; i < 8; i++) {
    const r = await tick(sql, opts(now, { minds: bad }))
    if (!r.ok) failed++
    // a failed tick leaves the world where its last good step put it, and is retried in five minutes
    if (!r.ok) assert.equal(new Date(r.next!).getTime() - now.getTime(), 5 * 60000)
    const [rec] = await sql`select 1 from public.ticks where status = 'recovered'`
    if (rec) break
  }
  assert.ok(failed >= 3, `only ${failed} failed ticks`)
  const [rec] = await sql<{ error: string }[]>`select error from public.ticks where status = 'recovered' order by id desc limit 1`
  assert.ok(rec, "no recovery after three failures")
  // every retry is scheduled five minutes ahead, so the world is never overdue: the health check
  // must still say he is not running (the recovery row is not a good tick)
  let h = await health(sql, now)
  assert.ok(h.failedInARow >= 3, `failedInARow ${h.failedInARow}`)
  assert.equal(h.ok, false)
  // with a working mind again, he carries on to now
  let r = await tick(sql, opts(now))
  for (let i = 0; i < 40 && r.behind; i++) r = await tick(sql, opts(now))
  assert.equal(r.ok, true, r.error)
  assert.ok(now.getTime() - (await simAt()) < 60000)
  h = await health(sql, now)
  assert.equal(h.failedInARow, 0)
  assert.equal(h.ok, true)
})

test("when he gives a canvas up or destroys one, the world carries it out", { skip }, async () => {
  // These choices are scripted, in a scratch database, only to prove the two verbs work. In his own
  // world nothing chooses them for him (in 21 rehearsal days and his first live day he chose neither).
  const simple = new SimpleMind()
  const chooser: Mind = {
    name: "simple",
    plan: (p) => simple.plan(p),
    intend: (p, motif, view) => simple.intend(p, motif, view),
    reflect: (p, d) => simple.reflect(p, d),
    write: (p, d) => simple.write(p, d),
    spent: () => 0,
    decide: async (p) => {
      const given = p.canvases.find((c) => c.status === "abandoned")
      if (given) return { verb: "destroy", target: `canvas:${given.id}`, minutes: 15, reason: "Better gone.", mind: "simple" }
      if (canPaintNow(p)) return { verb: "paint", target: `motif:${MOTIFS[0].id}`, minutes: 60, reason: "A new canvas.", mind: "simple" }
      return simple.decide(p)
    },
    judge: async () => ({ verdict: "abandon", words: "It will not come. I am setting it aside.", mind: "simple" }),
  }
  const minds: MindSet = { strong: chooser, routine: chooser, simple, label: "simple", capped: false }
  type Row = { id: number; status: string; image: Buffer | null; log: Buffer | null; ended_day: string | null; strokes: number }
  const rows = () => sql<Row[]>`select c.id, c.status, c.image, c.log, c.ended_day::text, (select count(*)::int from public.canvas_strokes s where s.canvas_id = c.id) as strokes from public.canvases c order by c.id`

  let now = await simAt()
  const start = now
  let given: Row | undefined
  for (let i = 0; i < 96 && !given; i++) {
    now += H
    let r = await tick(sql, opts(new Date(now), { minds }))
    for (let k = 0; k < 20 && r.behind; k++) r = await tick(sql, opts(new Date(now), { minds }))
    assert.equal(r.ok, true, r.error)
    given = (await rows()).find((c) => c.status === "abandoned")
  }
  assert.ok(given, "he never got to the easel in four days")
  // an abandoned canvas keeps its image and its whole stroke log, folded into one
  assert.ok(given.image && given.log && given.ended_day, "the abandoned canvas lost its image or log")
  assert.equal(given.strokes, 0, "stroke chunks were left behind")

  for (let i = 0; i < 24; i++) {
    now += H
    let r = await tick(sql, opts(new Date(now), { minds }))
    for (let k = 0; k < 20 && r.behind; k++) r = await tick(sql, opts(new Date(now), { minds }))
    assert.equal(r.ok, true, r.error)
    if ((await rows()).find((c) => c.id === given!.id)?.status === "destroyed") break
  }
  const gone = (await rows()).find((c) => c.id === given!.id)!
  assert.equal(gone.status, "destroyed")
  // a destroyed canvas keeps its record and nothing else
  assert.equal(gone.image, null)
  assert.equal(gone.log, null)
  assert.ok(gone.ended_day)
  const [m] = await sql<{ n: number }[]>`select count(*)::int as n from public.memories where kind = 'action' and text like 'Destroyed %' and canvas_id = ${given.id}`
  assert.equal(m.n, 1, "he does not remember destroying it")

  // the health check's week counts what he destroyed, and agrees with his own memory of doing it
  await sql`update public.world set live_since = ${new Date(start)}`
  const h = await health(sql, new Date(now))
  await sql`update public.world set live_since = null`
  const [acts] = await sql<{ n: number }[]>`select count(*)::int as n from public.memories where kind = 'action' and text like 'Destroyed %' and at >= ${new Date(start)}`
  assert.ok(h.week, "no week once he is live")
  assert.ok(h.week.destroyed >= 1)
  assert.equal(h.week.destroyed, acts.n)
  assert.ok(h.days.length > 0 && h.days[0].ticks > 0, "no cost for the day he is in")
})
