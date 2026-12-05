// The local runner: the world on a sim clock, over real Giverny weather from Open-Meteo's history.
// Local only: it refuses a DATABASE_URL that is not on this machine, and production never runs a
// sim clock. Resumable: the world row holds how far it got, so after a sleep or a crash the same
// command carries on from there.
//
//   npx tsx scripts/sim/run.ts --db lilyhour_sim --from 2026-11-28T05:00:00Z --until 2026-12-05T15:00:00Z [--reset] [--mind copilot]
//
// Each tick's numbers go to .data/<db>/ticks.jsonl and its log lines to .data/<db>/run.log.
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import postgres from "postgres"
import { addDays, local } from "../../lib/world/clock"
import { fetchOpenMeteo, type WeatherHour } from "../../lib/world/weather"

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : dflt
}
const flag = (name: string) => process.argv.includes(`--${name}`)

const MIN = 60000

async function main() {
  const dbName = arg("db", "lilyhour_sim")!
  const url = process.env.DATABASE_URL ?? `postgres://localhost:5432/${dbName}`
  const host = new URL(url).hostname
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) throw new Error(`the sim clock runs on a local database only, not ${host}`)
  process.env.DATABASE_URL = url
  if (arg("mind")) process.env.LILYHOUR_MIND = arg("mind")
  const out = join(".data", dbName)
  mkdirSync(out, { recursive: true })
  const logFile = join(out, "run.log")
  const tickFile = join(out, "ticks.jsonl")

  if (flag("reset")) {
    execFileSync("dropdb", ["--if-exists", dbName])
    execFileSync("createdb", [dbName])
    execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", dbName, "-c", "do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$"])
    execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", dbName, "-f", "supabase/migrations/20261205000000_init.sql"])
    writeFileSync(logFile, "")
    writeFileSync(tickFile, "")
    console.log(`reset ${dbName}`)
  }

  // dynamic imports so the env above is in place before the modules read it
  const { tick } = await import("../../lib/sim/tick")
  const { cacheWeather, loadWorld } = await import("../../lib/sim/store")
  const sql = postgres(url, { prepare: false, max: 3, onnotice: () => {} })

  const w = await loadWorld(sql)
  const from = w ? new Date(w.sim_at) : new Date(arg("from") ?? Date.now() - 7 * 86400000)
  const until = new Date(arg("until") ?? Date.now())
  if (until.getTime() > Date.now()) throw new Error("the sim clock may not run ahead of the real one")

  // the weather, from Open-Meteo's record of those days (cached on disk, so a rerun needs no network)
  const d0 = addDays(local(new Date(from.getTime() - 4 * 86400000)).day, 0)
  const d1 = addDays(local(until).day, 1)
  const wfile = join(".data", `weather_${d0}_${d1}.json`)
  let hours: WeatherHour[]
  if (existsSync(wfile)) hours = JSON.parse(readFileSync(wfile, "utf8"))
  else {
    hours = await fetchOpenMeteo(d0, d1, 20000)
    writeFileSync(wfile, JSON.stringify(hours))
  }
  // only the hours up to the sim's end: what the forecast says of later hours never gets in
  await cacheWeather(sql as never, hours.filter((h) => Date.parse(h.time) <= until.getTime()))
  console.log(`weather: ${hours.length} hours ${d0}..${d1}; running ${from.toISOString()} -> ${until.toISOString()} (${process.env.LILYHOUR_MIND ?? "simple"} mind)`)

  let now = from
  let n = 0
  const t0 = Date.now()
  while (now.getTime() <= until.getTime()) {
    const cpu0 = process.cpuUsage()
    const r = await tick(sql as never, {
      now,
      kind: "rehearsal",
      refreshWeather: false,
      log: (line) => appendFileSync(logFile, `${line}\n`),
    })
    const cpu = process.cpuUsage(cpu0)
    n++
    appendFileSync(tickFile, `${JSON.stringify({ n, now: now.toISOString(), ...r, cpuMs: Math.round((cpu.user + cpu.system) / 1000) })}\n`)
    if (!r.ok && !r.busy) console.log(`tick ${n} at ${now.toISOString()} failed: ${r.error}`)
    if (n % 25 === 0) console.log(`${n} ticks, sim ${r.simTo ?? now.toISOString()}, ${Math.round((Date.now() - t0) / 1000)} s`)
    // as in production: behind, the cron's next minute; otherwise (and after an error) when the world asked
    const next = (r.ok && r.behind) || !r.next ? new Date(now.getTime() + MIN) : new Date(r.next)
    if (next.getTime() > until.getTime() && now.getTime() >= until.getTime()) break
    now = next.getTime() > until.getTime() ? until : next
    if (flag("once")) break
  }
  console.log(`done: ${n} ticks in ${Math.round((Date.now() - t0) / 1000)} s`)
  await sql.end()
  if (process.env.LILYHOUR_MIND === "copilot") {
    const { closeCopilot } = await import("../../lib/mind/copilot-sdk")
    await closeCopilot()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
