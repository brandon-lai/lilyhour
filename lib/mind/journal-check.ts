// Nightly checks on his journal (the PRD's memory risk: "regular automated checks on his journal,
// flagging drift into nonsense"). They flag; they never edit or delete what he wrote.
import { CORE_HASH } from "./identity"

export interface JournalFlag {
  kind: "anachronism" | "repetition" | "gibberish" | "length" | "beliefs" | "identity" | "core"
  detail: string
}

/**
 * Words a man in 1903 would not write. Monet owned a motor car from 1901, so "car" and "motor"
 * are not here, and painters' words of the time ("render", "model", "plastic") are allowed.
 */
const ANACHRONISMS = [
  "computer", "software", "internet", "online", "website", "pixel", "pixels", "digital", "algorithm",
  "acrylic", "television", "radio", "airplane", "smartphone", "email", "video", "photoshop",
  "simulation", "simulated", "lilyhour", "copilot", "artificial intelligence", "ai", "chatbot", "prompt",
]

/** Things the fixed core says he never did: black on the palette, painting from photographs. */
const CONTRADICTIONS: [RegExp, string][] = [
  [/\b(ivory|lamp|bone|peach)\s+black\b/i, "black pigment"],
  [/\bblack\s+(paint|pigment)\b/i, "black pigment"],
  [/\b(from|after|off)\s+(a|the|my)?\s*photograph/i, "painting from a photograph"],
  [/\bI am (not )?Claude Monet\b/i, "speaking about his own identity"],
]

function words(s: string): string[] {
  return s.toLowerCase().match(/[a-zà-ÿ']+/g) ?? []
}

function trigrams(s: string): Set<string> {
  const w = words(s)
  const out = new Set<string>()
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`)
  return out
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

export interface JournalInput {
  /** tonight's entry and reflection */
  text: string
  /** entries of the seven days before */
  earlier: string[]
  beliefCount: number
  /** the core hash stored when he went live */
  coreHash: string
}

export function checkJournal(j: JournalInput): JournalFlag[] {
  const flags: JournalFlag[] = []
  const w = words(j.text)
  const lower = ` ${w.join(" ")} `
  for (const a of ANACHRONISMS) if (lower.includes(` ${a} `)) flags.push({ kind: "anachronism", detail: a })
  for (const [re, what] of CONTRADICTIONS) if (re.test(j.text)) flags.push({ kind: "identity", detail: what })
  const t = trigrams(j.text)
  let worst = 0
  for (const e of j.earlier) worst = Math.max(worst, jaccard(t, trigrams(e)))
  if (worst > 0.6) flags.push({ kind: "repetition", detail: `trigram overlap ${worst.toFixed(2)} with an entry of the last seven days` })
  if (j.text.length < 20) flags.push({ kind: "length", detail: `${j.text.length} characters` })
  if (j.text.length > 2400) flags.push({ kind: "length", detail: `${j.text.length} characters` })
  const letters = (j.text.match(/[a-zA-Zà-ÿÀ-Ÿ]/g) ?? []).length
  const avg = w.length ? w.reduce((a, b) => a + b.length, 0) / w.length : 0
  if (j.text.length >= 20 && (letters / j.text.length < 0.6 || avg < 2.5 || avg > 9)) flags.push({ kind: "gibberish", detail: `letters ${(letters / j.text.length).toFixed(2)}, mean word ${avg.toFixed(1)}` })
  // the same word over and over
  const counts = new Map<string, number>()
  for (const x of w) if (x.length > 3) counts.set(x, (counts.get(x) ?? 0) + 1)
  const top = Math.max(0, ...counts.values())
  if (w.length >= 30 && top / w.length > 0.15) flags.push({ kind: "gibberish", detail: `one word is ${Math.round((100 * top) / w.length)}% of the entry` })
  if (j.beliefCount > 40) flags.push({ kind: "beliefs", detail: `${j.beliefCount} beliefs held` })
  if (j.coreHash !== CORE_HASH) flags.push({ kind: "core", detail: `identity core changed: ${j.coreHash} -> ${CORE_HASH}` })
  return flags
}
