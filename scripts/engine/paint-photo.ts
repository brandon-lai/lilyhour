// Phase 0: paint the fixed photos of the pond and garden with the engine, and check the logs.
//
//   npx tsx scripts/engine/paint-photo.ts [--out dir] [--crops --src dir] [ids...]
//
// The inputs are the committed 1024x768 crops in phase0/photos (credits in its ATTRIBUTION.md);
// --crops rebuilds them from the full-size Commons originals in --src. For each photo: paint it
// in chunks the way a tick would, render the log at full size, replay it a second time from the
// bytes alone, and check both renders hash the same (tolerance: zero, byte for byte).
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import path from "node:path"
import sharp from "sharp"
import { PaintCanvas } from "../../lib/engine/canvas"
import { LogWriter, VERSION } from "../../lib/engine/log"
import { DEFAULT_INTENT, PaintJob, Target, type Intent } from "../../lib/engine/painter"
import { renderLog } from "../../lib/engine/replay"

const PHOTOS = "phase0/photos"
const TEST_SET = ["pond-willow-reflection", "pond-willows", "pond-lilypads", "garden-blossom", "garden-allee", "garden-house"]
const W = 1024
const H = 768
const SCALE = 0.5

async function main() {
  const args = process.argv.slice(2)
  let out = "/tmp/lh-p0/run"
  let crops = false
  let src = "/tmp/lh-research/src"
  const ids: string[] = []
  const overrides: Partial<Intent> = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") out = args[++i]
    else if (args[i] === "--crops") crops = true
    else if (args[i] === "--src") src = args[++i]
    else if (args[i].startsWith("--")) {
      const [k, v] = args[i].slice(2).split("=")
      ;(overrides as Record<string, number>)[k] = Number(v)
    } else ids.push(args[i])
  }
  mkdirSync(out, { recursive: true })
  const list = ids.length ? ids : TEST_SET
  const summary: Record<string, unknown>[] = []
  for (const [n, id] of list.entries()) {
    if (crops) {
      mkdirSync(PHOTOS, { recursive: true })
      await sharp(path.join(src, `${id}.jpg`)).rotate().resize(W, H, { fit: "cover", position: "centre" }).removeAlpha()
        .jpeg({ quality: 92, mozjpeg: true }).toFile(path.join(PHOTOS, `${id}.jpg`))
    }
    const crop = await sharp(path.join(PHOTOS, `${id}.jpg`)).resize(W, H).removeAlpha().raw().toBuffer()
    // the seed belongs to the photo, so any subset of the set reproduces the same paintings
    const at = TEST_SET.indexOf(id)
    const intent: Intent = { ...DEFAULT_INTENT, seed: 1000 + (at >= 0 ? at : TEST_SET.length + n), ...overrides }
    const t0 = performance.now()
    const target = new Target({ w: W, h: H, data: crop, channels: 3 }, W, H, SCALE, intent)
    const log = new LogWriter({ version: VERSION, canonW: W, canonH: H, seed: intent.seed })
    const canvas = new PaintCanvas(W, H, SCALE)
    const job = new PaintJob(log, canvas, target, intent, { pass: 0, strokesInPass: 0, scans: 0 }, 1)
    // He works a canvas in sittings of about two and a half hours, as long as one light lasts,
    // and comes back the next day; yesterday's paint is touch-dry and takes new paint on top.
    const SITTING = 150 * 60
    let day = 0
    let inSitting = 0
    job.session(day, 9 * 60)
    const chunks: number[] = []
    let seconds = 0
    let finished = false
    while (!finished) {
      if (inSitting >= SITTING) {
        day++
        inSitting = 0
        job.session(day, 9 * 60)
      }
      const c0 = performance.now()
      const r = job.paint(400)
      chunks.push(performance.now() - c0)
      seconds += r.seconds
      inSitting += r.seconds
      finished = r.finished || r.strokes === 0
    }
    const planMs = performance.now() - t0
    const back = job.stepBack()
    const bytes = log.bytes()
    const r0 = performance.now()
    const a = renderLog(bytes)
    const renderMs = performance.now() - r0
    const b = renderLog(Uint8Array.from(bytes))
    const ha = createHash("sha256").update(a.rgba).digest("hex")
    const hb = createHash("sha256").update(b.rgba).digest("hex")
    if (ha !== hb) throw new Error(`${id}: replay differs from first render`)
    await sharp(Buffer.from(a.rgba), { raw: { width: a.width, height: a.height, channels: 4 } }).png().toFile(path.join(out, `${id}.png`))
    writeFileSync(path.join(out, `${id}.lhsl.gz`), gzipSync(bytes, { level: 9 }))
    const row = {
      id,
      strokes: a.strokes,
      piles: log.pileParts.length,
      logBytes: bytes.length,
      gzBytes: gzipSync(bytes, { level: 9 }).length,
      planMs: Math.round(planMs),
      maxChunkMs: Math.round(Math.max(...chunks)),
      renderMs: Math.round(renderMs),
      simMinutes: Math.round(seconds / 60), days: day + 1,
      coverage: +back.coverage.toFixed(3),
      error: +back.error.toFixed(4),
      sha256: ha,
    }
    summary.push(row)
    console.log(JSON.stringify(row))
  }
  writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2))
  void readFileSync
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
