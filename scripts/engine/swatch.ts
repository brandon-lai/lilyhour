// A test sheet of marks: every tool, wet-in-wet, washes, dry brush, knife and scrape.
import sharp from "sharp"
import { LogWriter, TOOL, VERSION } from "../../lib/engine/log"
import { NP, pigmentIndex } from "../../lib/engine/km"
import { renderLog } from "../../lib/engine/replay"

function parts(mix: Record<string, number>): number[] {
  const p = new Array(NP).fill(0)
  for (const [id, f] of Object.entries(mix)) p[pigmentIndex(id)] = Math.round(f * 255)
  return p
}

async function main() {
  const W = 1024, H = 768
  const log = new LogWriter({ version: VERSION, canonW: W, canonH: H, seed: 1 })
  const blue = log.pile(parts({ lead_white: 0.6, cobalt_blue: 0.4 }))
  const yellow = log.pile(parts({ lead_white: 0.5, cadmium_yellow: 0.5 }))
  const green = log.pile(parts({ lead_white: 0.3, viridian: 0.4, cadmium_yellow: 0.3 }))
  const violet = log.pile(parts({ lead_white: 0.55, cobalt_violet: 0.25, ultramarine: 0.2 }))
  const red = log.pile(parts({ lead_white: 0.2, vermilion: 0.8 }))
  const dark = log.pile(parts({ ultramarine: 0.5, madder: 0.25, viridian: 0.25 }))
  const white = log.pile(parts({ lead_white: 1 }))
  const piles = [blue, yellow, green, violet, red, dark, white]
  log.session(0, 0)
  let seed = 1
  // rows: one per tool, strokes of each pile
  const tools = [TOOL.flat, TOOL.filbert, TOOL.round, TOOL.knife]
  tools.forEach((tool, row) => {
    piles.forEach((pile, k) => {
      const x = 40 + k * 130, y = 50 + row * 95
      log.stroke({ tool, x0: x, y0: y, x1: x + 50, y1: y - 10, x2: x + 100, y2: y + 5, width: 26, pile, load: 150, thin: 0, pressure: 160, seed: seed++ })
    })
  })
  // wet in wet: yellow strokes dragged through wet blue
  for (let i = 0; i < 6; i++) log.stroke({ tool: TOOL.flat, x0: 40 + i * 22, y0: 430, x1: 50 + i * 22, y1: 470, x2: 45 + i * 22, y2: 520, width: 24, pile: blue, load: 170, thin: 0, pressure: 150, seed: seed++ })
  for (let i = 0; i < 5; i++) log.stroke({ tool: TOOL.filbert, x0: 30, y0: 440 + i * 18, x1: 100, y1: 445 + i * 18, x2: 190, y2: 438 + i * 18, width: 14, pile: yellow, load: 140, thin: 0, pressure: 170, seed: seed++ })
  // thin washes of every pile
  piles.forEach((pile, k) => log.stroke({ tool: TOOL.flat, x0: 240 + k * 50, y0: 420, x1: 260 + k * 50, y1: 480, x2: 250 + k * 50, y2: 560, width: 44, pile, load: 60, thin: 200, pressure: 120, seed: seed++ }))
  // dry brush: long strokes with little paint
  for (let i = 0; i < 4; i++) log.stroke({ tool: TOOL.flat, x0: 620, y0: 430 + i * 30, x1: 760, y1: 420 + i * 30, x2: 960, y2: 440 + i * 30, width: 22, pile: piles[i], load: 45, thin: 0, pressure: 120, seed: seed++ })
  // new day: broken colour over dry paint, and a knife scrape
  log.session(1, 600)
  for (let i = 0; i < 40; i++) {
    const x = 60 + (i % 10) * 26 + (i % 3) * 4, y = 610 + Math.floor(i / 10) * 30
    log.stroke({ tool: TOOL.filbert, x0: x, y0: y, x1: x + 9, y1: y - 6, x2: x + 18, y2: y - 4, width: 11, pile: piles[i % 4], load: 160, thin: 0, pressure: 160, seed: seed++ })
  }
  log.stroke({ tool: TOOL.scrape, x0: 620, y0: 400, x1: 700, y1: 470, x2: 760, y2: 560, width: 30, pile: white, load: 0, thin: 0, pressure: 200, seed: seed++ })
  // impasto lights
  for (let i = 0; i < 10; i++) log.stroke({ tool: TOOL.round, x0: 420 + i * 30, y0: 640, x1: 430 + i * 30, y1: 620, x2: 440 + i * 30, y2: 610, width: 10, pile: white, load: 255, thin: 0, pressure: 200, seed: seed++ })
  const bytes = log.bytes()
  const t0 = performance.now()
  const { rgba, width, height } = renderLog(bytes)
  console.log("render ms", (performance.now() - t0).toFixed(0), "log bytes", bytes.length)
  await sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } }).png().toFile("/tmp/lh-p0/swatch.png")
}
main()
