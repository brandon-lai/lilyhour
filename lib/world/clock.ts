// Giverny's clock. The world runs on real time in Europe/Paris; only the year is shifted.
//
// The world year is 1903 and moves forward with real time: 2026 is 1903, 2027 is 1904. 1903 and
// 2026 share a calendar (both begin on a Thursday and neither is a leap year), so weekdays agree
// this year. In later years the real calendar wins: the weather is real, so the dates must be too.

export const GIVERNY = { lat: 49.076, lon: 1.534, tz: "Europe/Paris" } as const
export const YEAR_SHIFT = 123

export interface LocalTime {
  y: number
  m: number
  d: number
  hh: number
  mm: number
  /** minutes since local midnight */
  minute: number
  /** 0 Sunday .. 6 Saturday */
  dow: number
  /** local date, YYYY-MM-DD (real calendar) */
  day: string
  /** day of year, 1-based */
  doy: number
}

const fmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: GIVERNY.tz,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  weekday: "short",
})
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export function local(at: Date): LocalTime {
  const parts: Record<string, string> = {}
  for (const p of fmt.formatToParts(at)) parts[p.type] = p.value
  const y = Number(parts.year)
  const m = Number(parts.month)
  const d = Number(parts.day)
  const hh = Number(parts.hour)
  const mm = Number(parts.minute)
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1
  return {
    y, m, d, hh, mm,
    minute: hh * 60 + mm,
    dow: DOW[parts.weekday] ?? 0,
    day: `${parts.year}-${parts.month}-${parts.day}`,
    doy,
  }
}

/** Minutes Paris is ahead of UTC at this instant (60 in winter, 120 in summer). */
export function parisOffset(at: Date): number {
  const l = local(at)
  const asUtc = Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm)
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000)
}

/** The instant a Giverny wall clock reads this date and minute. */
export function atLocal(day: string, minute: number): Date {
  const [y, m, d] = day.split("-").map(Number)
  const guess = Date.UTC(y, m - 1, d, 0, minute)
  let t = guess - parisOffset(new Date(guess)) * 60000
  t = guess - parisOffset(new Date(t)) * 60000
  return new Date(t)
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function worldYear(at: Date): number {
  return local(at).y - YEAR_SHIFT
}

export function hhmm(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
export function monthName(m: number): string {
  return MONTHS[m - 1]
}

/** "4 December 1903", the date as it reads in his world. */
export function worldDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number)
  return `${d} ${MONTHS[m - 1]} ${y - YEAR_SHIFT}`
}
