// The tick's weather: the hours around the sim clock, from the cache, refreshed from Open-Meteo
// when the cache is more than three hours old. It never throws. With Open-Meteo down and nothing
// cached, the world falls back hour by hour to the seasonal model for Giverny (lib/world/weather).
import { addDays, local } from "../world/clock"
import { conditionsAt, fetchOpenMeteo, type WeatherHour } from "../world/weather"
import type { Sql } from "./db"
import { cacheWeather, lastWeatherFetch, weatherHours } from "./store"

const HOUR = 3600000
/** envAt reads three days back for snow lying and the night's frost */
export const LOOKBACK_H = 80
const STALE_H = 3

export interface WeatherLoad {
  hours: WeatherHour[]
  fetch: "ok" | "failed" | "skipped"
  error?: string
  /** where the weather at `now` comes from */
  source: "open-meteo" | "seasonal"
}

export async function loadWeather(sql: Sql, simAt: Date, now: Date, opts: { refresh: boolean; fetcher?: typeof fetch; realNow?: Date }): Promise<WeatherLoad> {
  let fetch: WeatherLoad["fetch"] = "skipped"
  let error: string | undefined
  // a long outage is caught up from at most a fortnight back; older hours come from the model
  const from = new Date(Math.max(simAt.getTime(), now.getTime() - 14 * 24 * HOUR) - LOOKBACK_H * HOUR)
  if (opts.refresh) {
    const realNow = opts.realNow ?? new Date()
    const last = await lastWeatherFetch(sql)
    if (!last || realNow.getTime() - last.getTime() > STALE_H * HOUR) {
      try {
        const hours = await fetchOpenMeteo(addDays(local(from).day, -1), addDays(local(now).day, 2), 6000, opts.fetcher)
        await cacheWeather(sql, hours)
        fetch = "ok"
      } catch (e) {
        fetch = "failed"
        error = (e as Error).message
      }
    }
  }
  const hours = await weatherHours(sql, from, new Date(now.getTime() + 4 * HOUR))
  const source = conditionsAt(hours, now).source === "open-meteo" ? "open-meteo" : "seasonal"
  return { hours, fetch, error, source }
}
