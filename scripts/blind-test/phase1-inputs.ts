// Inputs for the blind test's Phase 1 re-run (docs/blind-test/PREREGISTRATION.md, "The Phase 1
// re-run"). Reads the world's database and nothing else; writes nothing to it.
//
//   DATABASE_URL=<the world's database> npx tsx scripts/blind-test/phase1-inputs.ts <out-dir>
//   /tmp/lh-venv/bin/python scripts/blind-test/filter.py <out-dir>/views <out-dir>/filter
//   npx tsx scripts/blind-test/prepare.ts --round p1 --engine <out-dir>/engine --filter <out-dir>/filter ... --ids <printed ids>
//
// Engine: the first six paintings he finished, the ones finished live first, then the rehearsal's,
// each group in the order he finished them. Each is replayed from its stroke log at full size and
// stopped where the signature pass begins. The museum photographs have their signatures cropped
// out, because a signature is a label, so a dated painting is judged as it stood the moment before
// he dated it. An undated one is the stored painting itself.
//
// Filter control: the view he painted from at the start of his last sitting on each canvas,
// rendered by the world's own renderer with the weather he had then, at the judged size (1024 by
// 768; his working reference was the same view at 512 by 384). It is saved as a JPEG at quality 95,
// like Phase 0's photo crops, because filter.py reads JPEGs.
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import sharp from "sharp"

import { PASS } from "../../lib/engine/log"
import { Timelapse } from "../../lib/engine/timelapse"
import { db } from "../../lib/sim/db"
import { sha256 } from "../../lib/sim/paint"
import { loadWeather } from "../../lib/sim/weather"
import { motif } from "../../lib/world/garden"
import { envAt } from "../../lib/world/light"
import { cameraFor, renderView } from "../../lib/world/render"

const W = 1024
const H = 768

async function main() {
  const out = process.argv[2]
  if (!out) throw new Error("usage: phase1-inputs.ts <out-dir>")
  const sql = db()
  const rows = await sql<{ id: number; title: string; motif: string; ended_at: Date; signed: boolean | null; live: boolean; log: Buffer; final_sha: string }[]>`
    select c.id::int as id, c.title, c.motif, c.ended_at, c.signed, coalesce(c.ended_at >= w.live_since, false) as live, c.log, c.final_sha
    from public.canvases c cross join public.world w
    where w.id = 1 and c.status = 'finished' and c.log is not null
    order by coalesce(c.ended_at >= w.live_since, false) desc, c.ended_at, c.id
    limit 6`
  if (rows.length < 6) throw new Error(`only ${rows.length} finished paintings`)
  for (const d of ["engine", "views"]) mkdirSync(path.join(out, d), { recursive: true })

  const manifest = []
  for (const r of rows) {
    const name = `c${r.id}`
    const bytes = new Uint8Array(gunzipSync(r.log))
    const tl = new Timelapse(bytes, 1)
    // strokes before the last signature pass marker; the whole log when he left it undated
    let strokes = 0
    let beforeSignature = tl.totalStrokes
    for (const e of tl.events) {
      if (e.type === "stroke") strokes++
      else if (e.type === "pass" && e.pass === PASS.signature) beforeSignature = strokes
    }
    tl.seek(tl.totalStrokes)
    const wholeMatches = sha256(new Uint8Array(tl.rgba.buffer)) === r.final_sha
    if (!wholeMatches) throw new Error(`${name}: the replay does not reach the stored painting`)
    tl.seek(beforeSignature)
    await sharp(Buffer.from(tl.rgba.buffer), { raw: { width: tl.canvas.w, height: tl.canvas.h, channels: 4 } })
      .removeAlpha()
      .png()
      .toFile(path.join(out, "engine", `${name}.png`))

    const [last] = await sql<{ started_at: Date }[]>`
      select started_at from public.sittings where canvas_id = ${r.id} order by started_at desc, id desc limit 1`
    const at = new Date(last.started_at)
    const weather = await loadWeather(sql, at, at, { refresh: false })
    const env = envAt(at, weather.hours)
    const view = renderView(cameraFor(motif(r.motif)), env, W, H)
    await sharp(Buffer.from(view.rgb), { raw: { width: view.w, height: view.h, channels: 3 } })
      .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
      .toFile(path.join(out, "views", `${name}.jpg`))

    manifest.push({
      id: name,
      canvas: r.id,
      title: r.title,
      motif: r.motif,
      finished: new Date(r.ended_at).toISOString(),
      made: r.live ? "live" : "rehearsal (simulated days before he went live)",
      signed: !!r.signed,
      strokesJudged: beforeSignature,
      strokesTotal: tl.totalStrokes,
      viewAt: at.toISOString(),
      viewWeather: weather.source,
    })
    console.log(`${name} ${r.title}: ${r.live ? "live" : "rehearsal"}, ${beforeSignature}/${tl.totalStrokes} strokes, view at ${at.toISOString()} (${weather.source})`)
  }
  writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
  console.log(`ids ${manifest.map((m) => m.id).join(",")}`)
  await sql.end({ timeout: 2 })
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
