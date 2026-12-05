// The stroke log is the painting's proof: replaying it must reproduce the stored image exactly.
// Tolerance: zero. Every byte of the RGBA must match, because the replay path uses only
// deterministic arithmetic (no Math.exp, pow or trig), so V8 in Node and in the browser agree.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { PaintCanvas } from "../lib/engine/canvas"
import { LogWriter, VERSION, readLog } from "../lib/engine/log"
import { DEFAULT_INTENT, PaintJob, Target } from "../lib/engine/painter"
import { applyEvents, renderLog, replay } from "../lib/engine/replay"

const W = 192
const H = 144

/** a small scene: sky over a dark bank over water, with a pale disc */
function scene(): Uint8Array {
  const px = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3
      const disc = (x - 130) ** 2 + (y - 40) ** 2 < 300
      const sky = y < 50
      const bank = y >= 50 && y < 80
      px[i] = disc ? 240 : sky ? 150 : bank ? 60 : 70 + ((x * 3) % 40)
      px[i + 1] = disc ? 230 : sky ? 180 : bank ? 90 : 110
      px[i + 2] = disc ? 200 : sky ? 230 : bank ? 50 : 150
    }
  return px
}

function sha(b: Uint8Array): string {
  return createHash("sha256").update(b).digest("hex")
}

function paintSmall(): { bytes: Uint8Array; job: PaintJob } {
  const intent = { ...DEFAULT_INTENT, seed: 7 }
  const target = new Target({ w: W, h: H, data: scene(), channels: 3 }, W, H, 1, intent)
  const log = new LogWriter({ version: VERSION, canonW: W, canonH: H, seed: intent.seed })
  const canvas = new PaintCanvas(W, H, 1)
  const job = new PaintJob(log, canvas, target, intent, { pass: 0, strokesInPass: 0, scans: 0 }, 1)
  // two sittings on different days, in chunks, the way the tick paints
  job.session(0, 9 * 60)
  for (let i = 0; i < 3; i++) job.paint(150)
  job.session(1, 9 * 60)
  for (let i = 0; i < 3; i++) job.paint(150)
  return { bytes: log.bytes(), job }
}

test("a replay reproduces the stored image byte for byte", () => {
  const { bytes } = paintSmall()
  const stored = renderLog(bytes)
  assert.ok(stored.strokes > 300, `painted ${stored.strokes} strokes`)
  const again = renderLog(Uint8Array.from(bytes))
  assert.equal(sha(again.rgba), sha(stored.rgba))
})

test("the canvas he painted on is the canvas the log replays to", () => {
  const { bytes, job } = paintSmall()
  const mine = new Uint8Array(W * H * 4)
  job.canvas.render(mine)
  const { canvas } = replay(bytes)
  const theirs = new Uint8Array(W * H * 4)
  canvas.render(theirs)
  assert.equal(sha(theirs), sha(mine))
})

test("a timelapse stepped in uneven chunks ends on the stored image", () => {
  const { bytes } = paintSmall()
  const stored = renderLog(bytes)
  const { header, events } = readLog(bytes)
  const canvas = new PaintCanvas(header.canonW, header.canonH, 1)
  // walk the events the way the browser does: a few strokes per frame, resuming where it stopped
  let at = 0
  let painted = 0
  const step = [1, 37, 113, 5]
  for (let k = 0; at < events.length; k++) {
    const want = step[k % step.length]
    let n = 0
    while (at < events.length && n < want) {
      const e = events[at++]
      if (e.type === "stroke") n++
      applyEvents(canvas, [e], 0, 1)
    }
    painted += n
  }
  assert.equal(painted, stored.strokes)
  const rgba = new Uint8Array(canvas.w * canvas.h * 4)
  canvas.render(rgba)
  assert.equal(sha(rgba), sha(stored.rgba))
})

test("a log painted under another engine version is refused, not misrendered", () => {
  const { bytes } = paintSmall()
  const old = Uint8Array.from(bytes)
  old[4] = VERSION - 1
  assert.throws(() => renderLog(old), /version/)
})
