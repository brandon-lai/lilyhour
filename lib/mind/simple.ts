// The simple mind: his whole loop with no model and no credential. Plans, decisions, intents,
// step-back judgements, reflections and beliefs, made from his needs, mood, beliefs, memories,
// the weather and seeded randomness. Production runs on it until a Copilot token exists, and
// everything it writes is stored as the simple mind's, never presented as a model's.
//
// Every choice is a weighted draw, seeded by the moment and the question, so a retry of the same
// tick makes the same choice, and nothing here picks an outcome for him: days off, abandoned and
// destroyed canvases happen only when his state makes them likely and the draw goes that way.
import { PALETTE_1903 } from "../engine/painter"
import { MOTIFS } from "../world/garden"
import { BAND_WORDS, FAMILY_WORDS, clockWords, journalTime, lightLeft, paintableAt, sameEffect, wetSky } from "./perceive"
import type { Band, BeliefNote, CanvasNote, DayPlan, DaySummary, Decision, Family, Judgement, Mind, PaintIntent, Perception, PlanItem, Reflection, StepBackNote, ViewNote } from "./types"

/** Short names for the motifs, as he would say them. */
export const MOTIF_WORDS: Record<string, string> = {
  bridge: "the bridge",
  willow: "the willow",
  length: "the length of the pond",
  surface: "the water",
  east: "the east end",
  edge: "the edge of the pond",
}

/** The step-back thresholds, calibrated on the rehearsal (README, "Step back"). */
export const JUDGE = {
  /** below this error (mean OKLab distance at σ 3) a covered canvas holds up */
  good: 0.032,
  /** above this, after the plan has run out, it is not coming */
  poor: 0.045,
  /** less improvement than this between step-backs is no progress */
  stall: 0.001,
}

function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h
}

/** A seeded draw for one question at one moment. */
export function seeded(key: string): () => number {
  let a = hash(key) || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length) % xs.length]
}

/** Softmax draw over utilities. */
function choose<T extends { u: number }>(r: () => number, xs: T[], temp = 0.12): T {
  const m = Math.max(...xs.map((x) => x.u))
  const w = xs.map((x) => Math.exp((x.u - m) / temp))
  const sum = w.reduce((a, b) => a + b, 0)
  let t = r() * sum
  for (let i = 0; i < xs.length; i++) {
    t -= w[i]
    if (t <= 0) return xs[i]
  }
  return xs[xs.length - 1]
}

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)

function beliefStrength(beliefs: BeliefNote[], key: string): number {
  return beliefs.find((b) => b.key === key)?.strength ?? 0
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
function weekday(day: string): string {
  const [y, m, d] = day.split("-").map(Number)
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

/** "the willow canvas from Tuesday" */
function canvasWords(c: CanvasNote, today: string): string {
  const when = c.lastWorked && c.lastWorked !== today ? ` from ${weekday(c.lastWorked)}` : ""
  return `the ${MOTIF_WORDS[c.motif]?.replace(/^the /, "") ?? c.motif} canvas${when}`
}

function weatherNow(p: Perception): string {
  const sky = p.sky
  const wind = p.weather.wind < 4 ? "no wind" : p.weather.wind < 15 ? "a little wind" : "wind"
  const t = Math.round(p.weather.temp)
  const skyWords: Record<string, string> = {
    clear: "A clear sky",
    bright: "Bright, a few clouds",
    "broken cloud": "Broken cloud",
    overcast: "A white sky",
    mist: "Mist",
    fog: "Fog over the meadow",
    drizzle: "Drizzle",
    rain: "Rain",
    "heavy rain": "Heavy rain",
    snow: "Snow falling",
    storm: "A storm",
  }
  return `${skyWords[sky] ?? sky}, ${wind}, ${t} degrees`
}

/** Can he paint at all now? The world enforces this too. */
export function canPaintNow(p: Perception): boolean {
  return paintableAt(p.minute, p.sunrise, p.sunset, p.sky)
}

/** How much each sky pulls him outside to paint. */
const SKY_PULL: Record<Family, number> = { sun: 0.2, broken: 0.15, grey: 0.05, mist: 0.25, rain: -0.45, snow: 0.05 }

/**
 * The odds that a better sky turns a day planned without painting, by why it was planned so. A
 * day kept in for the rain turns easily when the rain stops; a day off because the work was going
 * badly hardly turns at all. (The first rehearsal turned six such days in nine: any brighter sky
 * sent him to the easel, and his plans stopped meaning anything.)
 */
const TURN_ODDS: Record<NonNullable<DayPlan["rest"]>, number> = { rain: 0.6, off: 0.35, tired: 0.2, frustration: 0.12 }

/** What he tells himself when the sky changes a day he had planned without painting. */
const CHANGED_MIND: Record<Family, string> = {
  sun: "No painting today, I said; but the sun has come out.",
  broken: "No painting today, I said; but the clouds are moving now.",
  mist: "No painting today, I said; but there is mist on the water.",
  grey: "No painting today, I said; but the light has settled.",
  snow: "No painting today, I said; but it has snowed.",
  rain: "No painting today, I said.",
}

function lightNow(p: Perception) {
  return { family: p.family, band: p.band }
}

export class SimpleMind implements Mind {
  readonly name = "simple" as const

  spent(): number {
    return 0
  }

  async plan(p: Perception): Promise<DayPlan> {
    const r = seeded(`plan:${p.day}`)
    const n = p.needs
    const fam = p.family
    // how much he wants to paint today, from the sky at dawn and from himself
    let want = 0.55 + 0.35 * n.inspiration - 0.3 * n.frustration + 0.15 * (n.energy - 0.5)
    want += SKY_PULL[fam]
    if (p.paintedDaysRunning >= 6) want -= 0.15 * (p.paintedDaysRunning - 5)
    if (n.frustration > 0.7) want -= 0.25
    want += 0.15 * beliefStrength(p.beliefs, `weather:${fam}`)
    const paint = r() < clamp(want, 0.05, 0.95)

    const items: PlanItem[] = []
    const open = p.canvases.filter((c) => c.status === "in_progress")
    if (paint) {
      for (const band of ["early", "mid", "late"] as Band[]) {
        // the canvas that belongs to this light, if there is one
        const fits = open.filter((c) => sameEffect(c.light, { band, family: fam }))
        if (fits.length && r() < 0.8) {
          const c = fits.sort((a, b) => b.coverage - a.coverage)[0]
          items.push({ band, verb: "paint", motif: c.motif, canvasId: c.id, family: fam })
          continue
        }
        const scored = MOTIFS.map((m) => ({ m, u: r() * 0.5 + 0.4 * beliefStrength(p.beliefs, `best:${m.id}:${band}`) - 0.4 * beliefStrength(p.beliefs, `poor:${m.id}:${fam}`) }))
        const m = scored.sort((a, b) => b.u - a.u)[0].m
        if (band === "late" && r() < 0.35) items.push({ band, verb: "garden" })
        else items.push({ band, verb: "paint", motif: m.id, family: fam })
      }
    } else {
      // the journal waits for the evening, so a day kept in begins with the canvases in the studio
      items.push({ band: "early", verb: fam === "rain" ? "look" : pick(r, ["garden", "walk", "look"] as const) })
      items.push({ band: "late", verb: pick(r, ["rest", "garden", "look"] as const) })
    }

    let rest: DayPlan["rest"]
    const lines: string[] = []
    lines.push(`${weekday(p.day)}. Up at ${clockWords(p.minute)}. ${weatherNow(p)}.`)
    if (paint) {
      const parts = items.filter((i) => i.verb === "paint").map((i) => {
        const c = i.canvasId ? open.find((x) => x.id === i.canvasId) : undefined
        const what = c ? canvasWords(c, p.day) : `a fresh canvas of ${MOTIF_WORDS[i.motif!] ?? i.motif}`
        return `${BAND_WORDS[i.band]}, ${what}`
      })
      const cond = fam === "mist" ? "If the mist holds" : fam === "sun" ? "If the sun stays" : fam === "grey" ? "If it stays grey" : fam === "broken" ? "If the clouds keep moving" : "If it clears"
      lines.push(`${cond}: ${parts.join("; ")}.`)
      if (items.some((i) => i.verb === "garden")) lines.push("The garden at the end of the day.")
    } else if (fam === "rain") {
      rest = "rain"
      lines.push(pick(r, ["No painting today. The studio, and the newspapers.", "Nothing to be done outside. The studio, and patience.", "A day lost to the rain. I will look over the canvases."]))
    } else if (n.frustration > 0.6) {
      rest = "frustration"
      lines.push(pick(r, ["I will not touch a brush today. Everything I did this week is bad.", "No painting. I need a day away from it before I ruin more.", "Leave it all alone today."]))
    } else if (n.energy < 0.4) {
      rest = "tired"
      lines.push(pick(r, ["Tired. A day in the garden, and no painting.", "I will rest today; the pond can wait."]))
    } else {
      rest = "off"
      lines.push(pick(r, ["No painting today. I will walk round the pond and look.", "A day off. The garden first.", "I will let the canvases rest today."]))
    }
    lines.push("Lunch at half past eleven.")
    return { paint, items, text: lines.join(" "), mind: "simple", family: fam, ...(rest ? { rest } : {}) }
  }

  async decide(p: Perception): Promise<Decision> {
    const r = seeded(`decide:${p.at}:${p.place}`)
    const n = p.needs
    type Opt = { verb: Decision["verb"]; target?: string; minutes: number; u: number; reason: string }
    const opts: Opt[] = []
    const bed = p.events.includes("bedtime")
    const meal = p.events.find((e) => e.startsWith("meal:"))
    // the night: his bed until his hour for rising
    if (bed || (!p.daylight && p.minute < 6 * 60)) {
      opts.push({ verb: "rest", target: "bed", minutes: 0, u: 3, reason: bed ? "Bedtime." : "Still dark." })
      if (bed && !p.wroteToday && n.energy > 0.2) opts.push({ verb: "write", target: "studio", minutes: 20, u: 2.9, reason: "A few lines before bed." })
      return this.pickDecision(r, opts)
    }
    if (meal) {
      const which = meal.slice(5)
      opts.push({ verb: "eat", target: "dining-room", minutes: which === "lunch" ? 50 : which === "dinner" ? 60 : 25, u: which === "lunch" ? 2.2 : 1.4 + n.hunger, reason: which === "lunch" ? "Lunch at half past eleven, as always." : which === "dinner" ? "Dinner." : "Breakfast." })
    }
    const outside = p.sky !== "heavy rain" && p.sky !== "storm"
    const plan = p.plan
    const planned = plan?.items.find((i) => i.band === p.band)
    if (canPaintNow(p) && n.energy > 0.12) {
      let base = 0.55 + 0.5 * n.inspiration - 0.35 * n.frustration - 0.4 * Math.max(0, n.hunger - 0.5) - 0.6 * Math.max(0, n.strain - 0.5) - 0.5 * Math.max(0, 0.3 - n.energy)
      if (p.sky === "drizzle") base -= 0.3
      if (p.family === "mist") base += 0.15
      // A day planned without painting holds unless the sky has turned since the morning; then
      // he may change his mind, and says why. (Before this, a "no painting today" morning could
      // end in five sittings under the same white sky, which reads as nonsense in his journal.)
      // Whether a better sky turns the day is one decision per sky per day, not one at every
      // choice, or a turned sky would wear any resolve down by the afternoon.
      const better = !!plan && !plan.paint && plan.family !== undefined && plan.family !== p.family && SKY_PULL[p.family] > SKY_PULL[plan.family]
      const odds = TURN_ODDS[plan?.rest ?? "off"] * (n.energy < 0.3 ? 0.5 : 1)
      const turned = better && seeded(`turn:${p.day}:${p.family}`)() < odds
      if (plan && !plan.paint) base -= turned ? 0.35 : 1.2
      const why = turned ? `${CHANGED_MIND[p.family]} ` : plan && !plan.paint ? "I meant to leave the brushes alone today. I can't. " : ""
      if (p.paintedToday > 360) base -= 0.5
      if (p.band === "dawn" || p.band === "dusk") base -= 0.15
      // Not worth setting up the easel for a few minutes before the light goes or the bell rings.
      // (He went back to a canvas at 11:28 for two minutes before lunch in the second rehearsal.)
      if (Math.min(lightLeft(p.minute, p.sunset), p.nextBell?.in ?? Infinity) < 10) base -= 1
      const here = lightNow(p)
      for (const c of p.canvases) {
        if (c.status !== "in_progress" || c.putAway || !sameEffect(c.light, here)) continue
        let u = base + 0.25 + 0.2 * c.coverage
        if (planned?.canvasId === c.id) u += 0.35
        u += 0.3 * beliefStrength(p.beliefs, `best:${c.motif}:${p.band}`) - 0.3 * beliefStrength(p.beliefs, `poor:${c.motif}:${p.family}`)
        opts.push({ verb: "paint", target: `canvas:${c.id}`, minutes: 0, u, reason: `${why}The light is right for ${canvasWords(c, p.day)}.` })
      }
      for (const m of MOTIFS) {
        let u = base + 0.02 + r() * 0.08
        if (planned?.verb === "paint" && planned.motif === m.id && !planned.canvasId) u += 0.35
        // a canvas already going in this light at this motif wants finishing first
        if (p.canvases.some((c) => c.status === "in_progress" && c.motif === m.id && sameEffect(c.light, here))) u -= 0.3
        u += 0.3 * beliefStrength(p.beliefs, `best:${m.id}:${p.band}`) - 0.3 * beliefStrength(p.beliefs, `poor:${m.id}:${p.family}`)
        if (p.canvases.filter((c) => c.status === "in_progress").length >= 12) u -= 0.4
        opts.push({ verb: "paint", target: `motif:${m.id}`, minutes: 0, u, reason: `${why}A new canvas: ${MOTIF_WORDS[m.id]} ${BAND_WORDS[p.band]}, in ${FAMILY_WORDS[p.family]}.` })
      }
    }
    if (p.daylight && outside) {
      const m = pick(r, MOTIFS)
      opts.push({ verb: "sketch", target: m.id, minutes: 20 + Math.floor(r() * 20), u: 0.12 + 0.3 * n.inspiration - 0.2 * n.strain, reason: `A note of ${MOTIF_WORDS[m.id]} in the sketchbook.` })
      opts.push({ verb: "look", target: pick(r, MOTIFS).id, minutes: 10 + Math.floor(r() * 15), u: 0.12 + 0.15 * n.inspiration, reason: "To see what the light is doing on the water." })
      opts.push({ verb: "garden", target: "water-garden", minutes: 30 + Math.floor(r() * 30), u: 0.18 + 0.35 * n.frustration + (planned?.verb === "garden" ? 0.3 : 0) - (p.family === "rain" ? 0.2 : 0), reason: "To see to the pond with the gardener." })
      opts.push({ verb: "walk", target: "water-garden", minutes: 20 + Math.floor(r() * 20), u: 0.15 + 0.2 * n.inspiration + (planned?.verb === "walk" ? 0.3 : 0), reason: "A turn round the pond." })
    }
    const canvasesToSee = p.canvases.filter((c) => c.status === "in_progress" || c.status === "abandoned")
    if (canvasesToSee.length) opts.push({ verb: "look", target: "studio", minutes: 20 + Math.floor(r() * 20), u: 0.08 + 0.3 * n.frustration + (planned?.verb === "look" ? 0.3 : 0), reason: "To look over the canvases in the studio." })
    // A canvas he cannot bear: the worse it is and the blacker his temper, the likelier.
    for (const c of p.canvases) {
      if (c.status !== "abandoned" && !(c.status === "in_progress" && c.sittings >= 4 && c.error > JUDGE.poor)) continue
      const badness = clamp((c.error - JUDGE.good) / (JUDGE.poor - JUDGE.good + 0.02))
      const u = (n.frustration - 0.5) * 1.6 * badness - 0.1
      if (u > -0.2) opts.push({ verb: "destroy", target: `canvas:${c.id}`, minutes: 15, u, reason: `${canvasWords(c, p.day)[0].toUpperCase()}${canvasWords(c, p.day).slice(1)} is beyond saving.` })
    }
    opts.push({ verb: "rest", target: p.place === "water-garden" ? "studio" : p.place, minutes: 30 + Math.floor(r() * 40), u: 0.12 + 0.9 * Math.max(0, 0.45 - n.energy) + 0.35 * n.strain, reason: n.energy < 0.35 ? "Tired." : wetSky(p.sky) ? pick(r, ["Rain. The newspapers, and a cigarette.", "Rain on the windows. A cigarette and patience."]) : "A rest, and a cigarette." })
    // the day's journal, in the evening (see journalTime)
    if (!p.wroteToday && journalTime(p.minute, p.sunset)) opts.push({ verb: "write", target: "studio", minutes: 20 + Math.floor(r() * 20), u: 0.7, reason: "The day's notes." })
    if (!meal && n.hunger > 0.8) opts.push({ verb: "eat", target: "dining-room", minutes: 20, u: 0.5, reason: "Hungry." })
    return this.pickDecision(r, opts)
  }

  /**
   * What to do first, then which one. Choosing among all options at once let the number of
   * options decide: seven motifs at a low wish to paint added up to a one-in-seven chance
   * of a canvas on a day he had planned without one. Each verb now counts once, at its best.
   */
  private pickDecision(r: () => number, opts: { verb: Decision["verb"]; target?: string; minutes: number; u: number; reason: string }[]): Decision {
    const verbs = new Map<Decision["verb"], typeof opts>()
    for (const o of opts) verbs.set(o.verb, [...(verbs.get(o.verb) ?? []), o])
    const groups = [...verbs.values()].map((g) => ({ g, u: Math.max(...g.map((o) => o.u)) }))
    const o = choose(r, choose(r, groups).g)
    return { verb: o.verb, target: o.target, minutes: o.minutes, reason: o.reason, mind: "simple" }
  }

  async intend(p: Perception, motifId: string, view: ViewNote): Promise<PaintIntent> {
    const r = seeded(`intend:${p.at}:${motifId}`)
    const fam = p.family
    const band = p.band
    const n = p.needs
    const bandWarm: Record<Band, number> = { night: 0, dawn: 0.25, early: 0.2, mid: -0.05, late: 0.35, dusk: 0.4 }
    const famWarm: Record<Family, number> = { sun: 0.25, broken: 0.1, grey: -0.25, mist: -0.15, rain: -0.3, snow: -0.2 }
    const warmth = clamp(bandWarm[band] + famWarm[fam] + 0.6 * view.warmth + (r() - 0.5) * 0.2, -1, 1)
    const looseness = clamp(0.45 + (fam === "mist" ? 0.2 : fam === "rain" ? 0.15 : fam === "sun" ? -0.05 : 0) + 0.15 * (1 - n.energy) + 0.1 * n.frustration + (r() - 0.5) * 0.15 + 0.15 * beliefStrength(p.beliefs, `loose:${fam}`))
    const shadowViolet = clamp(0.45 + (view.shadowHue === "violet" ? 0.25 : view.shadowHue === "blue" ? 0.15 : 0) + (fam === "sun" ? 0.15 : fam === "grey" ? -0.1 : 0) + (r() - 0.5) * 0.1)
    const key = clamp((view.brightness - 0.5) * 2 + (fam === "mist" ? 0.35 : 0) - (band === "dusk" ? 0.3 : 0), -1, 1)
    const brokenness = clamp(0.55 + (fam === "sun" || fam === "broken" ? 0.15 : fam === "mist" ? -0.15 : 0) + (r() - 0.5) * 0.1)
    const impasto = clamp(0.45 + (fam === "sun" ? 0.2 : fam === "mist" ? -0.15 : 0) + 0.1 * n.inspiration)
    // mist and grey: the warm accents go; madder and cadmium carry what warmth there is
    const palette = fam === "mist" || fam === "grey" ? PALETTE_1903.filter((x) => x !== "vermilion") : PALETTE_1903
    const minutes = Math.round(band === "dawn" || band === "dusk" ? 40 + r() * 20 : band === "mid" ? 80 + r() * 40 : 60 + r() * 30)

    const after = this.afterWords(r, motifId, view, fam, band)
    const paletteWords =
      fam === "mist" ? "cobalt, madder, a little cadmium, much white"
        : fam === "grey" ? "ultramarine, viridian, madder and white"
        : fam === "sun" ? "cadmium, vermilion, cobalt and the violet"
        : fam === "snow" ? "white, cobalt, madder, a touch of cadmium"
        : "cobalt, viridian, cadmium, madder, white"
    const keyWords = key > 0.3 ? "High and pale." : key < -0.2 ? "Low and close." : ""
    const timeWords = minutes < 60 ? "Three quarters of an hour at most; it will not last." : minutes < 90 ? "An hour or so." : "Until lunch, if it holds."
    const text = `${MOTIF_WORDS[motifId] ?? motifId} ${BAND_WORDS[band]}, in ${FAMILY_WORDS[fam]}: after ${after}. ${paletteWords[0].toUpperCase()}${paletteWords.slice(1)}. ${keyWords} ${timeWords}`.replace(/\s+/g, " ").trim()
    return { motif: motifId, after, palette, minutes, warmth, looseness, shadowViolet, key, brokenness, impasto, text: text[0].toUpperCase() + text.slice(1), mind: "simple" }
  }

  private afterWords(r: () => number, motifId: string, v: ViewNote, fam: Family, band: Band): string {
    const where: Record<string, string[]> = {
      bridge: ["under the bridge", "under the arch", "in the water below the bridge"],
      willow: ["under the willow", "in the willow's reflection", "along the far bank"],
      length: ["down the length of the water", "between the willows", "at the far end"],
      surface: ["among the pads", "in the reflected sky", "between the pads"],
      east: ["under the bamboo", "at the east end", "in the still water by the willows"],
      edge: ["along the bank", "across the water", "at the water's edge"],
    }
    const place = pick(r, where[motifId] ?? ["in the water"])
    const options: string[] = []
    if (v.mist > 0.4) options.push(`the mist ${place}`, "the mist going off the water", "the pale envelope over everything")
    if (v.glare > 0.3) options.push("the glare off the water", "the light breaking on the water")
    if (v.shadowHue === "violet") options.push(`the violet in the shadows ${place}`)
    if (v.shadowHue === "blue") options.push(`the blue of the shadows ${place}`)
    if (v.ripple > 0.4) options.push("the reflections breaking up in the wind")
    if (v.ripple < 0.1 && v.mist < 0.4) options.push(`the stillness of the reflections ${place}`)
    if (fam === "grey") options.push(`the grey light, the same over everything`, `the pearl of a white sky ${place}`)
    if (band === "late" || band === "dusk") options.push(`the last warm light ${place}`)
    if (band === "dawn" || band === "early") options.push(`the first light ${place}`)
    if (fam === "snow") options.push("the blue of the snow in shadow")
    if (!options.length) options.push(`the colour of the light ${place}`)
    return pick(r, options)
  }

  async judge(p: Perception, s: StepBackNote): Promise<Judgement> {
    const r = seeded(`judge:${p.at}:${s.canvas.id}`)
    const n = p.needs
    const gain = s.before - s.error
    const mk = (verdict: Judgement["verdict"], words: string, extra: Partial<Judgement> = {}): Judgement => ({ verdict, words, mind: "simple", ...extra })
    if (p.events.some((e) => e === "meal:lunch")) return mk("stop", "The bell for lunch. Leave it.")
    if (!s.lightMatches) return mk("stop", pick(r, ["The light has changed; it is another picture now. Tomorrow, if it comes back.", "The effect has gone. Put it away until it returns.", "That light is over for today."]))
    if (!canPaintNow(p)) return mk("stop", wetSky(p.sky) ? "Rain on the canvas. In." : "The light has gone. In.")
    if (n.energy < 0.12 || n.strain > 0.85) return mk("stop", "My eyes are done for today.")
    if (n.hunger > 0.9) return mk("stop", "Starving. Enough.")
    // the plan has run its course: is it there?
    if (s.planDone && s.coverage > 0.97) {
      if (s.error <= JUDGE.good || (s.canvas.sittings >= 4 && s.error <= (JUDGE.good + JUDGE.poor) / 2)) {
        const sign = n.satisfaction > 0.3 || s.error <= JUDGE.good * 0.9 || r() < 0.6
        return mk("finish", sign ? pick(r, ["It is there. Dated it.", "Finished. I will put the date on it.", "Enough; any more would spoil it. Dated."]) : pick(r, ["Finished, but I will not date it. It is not right.", "I will not touch it again, nor sign it."]), { sign })
      }
      if (s.error > JUDGE.poor && s.canvas.sittings >= 5 && n.frustration > 0.55 && r() < 0.6) return mk("abandon", pick(r, ["It will not come. I am setting it aside.", "Hopeless. Turned to the wall.", "I have spoiled it. Enough of this one."]))
      return mk("change", pick(r, ["Not yet. Go over it again, looser.", "The whole thing is too tight. Again, more freely.", "Another pass, warmer in the lights."]), { change: { looser: 0.1, warmer: r() < 0.5 ? 0.1 : 0 } })
    }
    if (s.stepBacks >= 2 && gain < JUDGE.stall) {
      if (n.frustration > 0.6 && s.canvas.sittings >= 3 && s.error > JUDGE.poor && r() < 0.25) return mk("abandon", pick(r, ["It is going nowhere. I give it up.", "Dead. I will not go on with it."]))
      if (r() < 0.45) return mk("scrape", pick(r, ["That passage is dead. Scrape it off and start it again.", "The water is wrong; off with it.", "Scrape it down there and look again."]))
      return mk("change", pick(r, ["I am niggling. Bigger strokes.", "Too careful. Looser.", "Cooler in the shadows; it is all one colour."]), { change: { looser: 0.12, warmer: r() < 0.5 ? -0.1 : 0.05 } })
    }
    if (s.minutesThisSitting >= s.intendedMinutes) return mk("stop", pick(r, ["That will do for today.", "Enough for this sitting.", "Leave it there for today."]))
    return mk("continue", gain > 0.004 ? pick(r, ["It is coming. Go on.", "Better. Go on.", "Yes. Keep on."]) : pick(r, ["Not much better. Go on.", "Slow. Keep at it."]))
  }

  async reflect(p: Perception, d: DaySummary): Promise<Reflection> {
    const r = seeded(`reflect:${d.day}`)
    const beliefs = formBeliefs(d)
    const lines: string[] = []
    const painted = d.sittings.length
    if (!painted) lines.push(pick(r, ["No painting today.", "Not a stroke today.", "The brushes stayed clean today."]))
    else {
      const best = [...d.sittings].sort((a, b) => b.progress - a.progress)[0]
      const worst = [...d.sittings].sort((a, b) => a.progress - b.progress)[0]
      lines.push(`${painted === 1 ? "One sitting" : `${painted} sittings`} today.`)
      if (best.progress > 0.004) lines.push(`${cap(MOTIF_WORDS[best.motif] ?? best.motif)} ${BAND_WORDS[best.band]} came on.`)
      if (worst !== best && worst.progress < 0.0015) lines.push(`${cap(MOTIF_WORDS[worst.motif] ?? worst.motif)} would not move.`)
    }
    if (d.finished.length) lines.push(`Finished ${d.finished.join(", ")}.`)
    if (d.abandoned.length) lines.push(`Gave up ${d.abandoned.join(", ")}.`)
    if (d.destroyed.length) lines.push(`Destroyed ${d.destroyed.join(", ")}. Better gone.`)
    const fresh = beliefs.filter((b) => !d.beliefs.some((x) => x.key === b.key))
    if (fresh.length) lines.push(`I see now: ${fresh[0].text[0].toLowerCase()}${fresh[0].text.slice(1)}`)
    else if (beliefs.length) lines.push(`Again: ${beliefs[0].text[0].toLowerCase()}${beliefs[0].text.slice(1)}`)
    if (d.needs.frustration > 0.65) lines.push(pick(r, ["I am worth nothing tonight.", "Everything I touch goes wrong."]))
    else if (d.needs.satisfaction > 0.65) lines.push(pick(r, ["A good day.", "Content, for once."]))
    return { text: lines.join(" "), beliefs, mind: "simple" }
  }

  async write(p: Perception, d: DaySummary): Promise<{ text: string; mind: "simple" }> {
    const r = seeded(`write:${p.at}`)
    const lines: string[] = [`${weekday(d.day)}, ${d.worldDate}.`]
    if (d.weatherLines.length) lines.push(cap(uniq(d.weatherLines).slice(0, 3).join("; then ")) + ".")
    const byMotif = new Map<string, number>()
    for (const s of d.sittings) byMotif.set(s.motif, (byMotif.get(s.motif) ?? 0) + s.minutes)
    if (byMotif.size) {
      const parts = [...byMotif.entries()].map(([m, min]) => `${MOTIF_WORDS[m] ?? m} (${min >= 90 ? `${Math.round(min / 60)} hours` : `${min} minutes`})`)
      lines.push(`Worked at ${parts.join(", ")}.`)
    } else lines.push(pick(r, ["Did not paint.", "No work today."]))
    const mem = d.memories.filter((m) => m.importance >= 5 && m.kind !== "plan").slice(-2)
    for (const m of mem) lines.push(m.text)
    if (d.needs.frustration > 0.6) lines.push(pick(r, ["Black mood.", "Disgusted with myself.", "Nothing will come."]))
    else if (d.needs.inspiration > 0.65) lines.push(pick(r, ["I want to be at it again at first light.", "Tomorrow, early."]))
    return { text: lines.join(" "), mind: "simple" }
  }
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)]
}

/**
 * Beliefs from what his sittings have shown him: which motifs come best in which light, and
 * which kinds of weather do not suit a motif. Each needs at least two sittings behind it and a
 * clear difference from the rest; its strength grows with the evidence. Beliefs that the evidence
 * no longer supports come back with a lower strength and fade out.
 */
export function formBeliefs(d: DaySummary): Reflection["beliefs"] {
  const out: Reflection["beliefs"] = []
  const H = d.history
  if (H.length < 3) return out
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
  const all = mean(H.map((h) => h.progress))
  const scale = Math.max(0.002, mean(H.map((h) => Math.abs(h.progress - all))))
  const groups = new Map<string, typeof H>()
  for (const h of H) {
    for (const k of [`best:${h.motif}:${h.band}`, `poor:${h.motif}:${h.family}`, `weather:${h.family}`]) {
      const g = groups.get(k) ?? []
      g.push(h)
      groups.set(k, g)
    }
  }
  for (const [key, g] of groups) {
    if (g.length < 2) continue
    const effect = (mean(g.map((h) => h.progress)) - all) / scale
    const support = Math.min(1, g.length / 6)
    const days = uniq(g.map((h) => h.day))
    const [kind, a, b] = key.split(":")
    if (kind === "best" && effect > 0.5) {
      const season = seasonName(d.day)
      out.push({ key, kind: "belief", strength: round2(Math.min(1, effect * 0.4) * support + 0.1), evidence: days, text: `${cap(MOTIF_WORDS[a] ?? a)} comes best ${BAND_WORDS[b as Band]} in ${season}.` })
    } else if (kind === "poor" && effect < -0.6) {
      out.push({ key, kind: "belief", strength: round2(Math.min(1, -effect * 0.4) * support + 0.1), evidence: days, text: `${cap(FAMILY_WORDS[b as Family])} does nothing for ${MOTIF_WORDS[a] ?? a}.` })
    } else if (kind === "weather" && Math.abs(effect) > 0.5 && days.length >= 2) {
      const good = effect > 0
      out.push({ key, kind: "habit", strength: round2(Math.min(1, Math.abs(effect) * 0.3) * support + 0.1) * (good ? 1 : -1), evidence: days, text: good ? `Days of ${FAMILY_WORDS[a as Family]} are good working days.` : `Days of ${FAMILY_WORDS[a as Family]} come to little.` })
    }
  }
  return out.sort((x, y) => Math.abs(y.strength) - Math.abs(x.strength)).slice(0, 6)
}

function seasonName(day: string): string {
  const m = Number(day.slice(5, 7))
  return m <= 2 || m === 12 ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "autumn"
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}
