// The water garden's look by date: a fixed calendar, not a growing simulation (that is Phase 2).
// Sources (SOURCES.md, "The water garden through the year"):
//  - water lilies flower from late June to September, best in July and August, opening in the
//    morning and closing at the end of the day (Fondation Monet visitor guide);
//  - wisteria flowers on the footbridge in May; the trellis went up with the 1901 enlargement
//    of the pond, so in 1903 the vine is young and its flowering thin (MFAH, Beck Collection);
//  - irises flower by the water in May and June;
//  - weeping willows leaf out in early March and are among the last to drop, in late November,
//    turning yellow first.
// Each value eases between dates, so no day looks different from the day before.

export interface Season {
  /** 0 bare .. 1 full leaf */
  willowLeaf: number
  /** 0 green .. 1 gold */
  willowGold: number
  deciduousLeaf: number
  deciduousGold: number
  /** lily pads on the water, 0 none .. 1 full colonies */
  pads: number
  /** 0 green .. 1 brown and rotting */
  padsBrown: number
  /** lily flowers in season, 0..1 (before the hour: they close at night) */
  lilies: number
  wisteriaLeaf: number
  wisteriaFlower: number
  irisLeaf: number
  irisFlower: number
  /** dead stalks standing at the edge in winter */
  reedsStraw: number
  /** azaleas and rhododendrons in flower */
  rhodoFlower: number
  /** 0 winter-dull .. 1 lush */
  grass: number
  /** the perennials in the beds by the paths in flower */
  beds: number
}

/** Fractional day of the year for a month and day (non-leap). */
function md(m: number, d: number): number {
  const start = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
  return start[m - 1] + d
}

/** 0 before a, rising to 1 at b, holding, then falling from c to 0 at d (dates as day of year). */
function window(doy: number, a: number, b: number, c: number, d: number): number {
  const ease = (t: number) => t * t * (3 - 2 * t)
  if (doy <= a || doy >= d) return 0
  if (doy < b) return ease((doy - a) / (b - a))
  if (doy <= c) return 1
  return ease((d - doy) / (d - c))
}

function ramp(doy: number, a: number, b: number): number {
  const t = Math.max(0, Math.min(1, (doy - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function seasonOf(doy: number): Season {
  return {
    willowLeaf: window(doy, md(3, 1), md(4, 10), md(11, 5), md(12, 1)),
    willowGold: Math.max(ramp(doy, md(10, 15), md(11, 15)), 1 - ramp(doy, md(3, 1), md(3, 25))),
    deciduousLeaf: window(doy, md(4, 1), md(5, 5), md(10, 25), md(11, 25)),
    deciduousGold: ramp(doy, md(9, 25), md(10, 30)),
    // a gardener kept the pond clean from a boat, so few dead pads stay through the winter
    pads: 0.03 + 0.97 * window(doy, md(4, 15), md(6, 10), md(9, 30), md(11, 20)),
    padsBrown: Math.max(ramp(doy, md(10, 1), md(11, 10)), 1 - ramp(doy, md(4, 15), md(5, 10))),
    lilies: window(doy, md(6, 18), md(7, 5), md(8, 31), md(9, 30)),
    wisteriaLeaf: window(doy, md(4, 20), md(5, 20), md(10, 15), md(11, 10)),
    wisteriaFlower: 0.6 * window(doy, md(4, 28), md(5, 10), md(5, 22), md(6, 5)),
    irisLeaf: window(doy, md(3, 15), md(4, 25), md(10, 1), md(11, 15)),
    irisFlower: window(doy, md(5, 5), md(5, 20), md(6, 5), md(6, 20)),
    reedsStraw: Math.max(ramp(doy, md(10, 1), md(11, 15)), 1 - ramp(doy, md(4, 1), md(5, 15))),
    rhodoFlower: window(doy, md(4, 25), md(5, 8), md(5, 25), md(6, 8)),
    grass: 0.35 + 0.65 * window(doy, md(3, 20), md(5, 1), md(9, 15), md(11, 15)),
    beds: window(doy, md(5, 1), md(6, 1), md(9, 10), md(10, 15)),
  }
}

/** Water lilies open through the day and close toward evening; 0..1 at this local minute. */
export function liliesOpen(minute: number): number {
  const t = minute / 60
  if (t < 8 || t > 18.5) return 0
  if (t < 10) return (t - 8) / 2
  if (t > 17) return (18.5 - t) / 1.5
  return 1
}

/** A few words for what the season shows, for his perception. */
export function seasonWords(s: Season, minute: number): string[] {
  const out: string[] = []
  if (s.willowLeaf < 0.1) out.push("the willows are bare, their twigs gold")
  else if (s.willowGold > 0.5) out.push("the willows are turning yellow")
  else if (s.willowLeaf < 0.9) out.push("the willows are coming into leaf")
  if (s.pads < 0.2) out.push(s.padsBrown > 0.5 ? "a few rotting pads on dark water" : "the first pads are rising")
  else if (s.pads < 0.7) out.push(s.padsBrown > 0.5 ? "the pads are browning and thinning" : "the pads are spreading")
  else out.push("the pond is covered in pads")
  if (s.lilies > 0.2) out.push(liliesOpen(minute) > 0.3 ? "the lilies are open" : "the lilies are closed")
  if (s.wisteriaFlower > 0.2) out.push("wisteria hangs from the bridge")
  if (s.irisFlower > 0.3) out.push("irises are out along the edge")
  if (s.rhodoFlower > 0.3) out.push("the azaleas are in flower")
  return out
}
