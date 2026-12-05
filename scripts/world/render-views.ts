// Render every motif under a set of fixed conditions, to look at the renderer.
//
//   npx tsx scripts/world/render-views.ts [--out dir] [--w 512] [scenario ids...]
//
// Writes one PNG per motif and condition, and a contact sheet per condition.
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { atLocal } from "../../lib/world/clock"
import { MOTIFS } from "../../lib/world/garden"
import { envAt } from "../../lib/world/light"
import { cameraFor, renderView } from "../../lib/world/render"
import { SCENARIOS, steady } from "./scenarios"

async function main() {
  const args = process.argv.slice(2)
  let out = "/tmp/lh-p1/views"
  let W = 512
  const ids: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") out = args[++i]
    else if (args[i] === "--w") W = Number(args[++i])
    else ids.push(args[i])
  }
  const H = Math.round((W * 3) / 4)
  mkdirSync(out, { recursive: true })
  const motifIds = ids.filter((x) => MOTIFS.some((m) => m.id === x))
  const scen = SCENARIOS.filter((s) => !ids.length || ids.includes(s.id) || ids.every((x) => motifIds.includes(x)))
  const motifs = motifIds.length ? MOTIFS.filter((m) => motifIds.includes(m.id)) : MOTIFS
  const timings: Record<string, number> = {}
  for (const s of scen) {
    const [hh, mm] = s.time.split(":").map(Number)
    const at = atLocal(s.day, hh * 60 + mm)
    const env = envAt(at, steady(at, s.w))
    const tiles: { input: Buffer; left: number; top: number }[] = []
    for (const [k, m] of motifs.entries()) {
      const t0 = performance.now()
      const v = renderView(cameraFor(m), env, W, H)
      timings[`${s.id}/${m.id}`] = Math.round(performance.now() - t0)
      const png = await sharp(Buffer.from(v.rgb), { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()
      writeFileSync(path.join(out, `${s.id}--${m.id}.png`), png)
      tiles.push({ input: png, left: (k % 3) * W, top: Math.floor(k / 3) * H })
    }
    const rows = Math.ceil(motifs.length / 3)
    await sharp({ create: { width: W * Math.min(3, motifs.length), height: H * rows, channels: 3, background: { r: 20, g: 20, b: 20 } } })
      .composite(tiles)
      .png()
      .toFile(path.join(out, `sheet-${s.id}.png`))
    console.log(s.id, `mist=${env.mist.toFixed(2)} wet=${env.wet.toFixed(2)} snow=${env.snow.toFixed(2)} frost=${env.frost.toFixed(2)} elev=${env.sun.elevation.toFixed(1)}`, motifs.map((m) => timings[`${s.id}/${m.id}`]).join(" "))
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
