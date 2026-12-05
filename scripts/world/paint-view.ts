// Paint rendered views of the water garden with the engine, the way Phase 0 painted photos: in
// sittings across days, then replay the log from its bytes and check it matches (zero tolerance).
//
//   npx tsx scripts/world/paint-view.ts [--out dir] [--seed n] <scenario>--<motif> ...
//
// Writes the reference, the painting and the gzipped stroke log for each.
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import path from "node:path"
import sharp from "sharp"
import { PaintCanvas } from "../../lib/engine/canvas"
import { LogWriter, VERSION } from "../../lib/engine/log"
import { DEFAULT_INTENT, PaintJob, Target, type Intent } from "../../lib/engine/painter"
import { renderLog } from "../../lib/engine/replay"
import { atLocal } from "../../lib/world/clock"
import { motif } from "../../lib/world/garden"
import { envAt } from "../../lib/world/light"
import { cameraFor, hintsFor, renderView } from "../../lib/world/render"
import { SCENARIOS, steady } from "./scenarios"

const W = 1024
const H = 768
const SCALE = 0.5

async function main() {
  const args = process.argv.slice(2)
  let out = "/tmp/lh-p1/paint"
  let seed = 2000
  const jobs: string[] = []
  const overrides: Partial<Intent> = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") out = args[++i]
    else if (args[i] === "--seed") seed = Number(args[++i])
    else if (args[i].startsWith("--")) {
      const [k, v] = args[i].slice(2).split("=")
      ;(overrides as Record<string, number>)[k] = Number(v)
    } else jobs.push(args[i])
  }
  mkdirSync(out, { recursive: true })
  for (const [n, job] of jobs.entries()) {
    const [sid, mid] = job.split("--")
    const s = SCENARIOS.find((x) => x.id === sid)
    if (!s) throw new Error(`no scenario ${sid}`)
    const [hh, mm] = s.time.split(":").map(Number)
    const at = atLocal(s.day, hh * 60 + mm)
    const env = envAt(at, steady(at, s.w))
    const ww = W * SCALE
    const wh = H * SCALE
    const r0 = performance.now()
    const view = renderView(cameraFor(motif(mid)), env, ww, wh)
    const renderMs = performance.now() - r0
    const hints = hintsFor(view, ww, wh)
    const intent: Intent = { ...DEFAULT_INTENT, seed: seed + n, ...overrides }
    const t0 = performance.now()
    const target = new Target({ w: ww, h: wh, data: view.rgb, channels: 3 }, W, H, SCALE, intent, hints)
    const log = new LogWriter({ version: VERSION, canonW: W, canonH: H, seed: intent.seed })
    const canvas = new PaintCanvas(W, H, SCALE)
    const pj = new PaintJob(log, canvas, target, intent, { pass: 0, strokesInPass: 0, scans: 0 }, 1)
    const SITTING = 150 * 60
    let day = 0
    let inSitting = 0
    pj.session(day, 9 * 60)
    let seconds = 0
    let finished = false
    let maxChunk = 0
    while (!finished) {
      if (inSitting >= SITTING) {
        day++
        inSitting = 0
        pj.session(day, 9 * 60)
      }
      const c0 = performance.now()
      const r = pj.paint(400)
      maxChunk = Math.max(maxChunk, performance.now() - c0)
      seconds += r.seconds
      inSitting += r.seconds
      finished = r.finished || r.strokes === 0
    }
    const planMs = performance.now() - t0
    const back = pj.stepBack()
    const bytes = log.bytes()
    const a = renderLog(bytes)
    const b = renderLog(Uint8Array.from(bytes))
    const ha = createHash("sha256").update(a.rgba).digest("hex")
    const hb = createHash("sha256").update(b.rgba).digest("hex")
    if (ha !== hb) throw new Error(`${job}: replay differs from first render`)
    await sharp(Buffer.from(view.rgb), { raw: { width: ww, height: wh, channels: 3 } }).png().toFile(path.join(out, `${job}.ref.png`))
    await sharp(Buffer.from(a.rgba), { raw: { width: a.width, height: a.height, channels: 4 } }).png().toFile(path.join(out, `${job}.png`))
    writeFileSync(path.join(out, `${job}.lhsl.gz`), gzipSync(bytes, { level: 9 }))
    console.log(JSON.stringify({ job, strokes: a.strokes, renderMs: Math.round(renderMs), planMs: Math.round(planMs), maxChunkMs: Math.round(maxChunk), simMinutes: Math.round(seconds / 60), days: day + 1, coverage: +back.coverage.toFixed(3), error: +back.error.toFixed(4), gzKB: Math.round(gzipSync(bytes, { level: 9 }).length / 1024) }))
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
