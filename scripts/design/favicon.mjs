// Builds app/favicon.ico from app/icon.svg, for browsers and crawlers that ask for /favicon.ico
// before reading the page's <link rel="icon">. PNG-compressed entries at 16, 32 and 48 px.
//
//   node scripts/design/favicon.mjs
import { readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"

const svg = readFileSync("app/icon.svg")
const sizes = [16, 32, 48]
const pngs = await Promise.all(sizes.map((s) => sharp(svg, { density: 72 * (s / 32) * 4 }).resize(s, s).png().toBuffer()))

const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // type: icon
header.writeUInt16LE(sizes.length, 4)
const entries = []
let offset = 6 + 16 * sizes.length
for (const [i, png] of pngs.entries()) {
  const e = Buffer.alloc(16)
  e.writeUInt8(sizes[i] % 256, 0) // width (0 means 256)
  e.writeUInt8(sizes[i] % 256, 1) // height
  e.writeUInt8(0, 2) // no palette
  e.writeUInt8(0, 3) // reserved
  e.writeUInt16LE(1, 4) // colour planes
  e.writeUInt16LE(32, 6) // bits per pixel
  e.writeUInt32LE(png.length, 8)
  e.writeUInt32LE(offset, 12)
  offset += png.length
  entries.push(e)
}
writeFileSync("app/favicon.ico", Buffer.concat([header, ...entries, ...pngs]))
console.log(`app/favicon.ico: ${sizes.join(", ")} px, ${offset} bytes`)
