// The stroke log: every mark the painter makes, in order, in a compact binary form.
//
// A log replays to the painting (lib/engine/replay.ts). It is the archive's proof that a
// picture was painted stroke by stroke rather than generated in one go, and the timelapse is
// nothing more than a replay that stops along the way.
//
// Layout (little-endian):
//   header  "LHSL" u8 version u16 canonW u16 canonH u32 seed
//   records u8 type, then
//     MIX     (1)  9 x u8 pigment parts            defines the next pile on the palette
//     STROKE  (2)  u8 tool, 6 x u16 control points (1/32 px), u16 width (1/32 px),
//                  u16 pile, u8 load, u8 thin, u8 pressure, u16 seed
//     SESSION (3)  u16 day, u32 minute             a new sitting; paint from older days is drier
//     PASS    (4)  u8 pass                         a chapter marker for the timelapse
import { NP } from "./km"

export const MAGIC = 0x4c53484c // "LHSL"
// The version names the engine physics a log replays under, not just its byte layout: a log
// only reproduces its painting under the canvas it was painted on. 2 = engine revision 1.
export const VERSION = 2
export const Q = 32 // coordinates are stored in 1/32 of a canonical pixel

export const TOOLS = ["flat", "filbert", "round", "knife", "scrape"] as const
export type ToolName = (typeof TOOLS)[number]
export const TOOL = { flat: 0, filbert: 1, round: 2, knife: 3, scrape: 4 } as const

// ids are stored in logs, so a new pass takes a new id rather than renumbering the old ones
export const PASSES = ["lay-in", "masses", "broken colour", "accents", "corrections", "signature", "touches"] as const
export const PASS = { layIn: 0, masses: 1, broken: 2, accents: 3, corrections: 4, signature: 5, touches: 6 } as const

export interface Stroke {
  tool: number
  /** quadratic Bézier control points, canonical pixels */
  x0: number
  y0: number
  x1: number
  y1: number
  x2: number
  y2: number
  /** canonical pixels */
  width: number
  pile: number
  /** 0..255 */
  load: number
  thin: number
  pressure: number
  /** 0..65535 */
  seed: number
}

export type LogEvent =
  | { type: "mix"; pile: number; parts: number[] }
  | { type: "stroke"; stroke: Stroke }
  | { type: "session"; day: number; minute: number }
  | { type: "pass"; pass: number }

export interface LogHeader {
  version: number
  canonW: number
  canonH: number
  seed: number
}

const REC_MIX = 1
const REC_STROKE = 2
const REC_SESSION = 3
const REC_PASS = 4
const STROKE_BYTES = 1 + 1 + 12 + 2 + 2 + 1 + 1 + 1 + 2

const q16 = (v: number) => {
  const q = Math.round(v * Q)
  return q < 0 ? 0 : q > 65535 ? 65535 : q
}

/** Snap a stroke to what the log can store, so the planner sees exactly what a replay will. */
export function quantise(s: Stroke): Stroke {
  return {
    tool: s.tool,
    x0: q16(s.x0) / Q,
    y0: q16(s.y0) / Q,
    x1: q16(s.x1) / Q,
    y1: q16(s.y1) / Q,
    x2: q16(s.x2) / Q,
    y2: q16(s.y2) / Q,
    width: Math.max(1, q16(s.width)) / Q,
    pile: s.pile,
    load: Math.max(0, Math.min(255, Math.round(s.load))),
    thin: Math.max(0, Math.min(255, Math.round(s.thin))),
    pressure: Math.max(0, Math.min(255, Math.round(s.pressure))),
    seed: s.seed & 0xffff,
  }
}

export class LogWriter {
  private buf: Uint8Array
  private view: DataView
  length = 0
  private piles = new Map<string, number>()
  pileParts: number[][] = []
  strokes = 0

  constructor(header: LogHeader, initial?: Uint8Array) {
    this.buf = new Uint8Array(1 << 16)
    this.view = new DataView(this.buf.buffer)
    if (initial && initial.length) {
      this.ensure(initial.length)
      this.buf.set(initial, 0)
      this.length = initial.length
      for (const e of readLog(initial).events) {
        if (e.type === "mix") {
          this.piles.set(e.parts.join(","), e.pile)
          this.pileParts.push(e.parts)
        } else if (e.type === "stroke") this.strokes++
      }
    } else {
      this.ensure(14)
      this.view.setUint32(0, MAGIC, true)
      this.view.setUint8(4, VERSION)
      this.view.setUint16(5, header.canonW, true)
      this.view.setUint16(7, header.canonH, true)
      this.view.setUint32(9, header.seed >>> 0, true)
      this.view.setUint8(13, 0)
      this.length = 14
    }
  }

  private ensure(extra: number) {
    if (this.length + extra <= this.buf.length) return
    let n = this.buf.length
    while (n < this.length + extra) n *= 2
    const next = new Uint8Array(n)
    next.set(this.buf.subarray(0, this.length))
    this.buf = next
    this.view = new DataView(next.buffer)
  }

  /** The pile index for these parts, writing a MIX record the first time they are used. */
  pile(parts: number[]): number {
    if (parts.length !== NP) throw new Error("parts must list every pigment")
    const key = parts.join(",")
    const known = this.piles.get(key)
    if (known !== undefined) return known
    const index = this.pileParts.length
    this.ensure(1 + NP)
    this.view.setUint8(this.length++, REC_MIX)
    for (const p of parts) this.view.setUint8(this.length++, p)
    this.piles.set(key, index)
    this.pileParts.push(parts.slice())
    return index
  }

  stroke(s: Stroke) {
    this.ensure(STROKE_BYTES)
    const v = this.view
    let o = this.length
    v.setUint8(o++, REC_STROKE)
    v.setUint8(o++, s.tool)
    for (const c of [s.x0, s.y0, s.x1, s.y1, s.x2, s.y2]) {
      v.setUint16(o, q16(c), true)
      o += 2
    }
    v.setUint16(o, Math.max(1, q16(s.width)), true)
    o += 2
    v.setUint16(o, s.pile, true)
    o += 2
    v.setUint8(o++, s.load)
    v.setUint8(o++, s.thin)
    v.setUint8(o++, s.pressure)
    v.setUint16(o, s.seed & 0xffff, true)
    o += 2
    this.length = o
    this.strokes++
  }

  session(day: number, minute: number) {
    this.ensure(7)
    this.view.setUint8(this.length, REC_SESSION)
    this.view.setUint16(this.length + 1, day, true)
    this.view.setUint32(this.length + 3, minute >>> 0, true)
    this.length += 7
  }

  pass(p: number) {
    this.ensure(2)
    this.view.setUint8(this.length, REC_PASS)
    this.view.setUint8(this.length + 1, p)
    this.length += 2
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.length)
  }
}

export function readHeader(bytes: Uint8Array): LogHeader {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 14 || v.getUint32(0, true) !== MAGIC) throw new Error("not a Lilyhour stroke log")
  const version = v.getUint8(4)
  if (version !== VERSION) throw new Error(`stroke log version ${version} was painted under another engine (this one replays ${VERSION})`)
  return { version, canonW: v.getUint16(5, true), canonH: v.getUint16(7, true), seed: v.getUint32(9, true) }
}

export function readLog(bytes: Uint8Array): { header: LogHeader; events: LogEvent[] } {
  const header = readHeader(bytes)
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const events: LogEvent[] = []
  let o = 14
  let piles = 0
  while (o < bytes.length) {
    const type = v.getUint8(o++)
    if (type === REC_MIX) {
      const parts: number[] = []
      for (let i = 0; i < NP; i++) parts.push(v.getUint8(o++))
      events.push({ type: "mix", pile: piles++, parts })
    } else if (type === REC_STROKE) {
      const tool = v.getUint8(o++)
      const c: number[] = []
      for (let i = 0; i < 6; i++) {
        c.push(v.getUint16(o, true) / Q)
        o += 2
      }
      const width = v.getUint16(o, true) / Q
      o += 2
      const pile = v.getUint16(o, true)
      o += 2
      const load = v.getUint8(o++)
      const thin = v.getUint8(o++)
      const pressure = v.getUint8(o++)
      const seed = v.getUint16(o, true)
      o += 2
      events.push({ type: "stroke", stroke: { tool, x0: c[0], y0: c[1], x1: c[2], y1: c[3], x2: c[4], y2: c[5], width, pile, load, thin, pressure, seed } })
    } else if (type === REC_SESSION) {
      events.push({ type: "session", day: v.getUint16(o, true), minute: v.getUint32(o + 2, true) })
      o += 6
    } else if (type === REC_PASS) {
      events.push({ type: "pass", pass: v.getUint8(o++) })
    } else {
      throw new Error(`corrupt stroke log at byte ${o - 1}`)
    }
  }
  return { header, events }
}
