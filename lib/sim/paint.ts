// A painting carried across ticks. The server keeps no canvas between ticks: each one replays the
// stroke log at working size, resumes the planner's saved place, paints a little against a fresh
// render of the scene, and appends the new strokes as one gzip chunk. At the end the whole log is
// rendered at full size once, hashed, encoded, and the chunks are folded into one log.
import { createHash } from "node:crypto"
import { gunzipSync, gzipSync } from "node:zlib"
import { PaintCanvas } from "../engine/canvas"
import { LogWriter, VERSION } from "../engine/log"
import { PaintJob, Target, type Intent, type SavedPlan } from "../engine/painter"
import { renderLog, replay } from "../engine/replay"
import { motif } from "../world/garden"
import type { Env } from "../world/light"
import { cameraFor, hintsFor, renderView, type View } from "../world/render"
import type { PaintIntent } from "../mind/types"
import type { Sql } from "./db"
import { strokeChunks, type CanvasRow } from "./store"

export const CANON_W = 1024
export const CANON_H = 768
/** the server paints on a half-size working canvas; the archive renders the log at full size */
export const WORK = 0.5
export const REF_W = CANON_W * WORK
export const REF_H = CANON_H * WORK

/** His hand: the habitual direction of his touch, and how strongly he keeps to it. */
export const HAND = { handAngle: -0.55, handWeight: 0.2 }

/**
 * How fast he works, in sim time: half Phase 0's seconds per stroke and 12 s to mix a fresh
 * colour. Calibrated on the rehearsal: at Phase 0's pace (about 3 s a stroke) a canvas needed
 * eight to fifteen hours at the easel, so in eight December days of matching light nothing was
 * finished. At this pace the plan takes four to six hours, three to six sittings, which is in
 * keeping with how he worked a motif across many short sessions as the light came back. It is
 * only time accounting: the strokes themselves are the same.
 */
export const PACE = { hand: 0.5, mixSeconds: 12 }

export function engineIntent(pi: Pick<PaintIntent, "warmth" | "looseness" | "shadowViolet" | "key" | "palette" | "brokenness" | "impasto">, seed: number): Intent {
  return { warmth: pi.warmth, looseness: pi.looseness, shadowViolet: pi.shadowViolet, key: pi.key, palette: pi.palette, brokenness: pi.brokenness, impasto: pi.impasto, ...HAND, seed }
}

/** His view from the easel at painting size: the reference he paints toward. */
export function referenceView(motifId: string, env: Env): View {
  return renderView(cameraFor(motif(motifId)), env, REF_W, REF_H)
}

export function targetFor(view: View, intent: Intent): Target {
  return new Target({ w: view.w, h: view.h, data: view.rgb, channels: 3 }, CANON_W, CANON_H, WORK, intent, hintsFor(view, view.w, view.h))
}

export interface LiveJob {
  canvasId: number
  job: PaintJob
  /** bytes of the log already stored, and the next chunk's number */
  savedLen: number
  seqNext: number
  motif: string
}

function concat(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export async function storedLog(sql: Sql, canvasId: number): Promise<{ bytes: Uint8Array; chunks: number }> {
  const chunks = await strokeChunks(sql, canvasId)
  return { bytes: concat(chunks.map((c) => new Uint8Array(gunzipSync(c.bytes)))), chunks: chunks.length ? chunks[chunks.length - 1].seq + 1 : 0 }
}

/** Put a canvas back on the easel: replay its log, take up the plan where it was left. */
export async function openJob(sql: Sql, c: CanvasRow, view: View, chunkSeed: number): Promise<LiveJob> {
  const intent = c.engine_intent as unknown as Intent
  const { bytes, chunks } = await storedLog(sql, c.id)
  const log = new LogWriter({ version: VERSION, canonW: CANON_W, canonH: CANON_H, seed: intent.seed }, bytes.length ? bytes : undefined)
  const canvas = bytes.length ? replay(bytes, { scale: WORK }).canvas : new PaintCanvas(CANON_W, CANON_H, WORK)
  const job = PaintJob.resume(log, canvas, targetFor(view, intent), intent, c.plan as unknown as SavedPlan, chunkSeed)
  job.hand = PACE.hand
  job.mixSeconds = PACE.mixSeconds
  return { canvasId: c.id, job, savedLen: bytes.length, seqNext: chunks, motif: c.motif }
}

/** The step's new strokes, if any, as the next chunk. Returns what to set once the step commits. */
export async function saveChunk(tx: Sql, lj: LiveJob): Promise<{ savedLen: number; seqNext: number }> {
  const bytes = lj.job.log.bytes()
  let { savedLen, seqNext } = lj
  if (bytes.length > savedLen) {
    const part = gzipSync(bytes.subarray(savedLen), { level: 6 })
    await tx`insert into public.canvas_strokes (canvas_id, seq, bytes) values (${lj.canvasId}, ${seqNext}, ${part})`
    savedLen = bytes.length
    seqNext++
  }
  await tx`update public.canvases set plan = ${tx.json(lj.job.snapshot() as never)}, strokes = ${lj.job.log.strokes}, engine_intent = ${tx.json(lj.job.intent as never)} where id = ${lj.canvasId}`
  return { savedLen, seqNext }
}

export function sha256(b: Uint8Array): string {
  return createHash("sha256").update(b).digest("hex")
}

/** The label every image carries in its metadata as well as on the page. */
export const IMAGE_NOTE = "AI simulation inspired by Claude Monet; not a work by Claude Monet. Painted stroke by stroke in Lilyhour."

export interface Finished {
  bytes: Uint8Array
  finalSha: string
  halfSha: string
  image: Buffer
  thumb: Buffer
  width: number
  height: number
  /** how far the archive's lossy image is from the exact replay */
  psnr: number
}

/**
 * A small WebP (base64) of an image, for a mind that can look: only the Copilot mind gets these,
 * so the simple mind's ticks never pay for the encoding.
 */
export async function lookImage(px: Uint8Array | Uint8ClampedArray, w: number, h: number, channels: 3 | 4): Promise<string> {
  const sharp = (await import("sharp")).default
  const buf = await sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: w, height: h, channels } })
    .removeAlpha()
    .resize(384, 288, { fit: "fill" })
    .webp({ quality: 72 })
    .toBuffer()
  return buf.toString("base64")
}

/** The canvas as it stands, and the scene now, for a step back. */
export async function stepBackLook(lj: LiveJob, env: Env): Promise<{ canvas: string; scene: string }> {
  const c = lj.job.canvas
  const rgba = new Uint8Array(c.w * c.h * 4)
  c.render(rgba)
  const view = referenceView(lj.motif, env)
  const [canvas, scene] = await Promise.all([lookImage(rgba, c.w, c.h, 4), lookImage(view.rgb, view.w, view.h, 3)])
  return { canvas, scene }
}

/**
 * Render a log for the archive: the exact full-size replay (hashed; the timelapse must end on
 * it), the half-size replay the browser checks against, and the encoded images.
 */
export async function renderForArchive(bytes: Uint8Array): Promise<Finished> {
  const sharp = (await import("sharp")).default
  const full = renderLog(bytes)
  const half = replay(bytes, { scale: WORK }).canvas
  const halfRgba = new Uint8Array(half.w * half.h * 4)
  half.render(halfRgba)
  const raw = { raw: { width: full.width, height: full.height, channels: 4 as const } }
  const exif = { IFD0: { ImageDescription: IMAGE_NOTE, Artist: "Lilyhour (AI simulation)", Copyright: "Lilyhour. Not a work by Claude Monet." } }
  const image = await sharp(Buffer.from(full.rgba), raw).removeAlpha().webp({ quality: 88, smartSubsample: true }).withExif(exif).toBuffer()
  const thumb = await sharp(Buffer.from(full.rgba), raw).removeAlpha().resize(512).webp({ quality: 82 }).withExif(exif).toBuffer()
  // what the lossy encoding costs, measured
  const back = await sharp(image).removeAlpha().raw().toBuffer()
  let se = 0
  for (let i = 0, j = 0; i < full.rgba.length; i += 4, j += 3) {
    for (let k = 0; k < 3; k++) {
      const d = full.rgba[i + k] - back[j + k]
      se += d * d
    }
  }
  const mse = se / (full.width * full.height * 3)
  const psnr = mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse)
  return { bytes, finalSha: sha256(full.rgba), halfSha: sha256(halfRgba), image, thumb, width: full.width, height: full.height, psnr: Math.round(psnr * 10) / 10 }
}

/** Fold the chunks into the canvas row with its archive images, and clear the chunks. */
export async function archive(tx: Sql, canvasId: number, f: Finished) {
  await tx`update public.canvases set log = ${gzipSync(f.bytes, { level: 9 })}, log_sha = ${sha256(f.bytes)}, final_sha = ${f.finalSha}, half_sha = ${f.halfSha},
    image = ${f.image}, thumb = ${f.thumb}, width = ${f.width}, height = ${f.height},
    note = concat_ws(' ', note, ${`archive webp PSNR ${f.psnr} dB against the exact replay.`}::text) where id = ${canvasId}`
  await tx`delete from public.canvas_strokes where canvas_id = ${canvasId}`
}
