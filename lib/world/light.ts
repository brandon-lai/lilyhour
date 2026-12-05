// Light and air over the water garden at one instant: the sun's colour through the air, the sky
// and its clouds drifting on the wind, haze, mist on the pond, and the ground wet, frosted or
// under snow. Everything here is derived from the real clock and the hour's weather.
import { local } from "./clock"
import { clamp01, fbm, smoothstep } from "./noise"
import { liliesOpen, seasonOf, type Season } from "./season"
import { sunAt, sunTimes, type SunPosition } from "./sun"
import { conditionsAt, seasonalHour, type WeatherHour } from "./weather"

export type RGB = [number, number, number]

export interface Env {
  at: Date
  /** local minute of the day */
  minute: number
  sun: SunPosition
  weather: WeatherHour
  season: Season
  lilyOpen: number
  /** 0..1 each */
  snow: number
  frost: number
  wet: number
  mist: number
  rain: number
  /** seconds since local midnight: clouds drift by the wind from a fixed field each day */
  driftSec: number
  daySeed: number
}

/** The state of things at an instant, from the weather hours around it (seasonal model if none). */
export function envAt(at: Date, hours: WeatherHour[]): Env {
  const l = local(at)
  const cond = (t: number) => (hours.length ? conditionsAt(hours, new Date(t)) : seasonalHour(new Date(t)))
  const w = cond(at.getTime())
  let rain3 = 0
  for (let h = 0; h < 3; h++) rain3 += cond(at.getTime() - h * 3600000).precip
  // snow lying: the last three days of snowfall, less what melted
  let snowCm = 0
  let minTemp = w.temp
  let nightCloud = 0
  for (let h = 72; h >= 0; h -= 2) {
    const p = cond(at.getTime() - h * 3600000)
    snowCm = Math.max(0, snowCm + p.snowfall * 2 - Math.max(0, p.temp) * 0.12 * 2 - (p.temp > 1 ? p.precip * 0.6 : 0))
    if (h <= 12) {
      minTemp = Math.min(minTemp, p.temp)
      nightCloud += p.cloud / 7
    }
  }
  const times = sunTimes(l.day)
  const rise = local(times.rise).minute
  const set = local(times.set).minute
  // Frost forms on clear still nights below freezing and goes once the air warms.
  const frost = clamp01((1 - minTemp) / 3) * (nightCloud < 60 ? 1 : 0.35) * clamp01((3.5 - w.temp) / 3)
  // Mist lies on the pond on still humid nights and mornings; sun burns it off, cloud keeps it.
  let mist = clamp01((w.humidity - 84) / 12) * clamp01((11 - w.wind) / 8)
  const up = (l.minute - rise) / 60
  if (l.minute > set + 60 || l.minute < rise) mist *= 0.8
  else if (up > 0) mist *= w.cloud < 60 ? clamp01(1 - (up - 0.8) / 2.2) : clamp01(1 - (up - 2.5) / 5) * 0.8 + 0.2
  if (w.visibility < 3000) mist = Math.max(mist, 0.5)
  return {
    at,
    minute: l.minute,
    sun: sunAt(at),
    weather: w,
    season: seasonOf(l.doy),
    lilyOpen: liliesOpen(l.minute),
    snow: clamp01(snowCm / 2.5),
    frost,
    wet: clamp01(rain3 / 1.5 + (w.humidity > 96 ? 0.3 : 0)),
    mist,
    rain: w.snowfall > 0 ? 0 : clamp01(w.precip / 2.5) * (w.precip > 0 ? 1 : 0),
    driftSec: l.minute * 60 + at.getUTCSeconds(),
    daySeed: (l.y * 400 + l.doy) % 100000,
  }
}

const TAU: RGB = [0.07, 0.125, 0.25]

/** Kasten and Young (1989) relative air mass. */
function airmass(elevDeg: number): number {
  const e = Math.max(elevDeg, -0.5)
  return 1 / (Math.sin((e * Math.PI) / 180) + 0.50572 * Math.pow(e + 6.07995, -1.6364))
}

export interface Light {
  sunDir: [number, number, number]
  elev: number
  /** direct sun, irradiance on a surface facing it; zero when hidden */
  sun: RGB
  /** the sun's colour through the air, ignoring cloud (for the glow and the disc) */
  sunTint: RGB
  sunVis: number
  /** sky irradiance on an up-facing surface */
  sky: RGB
  zen: RGB
  hor: RGB
  warmHor: RGB
  cloudLit: RGB
  cloudShade: RGB
  cover: number
  /** fbm level above which the sky is cloud, for this cover */
  threshold: number
  beta: number
  hazeCol: RGB
  mist: number
  mistCol: RGB
  daylight: number
  rain: number
  /** cloud drift in km since local midnight */
  driftX: number
  driftZ: number
  seed: number
  /** wind toward (x east, z north), m/s */
  windX: number
  windZ: number
  wind: number
}

// The fbm used for clouds is roughly normal around 0.5; its quantiles turn a cover fraction into
// a threshold, so 70 % cover really covers about 70 % of the sky.
const FBM_Q: number[] = (() => {
  const s: number[] = []
  for (let i = 0; i < 4096; i++) s.push(fbm((i % 64) * 0.731 + 0.13, Math.floor(i / 64) * 0.677 + 0.41, 77, 5))
  s.sort((a, b) => a - b)
  const q: number[] = []
  for (let k = 0; k <= 20; k++) q.push(s[Math.min(4095, Math.round((k / 20) * 4095))])
  return q
})()

function fbmQuantile(p: number): number {
  const x = clamp01(p) * 20
  const i = Math.min(19, Math.floor(x))
  return FBM_Q[i] + (FBM_Q[i + 1] - FBM_Q[i]) * (x - i)
}

export function lighting(env: Env): Light {
  const w = env.weather
  const e = env.sun.elevation
  const haze = 1 + clamp01((w.humidity - 60) / 40) * 0.8
  const m = airmass(e)
  const above = smoothstep(-0.8, 0.6, e)
  const sunTint: RGB = [0, 1, 2].map((c) => Math.exp(-TAU[c] * m * haze) * above) as RGB
  const daylight = smoothstep(-8, 3, e) * (0.12 + 0.88 * smoothstep(-2, 32, e))
  const cover = clamp01(w.cloud / 100)
  const threshold = fbmQuantile(1 - cover)
  const rain = env.rain
  const windMs = w.wind / 3.6
  const toward = ((w.windDir + 180) * Math.PI) / 180
  const windX = Math.sin(toward) * windMs
  const windZ = Math.cos(toward) * windMs
  // clouds move at roughly two and a half times the surface wind
  const driftKm = (env.driftSec * 2.5) / 1000
  const light: Light = {
    sunDir: env.sun.dir,
    elev: e,
    sun: [0, 0, 0],
    sunTint,
    sunVis: 0,
    sky: [0, 0, 0],
    zen: [0.03 * daylight, 0.075 * daylight, 0.2 * daylight],
    hor: [0.15 * daylight, 0.17 * daylight, 0.2 * daylight],
    warmHor: [0.34 * daylight + 0.02 * (1 - daylight), 0.18 * daylight, 0.09 * daylight],
    cloudLit: [0, 0, 0],
    cloudShade: [0, 0, 0],
    cover,
    threshold,
    beta: 3.912 / Math.max(60, w.visibility) + 0.0012 + 0.0028 * clamp01((w.humidity - 65) / 35),
    hazeCol: [0, 0, 0],
    mist: env.mist * 0.075,
    mistCol: [0, 0, 0],
    daylight,
    rain,
    driftX: windX * driftKm,
    driftZ: windZ * driftKm,
    seed: env.daySeed,
    windX,
    windZ,
    wind: w.wind,
  }
  const dark = 1 - 0.5 * rain - 0.25 * smoothstep(85, 100, w.cloud) * smoothstep(40, 90, w.cloudLow)
  for (let c = 0; c < 3; c++) {
    light.cloudLit[c] = (0.55 * sunTint[c] * smoothstep(-2, 8, e) * 0.5 + 0.2 * daylight) * dark
    light.cloudShade[c] = [0.075, 0.08, 0.092][c] * daylight * dark
  }
  // sun through the cloud at its own position, and through fog
  const cloudAtSun = e > 0 ? cloudAlpha(light, env.sun.dir[0], Math.max(0.02, env.sun.dir[1]), env.sun.dir[2]) : 1
  const fogT = Math.exp((-3.912 / Math.max(60, w.visibility)) * 250 / Math.max(0.08, Math.sin((Math.max(e, 0) * Math.PI) / 180)))
  light.sunVis = (1 - 0.97 * cloudAtSun) * fogT
  for (let c = 0; c < 3; c++) light.sun[c] = 5.5 * sunTint[c] * light.sunVis
  // sky irradiance on a level surface: the clear dome, the clouds, and the warm horizon at low sun
  const low = 1 - smoothstep(0, 14, e)
  for (let c = 0; c < 3; c++) {
    const clear = 0.55 * light.zen[c] + 0.45 * light.hor[c] + 0.1 * low * light.warmHor[c]
    const cloud = 0.5 * light.cloudLit[c] + 0.5 * light.cloudShade[c] + 0.08 * daylight * dark
    light.sky[c] = Math.PI * (clear * (1 - cover) + cloud * cover) * 1.15
    light.hazeCol[c] = (light.hor[c] * (1 - cover) + (light.cloudShade[c] * 1.8 + 0.04 * daylight) * cover) * 1.05 + low * light.warmHor[c] * 0.25 * (1 - cover)
    light.mistCol[c] = light.sky[c] * 0.3 + sunTint[c] * light.sunVis * 0.25
  }
  return light
}

/** How much cloud covers the sky in this direction (y up), 0..1. */
export function cloudAlpha(L: Light, dx: number, dy: number, dz: number): number {
  if (L.cover <= 0.01) return 0
  if (L.cover >= 0.99) return 1
  const hz = smoothstep(0.015, 0.14, dy)
  if (hz <= 0) return L.cover
  const t = 1.5 / Math.max(dy, 0.015)
  const f = fbm((dx * t - L.driftX) / 1.6, (dz * t - L.driftZ) / 1.6, L.seed, 5)
  const a = smoothstep(L.threshold - 0.035, L.threshold + 0.09, f)
  return a * hz + L.cover * (1 - hz)
}

/** Sky radiance in direction d (unit, y up), clouds included, into out. */
export function skyRadiance(L: Light, dx: number, dy: number, dz: number, out: Float32Array, o: number): void {
  const up = Math.max(dy, 0)
  const g = Math.pow(1 - up, 3.2)
  const cosg = dx * L.sunDir[0] + dy * L.sunDir[1] + dz * L.sunDir[2]
  const toward = Math.max(0, (cosg + 0.2) / 1.2)
  const low = 1 - smoothstep(-2, 14, L.elev)
  const warm = low * toward * toward * g
  // the clear sky: deep blue overhead, pale at the horizon, warm toward a low sun
  let r = L.zen[0] + (L.hor[0] - L.zen[0]) * g
  let gg = L.zen[1] + (L.hor[1] - L.zen[1]) * g
  let b = L.zen[2] + (L.hor[2] - L.zen[2]) * g
  r += (L.warmHor[0] - r) * warm
  gg += (L.warmHor[1] - gg) * warm
  b += (L.warmHor[2] - b) * warm
  // the aureole, dimmed by whatever stands between
  const cg = Math.max(cosg, 0)
  const aure = (0.06 * Math.pow(cg, 5) + 0.5 * Math.pow(cg, 64)) * (0.25 + 0.75 * L.sunVis)
  r += L.sunTint[0] * aure
  gg += L.sunTint[1] * aure
  b += L.sunTint[2] * aure
  const a = cloudAlpha(L, dx, Math.max(dy, 0.0), dz)
  if (a > 0) {
    // thickness texture inside the cloud, for grey days that are not flat
    const t = 1.5 / Math.max(dy, 0.02)
    const th = fbm((dx * t - L.driftX) / 0.7 + 3.1, (dz * t - L.driftZ) / 0.7 - 1.7, L.seed + 5, 3)
    const shade = clamp01(0.25 + (th - 0.5) * 1.6 + 0.35 * (1 - smoothstep(0, 0.5, up)) * 0)
    const silver = (0.35 * Math.pow(cg, 6) + 0.9 * Math.pow(cg, 40)) * L.sunVis * (1 - 0.6 * a)
    const horizonPale = 0.55 + 0.45 * (1 - g)
    const cr = (L.cloudLit[0] + (L.cloudShade[0] - L.cloudLit[0]) * shade) * horizonPale + L.sunTint[0] * silver + L.warmHor[0] * warm * 0.4
    const cgc = (L.cloudLit[1] + (L.cloudShade[1] - L.cloudLit[1]) * shade) * horizonPale + L.sunTint[1] * silver + L.warmHor[1] * warm * 0.4
    const cb = (L.cloudLit[2] + (L.cloudShade[2] - L.cloudLit[2]) * shade) * horizonPale + L.sunTint[2] * silver + L.warmHor[2] * warm * 0.4
    r += (cr - r) * a
    gg += (cgc - gg) * a
    b += (cb - b) * a
  }
  // the disc itself
  if (cosg > 0.99998 && L.elev > -0.5) {
    const k = 60 * L.sunVis
    r += L.sunTint[0] * k
    gg += L.sunTint[1] * k
    b += L.sunTint[2] * k
  }
  out[o] = r
  out[o + 1] = gg
  out[o + 2] = b
}

/** Haze colour along a view direction: the horizon light, glowing toward the sun. */
export function hazeColour(L: Light, cosg: number, out: number[]): void {
  const fw = Math.pow(Math.max(cosg, 0), 6) * 0.5 * L.sunVis + Math.pow(Math.max(cosg, 0), 2) * 0.08
  for (let c = 0; c < 3; c++) out[c] = L.hazeCol[c] + L.sunTint[c] * fw * L.daylight
}
