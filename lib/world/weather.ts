// The weather over Giverny: real hours from Open-Meteo (data CC BY 4.0, credited on the site),
// and a seasonal model of Giverny's climate for when Open-Meteo cannot be reached.
import { GIVERNY, local } from "./clock"
import { cloudQ, humidity, pSnow, pWet, tDaySd, tMean, wetMm, wind } from "./climate.generated"

export interface WeatherHour {
  /** start of the hour, ISO UTC */
  time: string
  /** °C */
  temp: number
  /** % */
  humidity: number
  /** mm in the hour */
  precip: number
  /** cm of snow in the hour */
  snowfall: number
  /** WMO weather code */
  code: number
  /** % of sky */
  cloud: number
  cloudLow: number
  /** metres */
  visibility: number
  /** km/h at 10 m */
  wind: number
  /** degrees the wind blows from */
  windDir: number
  source: "open-meteo" | "seasonal"
}

const VARS = "temperature_2m,relative_humidity_2m,precipitation,snowfall,weather_code,cloud_cover,cloud_cover_low,visibility,wind_speed_10m,wind_direction_10m"

export const OPEN_METEO = "https://api.open-meteo.com/v1/forecast"

/** Hours from Open-Meteo covering these local days (the forecast API keeps about three months of past days). */
export async function fetchOpenMeteo(fromDay: string, toDay: string, timeoutMs = 6000, fetcher: typeof fetch = fetch): Promise<WeatherHour[]> {
  const url = `${OPEN_METEO}?latitude=${GIVERNY.lat}&longitude=${GIVERNY.lon}&hourly=${VARS}&timezone=GMT&start_date=${fromDay}&end_date=${toDay}`
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetcher(url, { signal: ctl.signal, headers: { "user-agent": "lilyhour (https://github.com/brandon-lai/lilyhour)" } })
    if (!res.ok) throw new Error(`open-meteo ${res.status}`)
    const j = (await res.json()) as { hourly?: Record<string, (number | null)[] | string[]> }
    const h = j.hourly
    if (!h || !Array.isArray(h.time)) throw new Error("open-meteo: no hourly data")
    const out: WeatherHour[] = []
    const num = (k: string, i: number) => (h[k] as (number | null)[])[i]
    for (let i = 0; i < h.time.length; i++) {
      const temp = num("temperature_2m", i)
      if (temp === null || temp === undefined) continue
      out.push({
        time: `${h.time[i] as string}:00Z`.replace(":00:00Z", ":00Z"),
        temp,
        humidity: num("relative_humidity_2m", i) ?? 80,
        precip: num("precipitation", i) ?? 0,
        snowfall: num("snowfall", i) ?? 0,
        code: num("weather_code", i) ?? 3,
        cloud: num("cloud_cover", i) ?? 70,
        cloudLow: num("cloud_cover_low", i) ?? 50,
        visibility: num("visibility", i) ?? 20000,
        wind: num("wind_speed_10m", i) ?? 10,
        windDir: num("wind_direction_10m", i) ?? 225,
        source: "open-meteo",
      })
    }
    if (!out.length) throw new Error("open-meteo: empty")
    return out
  } finally {
    clearTimeout(timer)
  }
}

// ---- the seasonal fallback -------------------------------------------------------------------

function h32(n: number, s: number): number {
  let h = Math.imul(n ^ Math.imul(s, 0x9e3779b1), 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Smooth value noise over time, 0..1, with features about `period` hours apart. */
function wander(hour: number, period: number, seed: number): number {
  const x = hour / period
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return h32(i, seed) * (1 - u) + h32(i + 1, seed) * u
}

function quantile(q: readonly number[], u: number): number {
  const x = Math.max(0, Math.min(0.9999, u)) * (q.length - 1)
  const i = Math.floor(x)
  return q[i] + (q[i + 1] - q[i]) * (x - i)
}

/**
 * A plausible hour of Giverny weather for this instant, from ten years of ERA5 hours
 * (climate.generated.ts): the month's temperature for the hour, its spread of cloud, its chance
 * of rain, fog on still humid mornings. Fronts wander through on a two-day rhythm. The same
 * instant always gives the same weather, so a retry agrees with itself.
 */
export function seasonalHour(at: Date): WeatherHour {
  const hourStart = new Date(Math.floor(at.getTime() / 3600000) * 3600000)
  const H = hourStart.getTime() / 3600000
  const l = local(hourStart)
  const m = l.m - 1
  const hr = l.hh
  const front = wander(H, 40, 11) * 0.75 + wander(H, 9, 12) * 0.25
  const cloud = Math.round(quantile(cloudQ[m], front))
  const wetChance = pWet[m][hr] / 0.5
  const wet = cloud >= 70 && wander(H, 3, 13) < wetChance * (0.4 + (cloud - 70) / 50)
  const temp = Math.round((tMean[m][hr] + tDaySd[m] * (wander(H, 60, 14) - 0.5) * 3 - (cloud < 30 && (hr < 8 || hr > 19) ? 1.5 : 0)) * 10) / 10
  const windKmh = Math.round(wind[m] * (0.35 + 1.3 * wander(H, 14, 15)) * 10) / 10
  const hum = Math.max(40, Math.min(100, Math.round(humidity[m][hr] + (cloud - 60) / 8 + (wet ? 8 : 0))))
  const snowy = wet && temp < 1.5 && h32(Math.floor(H / 24), 16) < pSnow[m] * 30
  const precip = wet ? Math.round(wetMm[m] * (0.5 + 2 * wander(H, 2, 17)) * 10) / 10 : 0
  const fog = !wet && hum >= 95 && windKmh < 9
  const visibility = wet ? 5000 + 7000 * wander(H, 5, 18) : fog ? 250 + 1200 * wander(H, 4, 19) : 15000 + 25000 * wander(H, 30, 20)
  const code = snowy ? 73 : wet ? (precip > 1.5 ? 63 : precip > 0.5 ? 61 : 53) : fog ? 45 : cloud > 85 ? 3 : cloud > 45 ? 2 : cloud > 15 ? 1 : 0
  return {
    time: hourStart.toISOString().replace(":00.000Z", "Z"),
    temp,
    humidity: hum,
    precip,
    snowfall: snowy ? precip * 0.7 : 0,
    code,
    cloud,
    cloudLow: Math.round(cloud * (0.5 + 0.4 * wander(H, 20, 21))),
    visibility: Math.round(visibility),
    wind: windKmh,
    windDir: Math.round((200 + 120 * (wander(H, 50, 22) - 0.5) * 2 + 360) % 360),
    source: "seasonal",
  }
}

/** Conditions at an instant, interpolated between the hours either side. */
export function conditionsAt(hours: WeatherHour[], at: Date): WeatherHour {
  const t = at.getTime()
  let a: WeatherHour | undefined
  let b: WeatherHour | undefined
  for (const h of hours) {
    const ht = Date.parse(h.time)
    if (ht <= t && (!a || ht > Date.parse(a.time))) a = h
    if (ht > t && (!b || ht < Date.parse(b.time))) b = h
  }
  if (!a || t - Date.parse(a.time) > 3 * 3600000) return seasonalHour(at)
  if (!b || Date.parse(b.time) - Date.parse(a.time) > 3 * 3600000) return a
  const f = (t - Date.parse(a.time)) / (Date.parse(b.time) - Date.parse(a.time))
  const mix = (x: number, y: number) => x + (y - x) * f
  let dd = b.windDir - a.windDir
  if (dd > 180) dd -= 360
  if (dd < -180) dd += 360
  return {
    ...a,
    temp: mix(a.temp, b.temp),
    humidity: mix(a.humidity, b.humidity),
    cloud: mix(a.cloud, b.cloud),
    cloudLow: mix(a.cloudLow, b.cloudLow),
    visibility: Math.exp(mix(Math.log(Math.max(50, a.visibility)), Math.log(Math.max(50, b.visibility)))),
    wind: mix(a.wind, b.wind),
    windDir: (a.windDir + dd * f + 360) % 360,
  }
}

export type Sky = "clear" | "bright" | "broken cloud" | "overcast" | "mist" | "fog" | "drizzle" | "rain" | "heavy rain" | "snow" | "storm"

export function skyOf(w: WeatherHour): Sky {
  if (w.code >= 95) return "storm"
  if (w.snowfall > 0 || (w.code >= 71 && w.code <= 77) || w.code === 85 || w.code === 86) return "snow"
  if (w.precip >= 2.5) return "heavy rain"
  if (w.precip >= 0.5 || (w.code >= 61 && w.code <= 67) || (w.code >= 80 && w.code <= 82)) return "rain"
  if (w.precip > 0 || (w.code >= 51 && w.code <= 57)) return "drizzle"
  if (w.visibility < 1000 || w.code === 45 || w.code === 48) return "fog"
  if (w.visibility < 5000 || (w.humidity >= 95 && w.wind < 8)) return "mist"
  if (w.cloud >= 85) return "overcast"
  if (w.cloud >= 45) return "broken cloud"
  if (w.cloud >= 15) return "bright"
  return "clear"
}

export function windWords(kmh: number): string {
  if (kmh < 2) return "still"
  if (kmh < 6) return "barely a breath of wind"
  if (kmh < 12) return "a light breeze"
  if (kmh < 20) return "a breeze"
  if (kmh < 29) return "a fresh wind"
  if (kmh < 39) return "a strong wind"
  return "a gale"
}

/** "4°C, mist, still" */
export function weatherLine(w: WeatherHour): string {
  return `${Math.round(w.temp)}°C, ${skyOf(w)}, ${windWords(w.wind)}`
}
