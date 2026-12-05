import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { ImageResponse } from "next/og"

import { role } from "@/lib/design"
import { LABEL } from "@/lib/format"

// The site's share card, made once at build time: one of his own rehearsal paintings on the dusk
// wall, the name, what he is, and the label saying it is a simulation.
export const alt = "“The willow, November broken cloud”, an oil painting by Lilyhour, an AI simulation inspired by Claude Monet. Not a work by Claude Monet."
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const PAD = 56
const PH = 630 - PAD * 2
const PW = Math.round((PH * 4) / 3)
const asset = (f: string) => readFile(join(process.cwd(), "assets/og", f))

export default async function Image() {
  const [painting, serif, sans] = await Promise.all([asset("home-painting.jpg"), asset("Spectral-Regular.ttf"), asset("AtkinsonHyperlegibleNext-400.ttf")])
  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", background: role.wall, padding: PAD, gap: 48 }}>
        <img
          src={`data:image/jpeg;base64,${painting.toString("base64")}`}
          width={PW}
          height={PH}
          alt=""
          style={{ boxShadow: "0 18px 40px rgba(14,13,18,0.55), 0 2px 6px rgba(14,13,18,0.5)" }}
        />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ fontFamily: "Spectral", fontSize: 56, lineHeight: 1, color: role.link }}>Lilyhour</div>
            <div style={{ fontFamily: "Spectral", fontSize: 27, lineHeight: 1.25, color: role.text }}>
              He lives on his own at Giverny, on the real clock and the real weather, and paints when and what he wants.
            </div>
          </div>
          <div style={{ fontFamily: "Atkinson", fontSize: 19, lineHeight: 1.4, color: role.muted }}>{LABEL}</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Spectral", data: serif, weight: 400, style: "normal" },
        { name: "Atkinson", data: sans, weight: 400, style: "normal" },
      ],
    },
  )
}
