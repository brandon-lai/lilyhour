// Proves every archived painting replays from its stroke log to the stored image, bit for bit.
//
//   npx tsx scripts/sim/verify-archive.ts --db lilyhour_sim        (a local database)
//   DATABASE_URL=... npx tsx scripts/sim/verify-archive.ts          (any database, read only)
//
// For each canvas with an archived log it checks, with zero tolerance:
//   1. the log's sha-256 is the stored log_sha;
//   2. a whole replay at full size renders to final_sha (the archive image's source pixels);
//   3. the half-size replay the server paints on renders to half_sha;
//   4. the browser player's path (lib/engine/timelapse.ts at half size, its own pixel buffer
//      re-rendered batch by batch, advanced in uneven batches and scrubbed back once) ends on
//      half_sha too: the timelapse ends on the painting, at the size it is played.
// --full also runs the timelapse at full size against final_sha (the MP4 export's path); it is
// four times slower.
// It exits 1 on any mismatch.
import { gunzipSync } from "node:zlib"
import postgres from "postgres"
import { replay } from "../../lib/engine/replay"
import { Timelapse } from "../../lib/engine/timelapse"
import { sha256, WORK } from "../../lib/sim/paint"

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const url = process.env.DATABASE_URL ?? `postgres://localhost:5432/${arg("db") ?? "lilyhour_sim"}`
  const sql = postgres(url, { prepare: false, max: 2, onnotice: () => {} })
  const rows = await sql<{ id: number; title: string; status: string; log: Buffer; log_sha: string; final_sha: string; half_sha: string; strokes: number }[]>`
    select id::int as id, title, status, log, log_sha, final_sha, half_sha, strokes from public.canvases where log is not null order by id`
  let bad = 0
  for (const r of rows) {
    const t0 = performance.now()
    const bytes = new Uint8Array(gunzipSync(r.log))
    const checks: [string, boolean][] = []
    checks.push(["log", sha256(bytes) === r.log_sha])

    // the player's own pixel buffer, kept up to date stroke batch by stroke batch: uneven batches
    // as frames would be, then a scrub back to a third and on to the end
    const scales: [number, string][] = [[WORK, r.half_sha]]
    if (process.argv.includes("--full")) scales.push([1, r.final_sha])
    let strokes = 0
    for (const [scale, want] of scales) {
      const tl = new Timelapse(bytes, scale)
      let k = 0
      while (!tl.done) tl.advance(137 + ((k++ * 7919) % 900))
      tl.seek(Math.floor(tl.totalStrokes / 3))
      tl.seek(tl.totalStrokes)
      checks.push([`timelapse@${scale}`, sha256(new Uint8Array(tl.rgba.buffer)) === want])
      strokes = tl.totalStrokes
    }

    const half = replay(bytes, { scale: WORK }).canvas
    const halfRgba = new Uint8Array(half.w * half.h * 4)
    half.render(halfRgba)
    checks.push(["half", sha256(halfRgba) === r.half_sha])

    const full = replay(bytes).canvas
    const fullRgba = new Uint8Array(full.w * full.h * 4)
    full.render(fullRgba)
    checks.push(["final", sha256(fullRgba) === r.final_sha])

    const ok = checks.every(([, v]) => v)
    if (!ok) bad++
    console.log(`${ok ? "ok  " : "FAIL"} #${r.id} ${r.title} (${r.status}, ${strokes} strokes, ${Math.round(performance.now() - t0)} ms)${ok ? "" : " " + checks.filter(([, v]) => !v).map(([k]) => k).join(", ")}`)
  }
  console.log(`${rows.length} archived canvases, ${bad} failed; tolerance zero (sha-256 of the RGBA pixels)`)
  await sql.end()
  process.exit(bad ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
