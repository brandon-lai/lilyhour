// The three files behind every painting: the archive image, its thumbnail and the gzipped stroke
// log the timelapse replays. Served from Postgres once, then from the CDN.
import { db, hasDatabase } from "../sim/db"
import { canvasBytes } from "./archive"

const TYPES = { image: "image/webp", thumb: "image/webp", log: "application/octet-stream" } as const

// A finished painting is final. An abandoned one can still be scraped down, which removes its
// image, so the CDN only keeps it for an hour.
const CACHE = {
  finished: "public, max-age=31536000, s-maxage=31536000, immutable",
  abandoned: "public, max-age=600, s-maxage=3600",
} as const

export async function serveCanvas(rawId: string, kind: keyof typeof TYPES): Promise<Response> {
  const id = /^\d{1,9}$/.test(rawId) ? Number(rawId) : NaN
  if (!hasDatabase || !Number.isSafeInteger(id)) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } })
  try {
    const r = await canvasBytes(db(), id, kind)
    if (!r) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60, s-maxage=300" } })
    const name = kind === "log" ? `lilyhour-${id}-strokes.bin.gz` : `lilyhour-${id}${kind === "thumb" ? "-thumb" : ""}.webp`
    return new Response(new Uint8Array(r.bytes), {
      headers: {
        "content-type": TYPES[kind],
        "content-length": String(r.bytes.length),
        "cache-control": CACHE[r.status],
        "content-disposition": `inline; filename="${name}"`,
        "x-robots-tag": kind === "log" ? "noindex" : "all",
      },
    })
  } catch (e) {
    console.error(`canvas ${kind} ${id}`, e)
    return new Response("The archive could not be read", { status: 503, headers: { "cache-control": "no-store", "retry-after": "60" } })
  }
}
