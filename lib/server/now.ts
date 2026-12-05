// The one-line "now" on the site: Giverny's time and weather, where he is and what he is doing.
// It is the only piece of the PRD's Live view in Phase 1 (the brief allows it because it shows he
// is alive); it reads the world row, never steps it.
import type { Sql } from "../sim/db"
import type { Act, WorldState } from "../sim/state"
import { wakeMinute } from "../sim/state"
import { addDays, hhmm, local, YEAR_SHIFT } from "../world/clock"
import { MOTIFS, PLACES, type PlaceId } from "../world/garden"
import { weatherLine, type WeatherHour } from "../world/weather"

export interface Now {
  /** when the world row was read */
  readAt: string
  /** how far the world has been run */
  simAt: string
  weather: string | null
  weatherSource: "open-meteo" | "seasonal" | null
  doing: string
  /** his activity began at this Giverny time */
  since: string
  awake: boolean
  live: boolean
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** "Saturday 5 December 1903": the real day at Giverny, in his year. */
export function givernyDay(at: Date): string {
  const l = local(at)
  return `${WEEKDAYS[l.dow]} ${l.d} ${MONTHS[l.m - 1]} ${l.y - YEAR_SHIFT}`
}

export function givernyTime(at: Date): string {
  return hhmm(local(at).minute)
}

function motifName(id: string | undefined): string | null {
  return MOTIFS.find((m) => m.id === id)?.name ?? null
}

function placeName(p: PlaceId | string | undefined): string {
  return (p && PLACES[p as PlaceId]?.name) || "the house"
}

/** What he is doing, in a sentence a visitor reads at a glance. */
export function doingLine(act: Act, s: Pick<WorldState, "place" | "awake">, canvasTitle: string | null, at: Date): string {
  const where = placeName(act.place ?? s.place)
  switch (act.verb) {
    case "sleep": {
      const l = local(at)
      const day = l.minute < 12 * 60 ? l.day : addDays(l.day, 1)
      return `He is asleep. He will be up at about ${hhmm(wakeMinute(day))}.`
    }
    case "walk":
      // The world's walks take him from one place to another. A walk he chooses is always a turn
      // round the pond, where he already is (the world's validate sends every chosen walk there).
      return act.mind === "world" ? `He is walking to ${where}.` : "He is taking a turn round the pond."
    case "look": {
      if (act.target === "studio") return "He is in the studio, looking over the canvases."
      const m = motifName(act.target)
      return m ? `He is in the water garden, looking at ${m}.` : `He is in ${where}, looking.`
    }
    case "sketch": {
      const m = motifName(act.target)
      return m ? `He is in the water garden, making a sketch of ${m}.` : `He is in ${where}, sketching.`
    }
    case "paint":
      return canvasTitle ? `He is at his easel in the water garden, painting “${canvasTitle}”.` : "He is at his easel in the water garden."
    case "rest":
      return act.reason === "Packed up the easel." ? "He has just packed up his easel in the water garden." : `He is resting in ${where}.`
    case "eat": {
      const meal = /breakfast/i.test(act.reason) ? "breakfast" : /lunch/i.test(act.reason) ? "lunch" : /dinner/i.test(act.reason) ? "dinner" : "the table"
      return `He is at ${meal} in ${where}.`
    }
    case "write":
      return `He is writing in his notebook in ${where}.`
    case "garden":
      return "He is seeing to the water garden."
    case "destroy":
      return `He is scraping down a canvas in ${where}.`
    default:
      return `He is in ${where}.`
  }
}

export async function now(sql: Sql, at = new Date()): Promise<Now | null> {
  const [w] = await sql<{ sim_at: Date; state: WorldState; live_since: Date | null }[]>`select sim_at, state, live_since from public.world where id = 1`
  if (!w) return null
  const [wx] = await sql<{ data: WeatherHour; source: "open-meteo" | "seasonal" }[]>`
    select data, source from public.weather where hour <= ${at} order by hour desc limit 1`
  const s = w.state
  let title: string | null = null
  if (s.act.verb === "paint" && s.act.canvasId) {
    const [c] = await sql<{ title: string }[]>`select title from public.canvases where id = ${s.act.canvasId}`
    title = c?.title ?? null
  }
  return {
    readAt: at.toISOString(),
    simAt: new Date(w.sim_at).toISOString(),
    weather: wx ? weatherLine(wx.data) : null,
    weatherSource: wx?.source ?? null,
    doing: doingLine(s.act, s, title, at),
    since: givernyTime(new Date(s.act.from)),
    awake: s.awake,
    live: !!w.live_since,
  }
}
