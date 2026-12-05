// The site's colour ramps, generated rather than picked (better-colors). Prints the CSS primitives,
// the hex mirrors for the image routes (Satori can't read CSS variables) and every text pair's
// WCAG contrast. The anchors come from his paintings (k-means over three finished canvases):
// the wall is the violet of his shadows (hue 290), the accent the viridian of the bridge (hue 160),
// and the error colour the vermilion of his "1903" (hue 30), used only on /health.
//
//   node scripts/design/palette.mjs
import { clampChroma, formatHex, converter, wcagContrast } from "culori"

const ok = converter("oklch")
// one hue held end to end; chroma peaks mid-ramp and falls toward both ends
function ramp(name, hue, steps, peak, ends) {
  const ls = Object.values(steps), lo = Math.min(...ls), hi = Math.max(...ls)
  return Object.fromEntries(Object.entries(steps).map(([k, l]) => {
    const t = (l - lo) / (hi - lo)                    // 0..1 along the ramp
    const c = ends + (peak - ends) * Math.sin(Math.PI * Math.min(1, Math.max(0, t)))
    const col = clampChroma({ mode: "oklch", l, c, h: hue }, "oklch")
    return [`${name}-${k}`, col]
  }))
}

// the dusk ramp: wall at 900, text at 100 (a single dark scheme: see DESIGN.md)
const dusk = ramp("dusk", 290, { 50: 0.965, 100: 0.925, 200: 0.875, 300: 0.8, 400: 0.735, 500: 0.6, 600: 0.5, 700: 0.42, 800: 0.355, 850: 0.315, 900: 0.275, 950: 0.235 }, 0.03, 0.012)
const viridian = ramp("viridian", 160, { 200: 0.88, 300: 0.82, 400: 0.76, 500: 0.68, 600: 0.58 }, 0.1, 0.06)
const vermilion = ramp("vermilion", 30, { 300: 0.8, 400: 0.74, 500: 0.66 }, 0.15, 0.1)
const all = { ...dusk, ...viridian, ...vermilion }

const css = (c) => `oklch(${c.l.toFixed(3)} ${c.c.toFixed(3)} ${(c.h ?? 0).toFixed(0)})`
console.log("/* primitives (scripts/design/palette.mjs) */")
for (const [k, c] of Object.entries(all)) console.log(`  --${k}: ${css(c)}; /* ${formatHex(c)} */`)

console.log("\n// lib/design.ts hex mirrors")
console.log(JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, c]) => [k, formatHex(c)])), null, 1))

const pairs = [
  ["body text on wall", "dusk-100", "dusk-900"],
  ["body text on raised", "dusk-100", "dusk-850"],
  ["secondary text on wall", "dusk-300", "dusk-900"],
  ["muted text on wall", "dusk-400", "dusk-900"],
  ["muted text on raised", "dusk-400", "dusk-850"],
  ["muted text on hover fill", "dusk-400", "dusk-800"],
  ["link on wall", "viridian-300", "dusk-900"],
  ["link on raised", "viridian-300", "dusk-850"],
  ["primary-foreground on primary", "dusk-950", "viridian-400"],
  ["primary-foreground on primary-hover", "dusk-950", "viridian-300"],
  ["error text on wall", "vermilion-400", "dusk-900"],
  ["error text on raised", "vermilion-400", "dusk-850"],
  ["(3:1) slider track on wall", "dusk-500", "dusk-900"],
  ["(3:1) slider range on wall", "viridian-400", "dusk-900"],
  ["(3:1) focus ring on wall", "viridian-300", "dusk-900"],
  ["(3:1) hairline on wall (decorative)", "dusk-700", "dusk-900"],
]
console.log("\ncontrast (WCAG 2)")
for (const [label, fg, bg] of pairs) console.log(`  ${wcagContrast(all[fg], all[bg]).toFixed(2)}  ${label}  (${fg} on ${bg})`)
