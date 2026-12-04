// Encode a stroke log as an MP4 timelapse, and check that its last frame is the stored painting.
//
//   npx tsx scripts/engine/timelapse.ts <log.lhsl.gz> <out.mp4> [--seconds 20] [--fps 30]
//
// Needs ffmpeg on PATH. Every frame comes from the same incremental renderer the archive uses.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { renderLog } from "../../lib/engine/replay"
import { Timelapse } from "../../lib/engine/timelapse"

async function main() {
  const args = process.argv.slice(2)
  const files = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")))
  const opt = (k: string, d: number) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? Number(args[i + 1]) : d
  }
  const [input, output] = files
  if (!input || !output) throw new Error("usage: timelapse.ts <log.lhsl.gz> <out.mp4>")
  const seconds = opt("seconds", 20)
  const fps = opt("fps", 30)
  const raw = readFileSync(input)
  const bytes = new Uint8Array(input.endsWith(".gz") ? gunzipSync(raw) : raw)
  const t = new Timelapse(bytes)
  const W = t.canvas.w
  const H = t.canvas.h
  const frames = Math.max(2, Math.round(seconds * fps))
  const per = Math.max(1, Math.ceil(t.totalStrokes / frames))
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output], { stdio: ["pipe", "inherit", "inherit"] })
  const write = (buf: Uint8ClampedArray) =>
    new Promise<void>((res) => (ff.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)) ? res() : ff.stdin.once("drain", () => res())))
  const t0 = performance.now()
  for (let i = 0; i < Math.round(fps * 0.5); i++) await write(t.rgba)
  while (!t.done) {
    t.advance(per)
    await write(t.rgba)
  }
  for (let i = 0; i < fps * 2; i++) await write(t.rgba)
  ff.stdin.end()
  await new Promise<void>((res, rej) => ff.on("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}`)))))
  const last = createHash("sha256").update(t.rgba).digest("hex")
  const stored = createHash("sha256").update(renderLog(bytes).rgba).digest("hex")
  console.log(JSON.stringify({ input, output, strokes: t.totalStrokes, perFrame: per, ms: Math.round(performance.now() - t0), lastFrameIsPainting: last === stored }))
  if (last !== stored) process.exit(1)
}
main()
