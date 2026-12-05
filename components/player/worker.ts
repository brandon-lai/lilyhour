// The timelapse player's worker: it downloads a painting's stroke log, replays it with the same
// engine that painted it (half size, as the server painted), and draws onto the page's canvas
// through an OffscreenCanvas. Playing renders live. A scrub back shows a frame kept on the way
// (a JPEG of the canvas at that point). A scrub past anything played paints on to it, visibly.
// When the replay reaches the last stroke, the pixels are hashed and compared with the hash
// stored when he finished the painting.
import { Timelapse } from "../../lib/engine/timelapse"

export type ToWorker =
  | { type: "init"; url: string; canvas: OffscreenCanvas; halfSha: string | null; frames: number; playMs: number }
  | { type: "seek"; frame: number }
  | { type: "play" }
  | { type: "pause" }

export type FromWorker =
  | { type: "ready"; total: number; frames: number; sessions: number[] }
  | { type: "pos"; frame: number; strokes: number; playing: boolean; busy: boolean }
  | { type: "verified"; match: boolean | null }
  | { type: "error"; message: string }

interface Scope {
  postMessage(m: FromWorker): void
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null
  requestAnimationFrame?: (cb: (t: number) => void) => number
}
const scope = self as unknown as Scope
const post = (m: FromWorker) => scope.postMessage(m)

let tl: Timelapse | null = null
let total = 0
let frames = 1
let playMs = 24000
let halfSha: string | null = null
let ctx: OffscreenCanvasRenderingContext2D | null = null
let enc: OffscreenCanvas | null = null
let encCtx: OffscreenCanvasRenderingContext2D | null = null
let img: ImageData | null = null

/** keyframes, captured the first time the replay passes each frame boundary */
const keys: (Promise<Blob> | undefined)[] = []
let frontier = 0
let head = 0
let mode: "idle" | "play" | "seek" = "idle"
let seekFrame = 0
let lastT = 0
let scheduled = false
/** strokes per millisecond this device manages, measured as it goes */
let speed = 1
let shown: number | "live" = -1
let drawSeq = 0
let checked = false
let lastPosted = ""

const boundary = (k: number) => Math.round((k * total) / frames)
function frameAt(s: number): number {
  let k = Math.floor((s * frames) / Math.max(1, total))
  while (k > 0 && boundary(k) > s) k--
  while (k < frames && boundary(k + 1) <= s) k++
  return k
}

function drawLive() {
  if (!ctx || !img) return
  drawSeq++
  shown = "live"
  ctx.putImageData(img, 0, 0)
}

function drawKey(k: number) {
  const key = keys[k]
  if (shown === k || !key) return
  shown = k
  const seq = ++drawSeq
  key
    .then((b) => createImageBitmap(b))
    .then((bmp) => {
      if (seq === drawSeq) ctx?.drawImage(bmp, 0, 0)
      bmp.close()
    })
    .catch(() => {})
}

function capture(k: number) {
  if (keys[k] || !encCtx || !enc || !img) return
  encCtx.putImageData(img, 0, 0)
  // convertToBlob copies the pixels when called, so the next strokes can go straight on
  keys[k] = enc.convertToBlob({ type: "image/jpeg", quality: 0.88 })
  if (k > frontier) frontier = k
}

function verify() {
  if (checked || !tl) return
  checked = true
  if (!halfSha) return post({ type: "verified", match: null })
  const want = halfSha
  crypto.subtle
    .digest("SHA-256", tl.rgba as Uint8ClampedArray<ArrayBuffer>)
    .then((d) => {
      const hex = Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("")
      post({ type: "verified", match: hex === want })
    })
    .catch(() => post({ type: "verified", match: null }))
}

/** Paint on towards `to` strokes for at most `budget` ms, keeping a frame at every boundary. */
function run(to: number, budget: number) {
  if (!tl) return
  const t0 = performance.now()
  while (tl.strokes < to) {
    const next = boundary(frameAt(tl.strokes) + 1)
    const n = Math.max(1, Math.min(to - tl.strokes, next - tl.strokes, Math.ceil(speed * 4)))
    const ts = performance.now()
    tl.advance(n)
    const dt = performance.now() - ts
    if (dt > 0.5) speed = 0.7 * speed + 0.3 * (n / dt)
    if (tl.strokes === boundary(frameAt(tl.strokes))) capture(frameAt(tl.strokes))
    if (tl.strokes >= total) verify()
    if (performance.now() - t0 >= budget) break
  }
}

function report(busy = false) {
  if (!tl) return
  const playing = mode === "play"
  const frame = mode === "seek" ? seekFrame : frameAt(Math.floor(head))
  const msg = { type: "pos" as const, frame, strokes: Math.floor(head), playing, busy }
  const sig = `${frame}|${playing}|${busy}|${mode === "seek" ? msg.strokes : ""}`
  if (sig === lastPosted) return
  lastPosted = sig
  post(msg)
}

const raf: (cb: (t: number) => void) => void =
  typeof scope.requestAnimationFrame === "function" ? (cb) => scope.requestAnimationFrame!(cb) : (cb) => setTimeout(() => cb(performance.now()), 16)

function schedule() {
  if (scheduled) return
  scheduled = true
  raf(loop)
}

function loop(now: number) {
  scheduled = false
  if (!tl) return
  const dt = Math.min(64, Math.max(0, now - lastT))
  lastT = now
  if (mode === "seek") {
    const to = boundary(seekFrame)
    run(to, 24)
    head = tl.strokes
    drawLive()
    if (tl.strokes >= to) mode = "idle"
    report(mode === "seek")
    if (mode === "seek") schedule()
    return
  }
  if (mode !== "play") return
  const rate = total / playMs
  if (tl.strokes < Math.floor(head)) {
    // after a scrub back the replay restarts from the bare canvas; until it catches up with the
    // playhead, the playhead moves on through the frames kept the first time
    head = Math.min(head + dt * rate, boundary(frontier))
    run(Math.floor(head), 10)
    if (tl.strokes >= Math.floor(head)) {
      head = tl.strokes
      drawLive()
    } else drawKey(frameAt(Math.floor(head)))
  } else {
    const want = Math.min(total, head + dt * rate)
    run(Math.floor(want), 12)
    head = tl.strokes < Math.floor(want) ? tl.strokes : want
    drawLive()
  }
  if (tl.strokes >= total && Math.floor(head) >= total) {
    head = total
    mode = "idle"
  }
  report()
  if (mode === "play") schedule()
}

function seek(frame: number) {
  if (!tl) return
  const k = Math.max(0, Math.min(frames, Math.round(frame)))
  const s = boundary(k)
  if (s === tl.strokes) {
    mode = "idle"
    head = s
    drawLive()
  } else if (k <= frontier && keys[k]) {
    mode = "idle"
    head = s
    drawKey(k)
  } else {
    if (s < tl.strokes) tl.seek(0)
    mode = "seek"
    seekFrame = k
    lastT = performance.now()
    schedule()
  }
  report(mode === "seek")
}

function play() {
  if (!tl) return
  if (Math.floor(head) >= total) head = 0
  if (tl.strokes > Math.floor(head)) tl.seek(0)
  if (tl.strokes === Math.floor(head)) drawLive()
  mode = "play"
  lastT = performance.now()
  report()
  schedule()
}

async function init(m: Extract<ToWorker, { type: "init" }>) {
  try {
    const res = await fetch(m.url)
    if (!res.ok || !res.body) throw new Error(`The stroke log answered ${res.status}.`)
    const bytes = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())
    tl = new Timelapse(bytes, 0.5)
    total = tl.totalStrokes
    frames = Math.max(1, Math.min(m.frames, total))
    playMs = m.playMs
    halfSha = m.halfSha
    const { w, h } = tl.canvas
    m.canvas.width = w
    m.canvas.height = h
    ctx = m.canvas.getContext("2d", { alpha: false })
    enc = new OffscreenCanvas(w, h)
    encCtx = enc.getContext("2d", { alpha: false })
    if (!ctx || !encCtx) throw new Error("This browser cannot draw from a worker.")
    img = new ImageData(tl.rgba as Uint8ClampedArray<ArrayBuffer>, w, h)
    drawLive()
    capture(0)
    // where each sitting begins, in strokes, for the marks under the scrubber
    const sessions: number[] = []
    let n = 0
    for (const e of tl.events) {
      if (e.type === "stroke") n++
      else if (e.type === "session") sessions.push(n)
    }
    post({ type: "ready", total, frames, sessions })
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : String(e) })
  }
}

scope.onmessage = (e) => {
  const m = e.data
  if (m.type === "init") void init(m)
  else if (m.type === "seek") seek(m.frame)
  else if (m.type === "play") play()
  else if (m.type === "pause") {
    if (mode === "play") mode = "idle"
    report()
  }
}
