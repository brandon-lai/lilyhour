// Formatting shared by the pages and the player. No server imports: the player bundles it.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const YEAR_SHIFT = 123

function parts(day: string): { y: number; m: number; d: number; dow: number } {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number)
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }
}

/** "Saturday 21 November 2026" */
export function realDay(day: string, weekday = true): string {
  const p = parts(day)
  return `${weekday ? `${WEEKDAYS[p.dow]} ` : ""}${p.d} ${MONTHS[p.m - 1]} ${p.y}`
}

/** "21 November 1903": the same day in his world */
export function hisDay(day: string): string {
  const p = parts(day)
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y - YEAR_SHIFT}`
}

/** "Sat 21 Nov" */
export function shortDay(day: string): string {
  const p = parts(day)
  return `${WEEKDAYS[p.dow].slice(0, 3)} ${p.d} ${MONTHS[p.m - 1].slice(0, 3)}`
}

/** "21 November" */
export function dayMonth(day: string): string {
  const p = parts(day)
  return `${p.d} ${MONTHS[p.m - 1]}`
}

/** Giverny wall-clock time of an instant: "07:40" */
export function givernyClock(at: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at))
}

/** Giverny's calendar day of an instant: "2026-11-21" */
export function givernyDate(at: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(at))
}

/** "5 h 38 min", "40 min", joined by no-break spaces so a figure never wraps away from its unit */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  if (!h) return `${m}\u00a0min`
  return m ? `${h}\u00a0h\u00a0${m}\u00a0min` : `${h}\u00a0h`
}

export function count(n: number): string {
  return new Intl.NumberFormat("en-GB").format(n)
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${n === 1 ? one : many}`
}

/** Days between two calendar days, counting both: 14 Nov to 21 Nov is 8 days. */
export function daysSpanned(from: string, to: string): number {
  const a = parts(from)
  const b = parts(to)
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000) + 1
}

/** Who wrote a line or made a decision, said plainly (the brief: never pass rules off as a model). */
export function mindLabel(mind: string | null | undefined): string {
  if (!mind || mind === "simple") return "the simple mind: rules and chance, no language model"
  if (mind === "world") return "the world's rules"
  if (mind.startsWith("copilot:")) return `${mind.slice(8)}, a language model, through GitHub Copilot`
  return mind
}

export function mindShort(mind: string | null | undefined): string {
  if (!mind || mind === "simple") return "simple mind"
  if (mind === "world") return "world rules"
  if (mind.startsWith("copilot:")) return mind.slice(8)
  return mind
}

const PIGMENTS: Record<string, string> = {
  lead_white: "lead white",
  cadmium_yellow: "cadmium yellow",
  vermilion: "vermilion",
  madder: "deep madder lake",
  cobalt_violet: "cobalt violet",
  ultramarine: "French ultramarine",
  cobalt_blue: "cobalt blue",
  viridian: "viridian",
  emerald_green: "emerald green",
}

export function pigmentName(id: string): string {
  return PIGMENTS[id] ?? id.replace(/_/g, " ")
}

const VERDICTS: Record<string, string> = {
  stop: "stopped for the day",
  finish: "finished",
  abandon: "gave it up",
  continue: "kept going",
  change: "changed approach",
  scrape: "scraped a passage",
}

export function verdictWords(v: string | null): string {
  return (v && VERDICTS[v]) || "stopped"
}

export const LABEL = "An AI simulation inspired by Claude Monet. Not a work by Claude Monet."
