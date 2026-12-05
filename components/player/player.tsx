"use client"
/* eslint-disable @next/next/no-img-element -- the poster is the archive's own immutable image; see painting-figure.tsx */

import { Pause, Play, RotateCcw } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { count, givernyClock, hisDay } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { FromWorker, ToWorker } from "./worker"

export interface PlayerSitting {
  day: string
  startedAt: string
  weather: string | null
}

const FRAMES = 240
const PLAY_MS = 24000

type Phase = "idle" | "loading" | "ready" | "error" | "unsupported"

function supported(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof DecompressionStream !== "undefined" &&
    "transferControlToOffscreen" in HTMLCanvasElement.prototype
  )
}

/**
 * The timelapse: his stroke log replayed in the browser by the engine that painted it. The
 * finished painting sits underneath as the poster; the replay covers it while it plays and fades
 * back to it at the last stroke.
 */
export function Player({
  id,
  alt,
  width,
  height,
  strokes: knownStrokes,
  halfSha,
  sittings,
  ended,
}: {
  id: number
  alt: string
  width: number
  height: number
  strokes: number
  halfSha: string | null
  sittings: PlayerSitting[]
  /** "Finished" or "Abandoned" */
  ended: string
}) {
  const stage = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const worker = useRef<Worker | null>(null)
  const wantPlay = useRef(false)
  const [phase, setPhase] = useState<Phase>("idle")
  const [info, setInfo] = useState<{ total: number; frames: number; sessions: number[] } | null>(null)
  const [frame, setFrame] = useState(FRAMES)
  const [painted, setPainted] = useState(knownStrokes)
  const [playing, setPlaying] = useState(false)
  const [engaged, setEngaged] = useState(false)
  const [match, setMatch] = useState<boolean | null | undefined>(undefined)
  const [pending, setPending] = useState(false)

  const frames = info?.frames ?? FRAMES
  const total = info?.total ?? knownStrokes
  const send = (m: ToWorker, transfer?: Transferable[]) => worker.current?.postMessage(m, transfer ?? [])

  const load = useCallback(() => {
    if (worker.current || !layer.current) return
    if (!supported()) {
      setPhase("unsupported")
      return
    }
    const canvas = document.createElement("canvas")
    canvas.className = "block size-full"
    canvas.setAttribute("aria-hidden", "true")
    layer.current.appendChild(canvas)
    const off = canvas.transferControlToOffscreen()
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === "ready") {
        setInfo({ total: m.total, frames: m.frames, sessions: m.sessions })
        setFrame(m.frames)
        setPainted(m.total)
        setPhase("ready")
        if (wantPlay.current) {
          wantPlay.current = false
          setPending(false)
          w.postMessage({ type: "play" } satisfies ToWorker)
        }
      } else if (m.type === "pos") {
        setFrame(m.frame)
        setPainted(m.strokes)
        setPlaying(m.playing)
      } else if (m.type === "verified") setMatch(m.match)
      else if (m.type === "error") {
        wantPlay.current = false
        setPending(false)
        setPhase("error")
      }
    }
    w.onerror = () => {
      wantPlay.current = false
      setPending(false)
      setPhase("error")
    }
    worker.current = w
    setPhase("loading")
    w.postMessage({ type: "init", url: `/p/${id}/log`, canvas: off, halfSha, frames: FRAMES, playMs: PLAY_MS } satisfies ToWorker, [off])
  }, [id, halfSha])

  // fetch the log as the player comes near the screen, so Play starts at once
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && load(), { rootMargin: "400px" })
    io.observe(el)
    return () => io.disconnect()
  }, [load])

  useEffect(() => {
    const layerEl = layer.current
    const onHide = () => document.visibilityState === "hidden" && worker.current?.postMessage({ type: "pause" } satisfies ToWorker)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      worker.current?.terminate()
      worker.current = null
      layerEl?.replaceChildren()
    }
  }, [])

  const atEnd = frame >= frames
  const toggle = () => {
    setEngaged(true)
    // bring the whole canvas and its controls on screen to watch; a jump, not a glide, for anyone who asked for less motion.
    // Aligned to the top: the caption below grows from one line to two or three once a sitting is named, and aligning
    // to the nearest edge left that growth below the fold on a phone.
    if (!playing) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      screen.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" })
    }
    if (phase === "ready") send({ type: playing ? "pause" : "play" })
    else if (phase === "idle" || phase === "loading") {
      wantPlay.current = true
      setPending(true)
      load()
    }
  }

  const seek = (v: number | readonly number[]) => {
    const k = Array.isArray(v) ? v[0] : (v as number)
    setEngaged(true)
    setFrame(k)
    send({ type: "seek", frame: k })
  }

  // which sitting a frame falls in: the strokes painted so far all belong to sittings that began
  // before the next stroke
  const strokesAt = (k: number) => Math.round((k * total) / frames)
  const where = (k: number): string => {
    const s = strokesAt(k)
    if (s <= 0) return "The bare canvas, before the first stroke"
    if (k >= frames) return `${ended} after ${sittings.length > 1 ? `${sittings.length} sittings` : "one sitting"}`
    const starts = info?.sessions ?? []
    let i = 0
    while (i + 1 < starts.length && starts[i + 1] < s) i++
    const n = starts.length ? i + 1 : 0
    const row = starts.length === sittings.length ? sittings[i] : undefined
    if (!n) return ""
    const of = starts.length
    if (!row) return `Sitting ${n} of ${of}`
    return `Sitting ${n} of ${of}: ${hisDay(row.day)} from ${givernyClock(row.startedAt)}${row.weather ? `, ${row.weather}` : ""}`
  }
  const caption = where(frame)
  const showCanvas = engaged && (playing || !atEnd) && phase === "ready"
  const busy = phase === "loading" && pending

  const label = playing ? "Pause" : busy ? "Loading the strokes" : !engaged ? "Watch it being painted" : atEnd ? "Watch again" : "Play"
  const Icon = playing ? Pause : engaged && atEnd ? RotateCcw : Play

  let status: React.ReactNode = null
  if (phase === "error") status = "The stroke log didn’t load, so the timelapse can’t play. The painting above is the finished canvas."
  else if (phase === "unsupported") status = "This browser can’t replay the stroke log. The painting above is the finished canvas."
  else if (match === true)
    status = `Replayed here from all ${count(total)} strokes. The last frame matches the half-size render stored when he finished, pixel for pixel (SHA-256).`
  else if (match === false) status = "Replayed here from all its strokes, but the last frame does not match the stored render. That should never happen."

  return (
    <section
      aria-label="Timelapse"
      className="mx-auto w-full space-y-3"
      // never taller than the screen, less room for the controls above it and the caption below
      style={{ maxWidth: `min(100%, calc((100svh - 8rem) * ${width} / ${height}))` }}
    >
      <div ref={screen} className="scroll-my-4 space-y-3">
        <div className="flex items-center gap-3 sm:gap-4">
          <Button
            variant="outline"
            onClick={toggle}
            disabled={phase === "error" || phase === "unsupported"}
            aria-busy={busy || undefined}
            className="w-[13.5rem] shrink-0 justify-start max-sm:w-11 max-sm:justify-center max-sm:px-0"
          >
            <Icon aria-hidden />
            <span className="max-sm:sr-only">{label}</span>
          </Button>
          <Slider
            className="min-w-0 flex-1"
            value={[frame]}
            min={0}
            max={frames}
            step={1}
            disabled={phase !== "ready"}
            onValueChange={seek}
            thumbLabel="Timelapse"
            getAriaValueText={(_f, v) => `${count(strokesAt(v))} of ${count(total)} strokes. ${where(v) || "Painting"}`}
          >
            {(info?.sessions ?? []).slice(1).map((s) => (
              <span key={s} aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-background" style={{ left: `${(s / Math.max(1, total)) * 100}%` }} />
            ))}
          </Slider>
        </div>
        <div ref={stage} className="canvas-on-wall relative" style={{ aspectRatio: `${width} / ${height}` }}>
          <img src={`/p/${id}/image`} width={width} height={height} alt={alt} fetchPriority="high" decoding="async" className="block size-full" />
          <div
            ref={layer}
            className={cn("absolute inset-0 transition-opacity duration-(--dur-fade) ease-(--ease-out)", showCanvas ? "opacity-100" : "pointer-events-none opacity-0")}
          />
        </div>
        {/* inside the scroll target, so Play brings the caption into view with the canvas */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[14px]">
          <p className="min-w-0 text-text-secondary">{caption}</p>
          <p className="text-muted-foreground tabular-nums">
            {/* the count describes the picture on screen: the stored painting holds every stroke, even while the replay behind it is still catching up */}
            {count(showCanvas ? Math.min(painted, total) : total)} of {count(total)} strokes
          </p>
        </div>
      </div>
      <p aria-live="polite" className="measure min-h-[1.5em] text-[14px] text-muted-foreground">
        {status}
      </p>
    </section>
  )
}
