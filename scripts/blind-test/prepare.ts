// Build one round's blind image set: every image the same size and format, shuffled, unlabelled.
//
//   npx tsx scripts/blind-test/prepare.ts --round 1 --engine <dir of {id}.png> --filter <dir of {id}.png>
//     --museum <dir of m-{museum id}.jpg> --out <dir> --key <key.json> [--seed n] [--ids a,b,...]
//
// Writes <out>/NN.jpg (only the images, so a judge given that folder sees nothing else) and the
// key mapping each file to its source. Prints the key's SHA-256, which is published before
// judging so the key can't change after the answers are in.
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import sharp from "sharp"

const W = 1024
const H = 768
const QUALITY = 88
const PHASE0_IDS = ["pond-willow-reflection", "pond-willows", "pond-lilypads", "garden-blossom", "garden-allee", "garden-house"]

function mulberry32(a: number) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Crop = [number, number, number, number]

async function toJpeg(file: string, crop?: Crop): Promise<Buffer> {
  let img = sharp(file).rotate()
  if (crop) {
    // museum photographs: keep only the painted surface (no frame, tacking edge or background)
    // and leave the signature out, since the engine's test paintings are unsigned
    const m = await img.metadata()
    const w = m.width!
    const h = m.height!
    img = sharp(await img.extract({ left: Math.round(w * crop[0]), top: Math.round(h * crop[1]), width: Math.round(w * crop[2]), height: Math.round(h * crop[3]) }).toBuffer())
  }
  const raw = await img.resize(W, H, { fit: "cover", position: "centre", kernel: "lanczos3" }).removeAlpha().toColourspace("srgb").raw().toBuffer()
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: QUALITY, mozjpeg: true, chromaSubsampling: "4:2:0" }).toBuffer()
}

async function main() {
  const args = process.argv.slice(2)
  const opt = (k: string) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? args[i + 1] : undefined
  }
  const round = opt("round") ?? "1"
  const engineDir = opt("engine")!
  const filterDir = opt("filter")!
  const museumDir = opt("museum")!
  const out = opt("out")!
  const keyPath = opt("key")!
  const seed = Number(opt("seed") ?? Date.now() % 2147483647)
  const ids = opt("ids")?.split(",") ?? PHASE0_IDS
  const museum = JSON.parse(readFileSync("docs/blind-test/museum.json", "utf8")) as { id: string; crop: Crop }[]

  const items: { kind: "engine" | "filter" | "museum"; source: string; file: string; crop?: Crop }[] = []
  for (const id of ids) items.push({ kind: "engine", source: id, file: path.join(engineDir, `${id}.png`) })
  for (const id of ids) items.push({ kind: "filter", source: id, file: path.join(filterDir, `${id}.png`) })
  for (const m of museum) items.push({ kind: "museum", source: m.id, file: path.join(museumDir, `m-${m.id}.jpg`), crop: m.crop })

  const rnd = mulberry32(seed)
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const key: Record<string, unknown>[] = []
  for (const [n, it] of items.entries()) {
    const name = `${String(n + 1).padStart(2, "0")}.jpg`
    const jpg = await toJpeg(it.file, it.crop)
    writeFileSync(path.join(out, name), jpg)
    key.push({ image: name, kind: it.kind, source: it.source, sha256: createHash("sha256").update(jpg).digest("hex") })
  }
  if (readdirSync(out).length !== items.length) throw new Error("output folder holds something other than the images")
  const keyJson = JSON.stringify({ round, seed, width: W, height: H, quality: QUALITY, items: key }, null, 2) + "\n"
  writeFileSync(keyPath, keyJson)
  console.log(JSON.stringify({ round, images: items.length, out, keySha256: createHash("sha256").update(keyJson).digest("hex") }))
}
main()
