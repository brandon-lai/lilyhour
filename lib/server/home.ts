// Everything the archive's front page shows, read in one go.
import { db, hasDatabase } from "../sim/db"
import { days, paintings, shelf, type DayEntry, type PaintingCard, type Shelf } from "./archive"
import { now, type Now } from "./now"

export interface Home {
  paintings: PaintingCard[]
  shelf: Shelf
  days: DayEntry[]
  now: Now | null
}

export type HomeResult = { ok: true; home: Home } | { ok: false; reason: "no-database" | "unreachable" }

export async function loadHome(dayLimit = 14): Promise<HomeResult> {
  if (!hasDatabase) return { ok: false, reason: "no-database" }
  try {
    const sql = db()
    const [p, s, d, n] = await Promise.all([paintings(sql), shelf(sql), days(sql, dayLimit), now(sql)])
    return { ok: true, home: { paintings: p, shelf: s, days: d, now: n } }
  } catch (e) {
    console.error("home: could not read the world", e)
    return { ok: false, reason: "unreachable" }
  }
}

/**
 * The hang: newest first, but a series stays together, in the order he began its canvases, so a
 * run of the same motif in the same light reads as a run ("Lilies, November mist, 2 of 3").
 */
export function hang(ps: PaintingCard[]): PaintingCard[] {
  const latest = new Map<string, string>()
  for (const p of ps) if (!latest.has(p.seriesKey) || p.endedAt > latest.get(p.seriesKey)!) latest.set(p.seriesKey, p.endedAt)
  return [...ps].sort((a, b) => {
    if (a.seriesKey !== b.seriesKey) return latest.get(b.seriesKey)!.localeCompare(latest.get(a.seriesKey)!) || a.seriesKey.localeCompare(b.seriesKey)
    return a.n - b.n
  })
}
