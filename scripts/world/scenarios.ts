// Fixed weather conditions for looking at the renderer and the engine: the same hour held for
// three days before the instant, so snow, frost and mist settle as they would.
import type { WeatherHour } from "../../lib/world/weather"

/** The same weather for the three days before an instant, so snow, frost and mist settle. */
export function steady(at: Date, w: Partial<WeatherHour>): WeatherHour[] {
  const out: WeatherHour[] = []
  const t0 = Math.floor(at.getTime() / 3600000) * 3600000
  for (let h = -80; h <= 3; h++)
    out.push({ time: new Date(t0 + h * 3600000).toISOString().replace(":00.000Z", "Z"), temp: 8, humidity: 80, precip: 0, snowfall: 0, code: 3, cloud: 60, cloudLow: 40, visibility: 20000, wind: 10, windDir: 225, source: "seasonal", ...w })
  return out
}

export const SCENARIOS: { id: string; day: string; time: string; w: Partial<WeatherHour> }[] = [
  { id: "dec-0930-clear", day: "2026-12-05", time: "09:30", w: { temp: 2, humidity: 86, cloud: 15, cloudLow: 5, wind: 6, code: 1 } },
  { id: "dec-0900-mist", day: "2026-12-05", time: "09:00", w: { temp: 1, humidity: 99, cloud: 25, cloudLow: 20, wind: 2, visibility: 700, code: 45 } },
  { id: "dec-1400-overcast", day: "2026-12-05", time: "14:00", w: { temp: 6, humidity: 84, cloud: 100, cloudLow: 95, wind: 12, code: 3 } },
  { id: "dec-1100-rain", day: "2026-12-05", time: "11:00", w: { temp: 7, humidity: 95, cloud: 100, cloudLow: 100, wind: 20, precip: 2.2, visibility: 6000, code: 63 } },
  { id: "dec-1620-low-sun", day: "2026-12-05", time: "16:20", w: { temp: 4, humidity: 80, cloud: 35, cloudLow: 15, wind: 5, code: 2 } },
  { id: "jul-1000-sun", day: "2026-07-10", time: "10:00", w: { temp: 22, humidity: 62, cloud: 20, cloudLow: 10, wind: 9, code: 1 } },
  { id: "may-1600-showers", day: "2026-05-18", time: "16:00", w: { temp: 17, humidity: 66, cloud: 55, cloudLow: 35, wind: 14, code: 2 } },
  { id: "sep-0800-mist", day: "2026-09-22", time: "08:00", w: { temp: 11, humidity: 97, cloud: 10, cloudLow: 10, wind: 3, visibility: 900, code: 45 } },
  { id: "feb-1100-snow", day: "2026-02-10", time: "11:00", w: { temp: -1, humidity: 90, cloud: 90, cloudLow: 80, wind: 8, snowfall: 0.3, code: 71 } },
]
