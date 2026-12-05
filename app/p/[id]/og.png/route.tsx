/* eslint-disable @next/next/no-img-element -- Satori draws plain <img>; next/image does not exist inside an ImageResponse */
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { ImageResponse } from "next/og"

import { endedLine, numbered } from "@/components/site/painting-figure"
import { canvasBytes, paintingCard } from "@/lib/server/archive"
import { role } from "@/lib/design"
import { LABEL } from "@/lib/format"
import { db, hasDatabase } from "@/lib/sim/db"

export const runtime = "nodejs"

const W = 1200
const H = 630
const PAD = 56
// The painting hangs at its own 4:3 on the wall, as large as the card allows.
const PH = H - PAD * 2
const PW = Math.round((PH * 4) / 3)

const font = (f: string) => readFile(join(process.cwd(), "assets/og", f))

// The share card for one painting: the canvas on the site's dusk wall, its title, and the label
// that it is an AI simulation, in the card itself and not only in its alt text.
export async function GET(_req: Request, ctx: RouteContext<"/p/[id]/og.png">) {
  const { id: raw } = await ctx.params
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN
  if (!hasDatabase || !Number.isSafeInteger(id)) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } })
  try {
    const sql = db()
    const [card, img] = await Promise.all([paintingCard(sql, id), canvasBytes(sql, id, "image")])
    if (!card || !img) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60, s-maxage=300" } })
    const sharp = (await import("sharp")).default
    const jpeg = await sharp(img.bytes).resize(PW, PH, { fit: "cover" }).jpeg({ quality: 88 }).toBuffer()
    const [serif, sans, sansBold] = await Promise.all([font("Spectral-Regular.ttf"), font("AtkinsonHyperlegibleNext-400.ttf"), font("AtkinsonHyperlegibleNext-600.ttf")])
    const res = new ImageResponse(
      (
        <div style={{ width: W, height: H, display: "flex", background: role.wall, padding: PAD, gap: 48 }}>
          <img
            src={`data:image/jpeg;base64,${jpeg.toString("base64")}`}
            width={PW}
            height={PH}
            alt=""
            style={{ boxShadow: "0 18px 40px rgba(14,13,18,0.55), 0 2px 6px rgba(14,13,18,0.5)" }}
          />
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ fontFamily: "Spectral", fontSize: 40, lineHeight: 1.12, color: role.text }}>{numbered(card)}</div>
              <div style={{ fontFamily: "Atkinson", fontSize: 22, lineHeight: 1.35, color: role.secondary }}>
                {card.lived === "rehearsal" ? `${endedLine(card)}, in the rehearsal` : card.lived === "part" ? `${endedLine(card)}, begun in the rehearsal` : endedLine(card)}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontFamily: "Spectral", fontSize: 30, color: role.link }}>Lilyhour</div>
              <div style={{ fontFamily: "Atkinson", fontSize: 19, lineHeight: 1.4, color: role.muted }}>{LABEL}</div>
            </div>
          </div>
        </div>
      ),
      {
        width: W,
        height: H,
        fonts: [
          { name: "Spectral", data: serif, weight: 400, style: "normal" },
          { name: "Atkinson", data: sans, weight: 400, style: "normal" },
          { name: "Atkinson", data: sansBold, weight: 600, style: "normal" },
        ],
        headers: {
          "cache-control": img.status === "finished" ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" : "public, max-age=600, s-maxage=3600",
        },
      },
    )
    return res
  } catch (e) {
    console.error(`og ${id}`, e)
    return new Response("The archive could not be read", { status: 503, headers: { "cache-control": "no-store", "retry-after": "60" } })
  }
}
