// Replays a stroke log onto a canvas: the archive's timelapse and its proof.
import { PaintCanvas, type Rect } from "./canvas"
import { readLog, type LogEvent, type LogHeader } from "./log"

export interface ReplayOptions {
  scale?: number
  /** stop after this many strokes */
  strokes?: number
}

/** Replay a whole log (or its first N strokes) and return the canvas. */
export function replay(bytes: Uint8Array, opts: ReplayOptions = {}): { canvas: PaintCanvas; header: LogHeader; strokes: number } {
  const { header, events } = readLog(bytes)
  const canvas = new PaintCanvas(header.canonW, header.canonH, opts.scale ?? 1)
  const strokes = applyEvents(canvas, events, 0, opts.strokes ?? Infinity)
  return { canvas, header, strokes }
}

/**
 * Apply events from index `from` until `maxStrokes` strokes have been painted or the events run
 * out. Returns the number of strokes applied. MIX and SESSION events are always applied in order.
 */
export function applyEvents(canvas: PaintCanvas, events: LogEvent[], from: number, maxStrokes: number, dirty?: (r: Rect) => void): number {
  let count = 0
  for (let i = from; i < events.length; i++) {
    const e = events[i]
    if (e.type === "mix") canvas.addPile(e.parts)
    else if (e.type === "session") canvas.day = e.day
    else if (e.type === "stroke") {
      if (count >= maxStrokes) break
      const r = canvas.applyStroke(e.stroke)
      if (r && dirty) dirty(r)
      count++
    }
  }
  return count
}

/** Full-resolution RGBA of a log, exactly as the archive stores it. */
export function renderLog(bytes: Uint8Array): { rgba: Uint8Array; width: number; height: number; strokes: number } {
  const { canvas, strokes } = replay(bytes)
  const rgba = new Uint8Array(canvas.w * canvas.h * 4)
  canvas.render(rgba)
  return { rgba, width: canvas.w, height: canvas.h, strokes }
}
