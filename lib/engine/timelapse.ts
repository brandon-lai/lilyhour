// Steps through a stroke log and keeps a lit RGBA image of the canvas up to date, re-rendering
// only what each batch of strokes touched. The archive's scrubbable timelapse and the MP4 export
// both use it, so the last frame is, byte for byte, the stored painting.
import { PaintCanvas, type Rect } from "./canvas"
import { readLog, type LogEvent, type LogHeader } from "./log"

export class Timelapse {
  readonly header: LogHeader
  readonly events: LogEvent[]
  readonly totalStrokes: number
  canvas: PaintCanvas
  readonly rgba: Uint8ClampedArray
  private readonly scale: number
  /** index of the next event to apply */
  private next = 0
  /** strokes applied so far */
  strokes = 0
  /** the sim day and minute of the session being painted */
  day = 0
  minute = 0
  pass = 0

  constructor(bytes: Uint8Array, scale = 1) {
    const { header, events } = readLog(bytes)
    this.header = header
    this.events = events
    let n = 0
    for (const e of events) if (e.type === "stroke") n++
    this.totalStrokes = n
    this.scale = scale
    this.canvas = new PaintCanvas(header.canonW, header.canonH, scale)
    this.rgba = new Uint8ClampedArray(this.canvas.w * this.canvas.h * 4)
    this.canvas.render(this.rgba)
  }

  /**
   * Bring the canvas to exactly `n` strokes, for a scrubber. Forward paints on from where it is;
   * back starts again from the bare canvas, which the archive check proves lands on the same pixels.
   */
  seek(n: number): void {
    const target = Math.max(0, Math.min(this.totalStrokes, Math.floor(n)))
    if (target < this.strokes) {
      this.canvas = new PaintCanvas(this.header.canonW, this.header.canonH, this.scale)
      this.canvas.render(this.rgba)
      this.next = 0
      this.strokes = 0
      this.day = 0
      this.minute = 0
      this.pass = 0
    }
    if (target > this.strokes) this.advance(target - this.strokes)
  }

  get done(): boolean {
    return this.strokes >= this.totalStrokes
  }

  /** Paint up to `count` more strokes and re-render the pixels they changed. Returns strokes painted. */
  advance(count: number): number {
    const c = this.canvas
    let x0 = c.w
    let y0 = c.h
    let x1 = 0
    let y1 = 0
    let painted = 0
    const rects: Rect[] = []
    let area = 0
    while (this.next < this.events.length) {
      const e = this.events[this.next]
      if (e.type === "stroke") {
        if (painted >= count) break
        const r = c.applyStroke(e.stroke)
        if (r) {
          rects.push(r)
          area += (r.x1 - r.x0 + 2) * (r.y1 - r.y0 + 2)
          if (r.x0 < x0) x0 = r.x0
          if (r.y0 < y0) y0 = r.y0
          if (r.x1 > x1) x1 = r.x1
          if (r.y1 > y1) y1 = r.y1
        }
        painted++
        this.strokes++
      } else if (e.type === "mix") c.addPile(e.parts)
      else if (e.type === "session") {
        c.day = e.day
        this.day = e.day
        this.minute = e.minute
      } else if (e.type === "pass") this.pass = e.pass
      this.next++
    }
    // the light on a pixel depends on its neighbours' heights, so every rectangle widens by one
    // pixel; render the strokes one by one unless that costs more than their bounding box
    const widen = (r: Rect): Rect => ({ x0: Math.max(0, r.x0 - 1), y0: Math.max(0, r.y0 - 1), x1: Math.min(c.w, r.x1 + 1), y1: Math.min(c.h, r.y1 + 1) })
    if (x1 > x0 && y1 > y0) {
      if (area < (x1 - x0 + 2) * (y1 - y0 + 2)) for (const r of rects) c.render(this.rgba, widen(r))
      else c.render(this.rgba, widen({ x0, y0, x1, y1 }))
    }
    return painted
  }
}
