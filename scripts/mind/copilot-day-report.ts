// Writes docs/mind/copilot-day.md from a local sim database in which one day ran on the Copilot mind.
//
//   npx tsx scripts/mind/copilot-day-report.ts --db lilyhour_cp --day 2026-12-03
import { readFileSync, writeFileSync } from "node:fs"
import postgres from "postgres"

function arg(name: string, dflt: string): string {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : dflt
}

async function main() {
  const db = arg("db", "lilyhour_cp")
  const day = arg("day", "2026-12-03")
  const sql = postgres(`postgres://localhost:5432/${db}`, { prepare: false, max: 1, onnotice: () => {} })
  const [d] = await sql`select plan, plan_mind, reflection, reflection_mind, journal, journal_mind, credits from public.days where day = ${day}`
  const [t] = await sql`
    select count(*)::int n, count(*) filter (where error is not null)::int errors, coalesce(sum(credits), 0)::float credits,
      round(sum(wall_ms) / 1000.0)::int wall
    from public.ticks where mind = 'copilot'`
  const mems = await sql`
    select to_char(at at time zone 'Europe/Paris', 'HH24:MI') hm, kind, mind, text
    from public.memories where day = ${day} order by at, id`
  const beliefs = await sql`select key, text, strength from public.beliefs where mind like 'copilot%' order by id`
  const checks = await sql`select day::text as day, ok, flags from public.journal_checks order by day`
  await sql.end()

  const plan = typeof d.plan === "string" ? d.plan : (d.plan as { text?: string })?.text ?? ""
  const steps = readFileSync(`.data/${db}/run.log`, "utf8")
    .split("\n")
    .filter((l) => l.startsWith(day) && l.includes(" step back "))
    .map((l) => {
      const m = l.match(/^\S+ (\d\d:\d\d) step back (.+?): cov ([\d.]+) err ([\d.]+) \(([-+\d.]+)\) -> (\w+) \(([^)]+)\) (.*)$/)
      return m ? `- ${m[1]}, *${m[2]}*, verdict **${m[6]}**: “${m[8]}”` : `- ${l}`
    })
  const cores = [...new Set(checks.map((c) => (c.flags as { core?: string }).core))]
  const byMind = new Map<string, number>()
  for (const m of mems) byMind.set(m.mind as string, (byMind.get(m.mind as string) ?? 0) + 1)

  const md = `# One sim day on the Copilot mind

Run on Brandon's Mac with the Copilot SDK's default auth (his own signed-in use) on 5 December 2026. The world ran on the sim clock over Open-Meteo's record of Giverny's weather: the simple mind from 30 November 06:00 to ${day} 04:00 (Giverny time), to give him canvases, memories and beliefs to carry, then the Copilot mind for the whole of ${day}, 04:00 to 24:00. Local database \`${db}\`. This file is written by scripts/mind/copilot-day-report.ts.

\`\`\`
npx tsx scripts/sim/run.ts --db ${db} --from 2026-11-30T05:00:00Z --until ${day}T03:00:00Z --reset
npx tsx scripts/sim/run.ts --db ${db} --until ${day}T23:00:00Z --mind copilot
\`\`\`

## Numbers

- ${t.n} ticks on the Copilot mind, ${t.errors} errors, ${t.wall} s of wall time.
- **${(t.credits as number).toFixed(3)} AI Credits** for the day ($${((t.credits as number) / 100).toFixed(3)}). claude-sonnet-5.5 made the morning plan, the step-back judgements, the night's reflection and its belief; claude-haiku-5.5 made the routine decisions and the evening journal.
- Provenance as stored: plan by ${d.plan_mind}, reflection by ${d.reflection_mind}, journal by ${d.journal_mind}. Memories of the day by mind: ${[...byMind].map(([k, v]) => `${k} ${v}`).join(", ")}. The days before carry \`simple\`.
- The identity core's hash at every night's check: ${cores.join(", ")} (${cores.length === 1 ? "unchanged" : "CHANGED"}). Journal checks: ${checks.map((c) => `${c.day} ${c.ok ? "ok" : "flagged"}`).join(", ")}.
- He began no new canvas that day. He went back to three canvases whose light returned, and stopped each when the light left it or the rain came.

**Projection.** A grey December day with eight hours of light cost ${(t.credits as number).toFixed(1)} credits. Step-back judgements are the dearest call (about 0.75 credits each) and scale with hours at the easel, so a long June day could reach 20 to 30. The daily cap of 20 credits hands the rest of such a day to the simple mind, so the ceiling is 20 credits a day, about 620 a month ($6.20). Expected: about 8 to 15 a day, 250 to 450 a month.

## What he thought

**Plan (${d.plan_mind}).** ${plan}

**Step-backs, as the model wrote them** (before the fix below):

${steps.join("\n")}

**Journal (${d.journal_mind}).** ${d.journal}

**Reflection (${d.reflection_mind}).** ${d.reflection}

**Beliefs the Copilot mind formed or revised:**

${beliefs.map((b) => `- \`${b.key}\` (strength ${b.strength}): “${b.text}”`).join("\n")}

## Every memory of the day (Giverny time, kind, mind)

${mems.map((m) => `- ${m.hm} ${m.kind}, ${m.mind}: ${String(m.text).replace(/\n/g, " ")}`).join("\n")}

## What it showed, and what changed

- **Debris after his words.** Three of four judge notes in prompt gate run 2, and two of four here, ended in a stray \`}\` or digit after the last full stop (“…when the pearl returns.}”). Under structured output the model sometimes closes the JSON inside the string. \`words()\` in lib/mind/copilot.ts now drops digits and brackets after a sentence's final punctuation and keeps a closing quote; tests/mind.test.ts covers it. The texts above are quoted as the model wrote them.
- **A number in his voice.** One judge note quoted the error metric (“The canvas is close, 0.024”). The judge prompt now says his words never use those numbers. Prompt gate run 3 re-checks the changed prompt under the same, unchanged rules.
- **Repetition while waiting.** Before the light, in the rain and after dark, haiku chose “look over the canvases in the studio” several times running. The world allows it and it is harmless. It is noted, not forced away.
`
  writeFileSync("docs/mind/copilot-day.md", md)
  console.log(`docs/mind/copilot-day.md: ${mems.length} memories, ${steps.length} step-backs, ${(t.credits as number).toFixed(3)} credits`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
