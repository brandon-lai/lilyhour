// Score one round of the blind test against the pre-registered rules (docs/blind-test/PREREGISTRATION.md).
//
//   npx tsx scripts/blind-test/score.ts <round-dir>
//
// <round-dir> holds key.json and answers/<judge>-q1.md (and optionally <judge>-q2.md): each
// judge's replies, verbatim. Writes <round-dir>/results.json and prints a summary.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"

type Kind = "engine" | "filter" | "museum"
const KINDS: Kind[] = ["engine", "filter", "museum"]

// the pre-registered thresholds
const ENGINE_MIN = 0.75
const ENGINE_OVER_FILTER = 0.4
const MUSEUM_MIN = 0.8
const MUSEUM_OVER_FILTER = 0.3

/** Q1 replies: one line per image, "NN: yes|no — why". Anything not clearly yes counts as no. */
export function parseQ1(text: string, n: number): { answers: Record<number, { yes: boolean; clear: boolean; line: string }> } {
  const answers: Record<number, { yes: boolean; clear: boolean; line: string }> = {}
  for (const raw of text.split("\n")) {
    const line = raw.replace(/[*_`#>|]/g, " ").trim()
    const m = line.match(/^(?:image\s*)?0?(\d{1,2})(?:\.jpg)?\s*[:.)\-–—]?\s*(yes|no)\b/i)
    if (!m) continue
    const k = Number(m[1])
    if (k < 1 || k > n || answers[k]) continue
    answers[k] = { yes: m[2].toLowerCase() === "yes", clear: true, line: raw.trim() }
  }
  for (let k = 1; k <= n; k++) if (!answers[k]) answers[k] = { yes: false, clear: false, line: "" }
  return { answers }
}

/** Q2 replies: the first line naming at least twelve image numbers is the pick. */
export function parseQ2(text: string, n: number): number[] | null {
  for (const raw of text.split("\n")) {
    const nums = [...raw.replace(/\.jpg/g, "").matchAll(/\b0?(\d{1,2})\b/g)].map((m) => Number(m[1])).filter((k) => k >= 1 && k <= n)
    const uniq = [...new Set(nums)]
    if (uniq.length >= 12) return uniq.slice(0, 12)
  }
  return null
}

function main() {
  const dir = process.argv[2]
  const key = JSON.parse(readFileSync(path.join(dir, "key.json"), "utf8")) as { items: { image: string; kind: Kind; source: string }[] }
  const n = key.items.length
  const kindOf = (k: number) => key.items[k - 1].kind
  const judges = readdirSync(path.join(dir, "answers")).filter((f) => f.endsWith("-q1.md")).map((f) => f.replace(/-q1\.md$/, "")).sort()
  const perJudge: Record<string, unknown>[] = []
  const yes: Record<Kind, number> = { engine: 0, filter: 0, museum: 0 }
  const total: Record<Kind, number> = { engine: 0, filter: 0, museum: 0 }
  const picked: Record<Kind, number> = { engine: 0, filter: 0, museum: 0 }
  const pickTotal: Record<Kind, number> = { engine: 0, filter: 0, museum: 0 }
  const perImage: Record<string, { kind: Kind; source: string; yes: number; judged: number; pickedAsComputer: number }> = {}
  for (const it of key.items) perImage[it.image] = { kind: it.kind, source: it.source, yes: 0, judged: 0, pickedAsComputer: 0 }
  for (const j of judges) {
    const { answers } = parseQ1(readFileSync(path.join(dir, "answers", `${j}-q1.md`), "utf8"), n)
    const jy: Record<Kind, number> = { engine: 0, filter: 0, museum: 0 }
    let unclear = 0
    for (let k = 1; k <= n; k++) {
      const kind = kindOf(k)
      total[kind]++
      perImage[key.items[k - 1].image].judged++
      if (!answers[k].clear) unclear++
      if (answers[k].yes) {
        yes[kind]++
        jy[kind]++
        perImage[key.items[k - 1].image].yes++
      }
    }
    let q2: number[] | null = null
    const q2file = path.join(dir, "answers", `${j}-q2.md`)
    if (existsSync(q2file)) {
      q2 = parseQ2(readFileSync(q2file, "utf8"), n)
      if (q2) {
        for (let k = 1; k <= n; k++) pickTotal[kindOf(k)]++
        for (const k of q2) {
          picked[kindOf(k)]++
          perImage[key.items[k - 1].image].pickedAsComputer++
        }
      }
    }
    const count = (kind: Kind) => key.items.filter((it) => it.kind === kind).length
    perJudge.push({
      judge: j,
      unclear,
      yesRate: Object.fromEntries(KINDS.map((kind) => [kind, jy[kind] / count(kind)])),
      q2Picks: q2,
      q2PickedAsComputer: q2 ? Object.fromEntries(KINDS.map((kind) => [kind, q2.filter((k) => kindOf(k) === kind).length / count(kind)])) : null,
    })
  }
  const rate = Object.fromEntries(KINDS.map((k) => [k, total[k] ? yes[k] / total[k] : 0])) as Record<Kind, number>
  const pickRate = Object.fromEntries(KINDS.map((k) => [k, pickTotal[k] ? picked[k] / pickTotal[k] : null]))
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  const valid = rate.museum >= MUSEUM_MIN && r3(rate.museum - rate.filter) >= MUSEUM_OVER_FILTER
  const pass = valid && rate.engine >= ENGINE_MIN && r3(rate.engine - rate.filter) >= ENGINE_OVER_FILTER
  const results = {
    judges: judges.length,
    yesRate: rate,
    q2PickedAsComputer: pickRate,
    checks: {
      validity: { museumYes: `${r3(rate.museum)} >= ${MUSEUM_MIN}`, museumOverFilter: `${r3(rate.museum - rate.filter)} >= ${MUSEUM_OVER_FILTER}`, valid },
      gate: { engineYes: `${r3(rate.engine)} >= ${ENGINE_MIN}`, engineOverFilter: `${r3(rate.engine - rate.filter)} >= ${ENGINE_OVER_FILTER}`, pass },
    },
    verdict: !valid ? "invalid" : pass ? "pass" : "fail",
    perJudge,
    perImage,
  }
  writeFileSync(path.join(dir, "results.json"), JSON.stringify(results, null, 2) + "\n")
  console.log(JSON.stringify({ verdict: results.verdict, yesRate: rate, q2PickedAsComputer: pickRate, judges: judges.length }, null, 1))
}

if (process.argv[1]?.endsWith("score.ts")) main()
