// The sun over Giverny: NOAA's general solar position equations (NOAA Global Monitoring
// Laboratory, "General Solar Position Calculations", after Spencer 1971), good to a fraction of
// a degree, which is far finer than anything a painter could see.
import { GIVERNY } from "./clock"

const RAD = Math.PI / 180

export interface SunPosition {
  /** degrees above the horizon (refraction ignored) */
  elevation: number
  /** degrees clockwise from north */
  azimuth: number
  /** unit vector toward the sun: x east, y up, z north */
  dir: [number, number, number]
}

function fractionalYear(at: Date): { g: number; minutesUtc: number } {
  const y = at.getUTCFullYear()
  const start = Date.UTC(y, 0, 1)
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dayOfYear = Math.floor((at.getTime() - start) / 86400000) + 1
  const hour = at.getUTCHours() + at.getUTCMinutes() / 60 + at.getUTCSeconds() / 3600
  const g = ((2 * Math.PI) / (leap ? 366 : 365)) * (dayOfYear - 1 + (hour - 12) / 24)
  return { g, minutesUtc: hour * 60 }
}

function eqTimeDecl(g: number): { eqtime: number; decl: number } {
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  return { eqtime, decl }
}

export function sunAt(at: Date, lat = GIVERNY.lat, lon = GIVERNY.lon): SunPosition {
  const { g, minutesUtc } = fractionalYear(at)
  const { eqtime, decl } = eqTimeDecl(g)
  const tst = minutesUtc + eqtime + 4 * lon
  const ha = (tst / 4 - 180) * RAD
  const phi = lat * RAD
  const cosZen = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha)
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)))
  const elevation = 90 - zen / RAD
  // azimuth from north, clockwise
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 180
  const azimuth = ((az % 360) + 360) % 360
  const e = elevation * RAD
  const a = azimuth * RAD
  return { elevation, azimuth, dir: [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)] }
}

/** Sunrise and sunset (the sun's upper limb on the horizon, with standard refraction), as Dates. */
export function sunTimes(day: string, lat = GIVERNY.lat, lon = GIVERNY.lon): { rise: Date; set: Date; noon: Date } {
  const [y, m, d] = day.split("-").map(Number)
  const noonGuess = new Date(Date.UTC(y, m - 1, d, 12))
  const { g } = fractionalYear(noonGuess)
  const { eqtime, decl } = eqTimeDecl(g)
  const phi = lat * RAD
  const cosH = Math.cos(90.833 * RAD) / (Math.cos(phi) * Math.cos(decl)) - Math.tan(phi) * Math.tan(decl)
  const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / RAD
  const base = Date.UTC(y, m - 1, d)
  const rise = base + (720 - 4 * (lon + H) - eqtime) * 60000
  const set = base + (720 - 4 * (lon - H) - eqtime) * 60000
  const noon = base + (720 - 4 * lon - eqtime) * 60000
  return { rise: new Date(rise), set: new Date(set), noon: new Date(noon) }
}
