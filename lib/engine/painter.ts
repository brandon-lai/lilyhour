// The painter's hand: turns what he sees and what he intends into strokes.
//
// It works the way the Impressionists taught themselves to work outdoors, and the way
// Hertzmann (1998) taught a computer to place painterly strokes: big thin strokes first to lay
// in the masses, then progressively smaller ones only where the canvas is still wrong. On top
// of that sit the habits of his manner:
//   - colour is seen through a manner transform: darks lifted (little or no black), shadows
//     turned cooler (foliage toward blue-green, warm colours toward violet), lights warmed;
//   - strokes follow the form where the scene has a clear direction and his habitual hand
//     where it does not;
//   - colour is broken: neighbouring touches vary in hue and value, with an occasional touch of
//     the complement, so the colour mixes in the eye;
//   - paint is thick in the lights.
// Every colour is a real mixture from his palette (recipes.ts), and every stroke is applied to
// a working canvas by the same engine that replays it, so the planner sees what it has done.
//
// The planner runs in chunks: each call paints a few hundred strokes and returns, so a painting
// can be carried across ticks and days. It is not part of the replay, so it may use Math freely.
import { PaintCanvas, type Rect } from "./canvas"
import { LogWriter, PASS, TOOL, quantise, type Stroke } from "./log"
import { RecipeBook } from "./recipes"
import { linearToOklab } from "./color"
import { blurLab, boxBlur, orientation, toLab, type LabImage, type OrientationField, type RGBImage } from "./image"
import { NP, WHITE, pigmentIndex } from "./km"
import { noise2, rng } from "./math"

export interface Intent {
  /** colour of the light: -1 cool .. +1 warm */
  warmth: number
  /** 0 tight .. 1 loose: stroke size, angle play, how much detail survives */
  looseness: number
  /** 0..1: how strongly shadows turn cool (blue-green in foliage, violet elsewhere) */
  shadowViolet: number
  /** -1 low key .. +1 high key */
  key: number
  /** pigment ids allowed today; lead white is always on the palette */
  palette: string[]
  /** 0..1: how much colour is broken into separate touches */
  brokenness: number
  /** 0..1: thick paint in the lights */
  impasto: number
  /** habitual stroke direction (radians, image coordinates, y down) and how strongly he keeps to it */
  handAngle: number
  handWeight: number
  seed: number
}

export const MONET_PALETTE = ["lead_white", "cadmium_yellow", "vermilion", "madder", "cobalt_violet", "ultramarine", "cobalt_blue", "viridian", "emerald_green"]

/**
 * His palette in the world's year. Monet to Georges Durand-Ruel, June 1905: "blanc d'argent,
 * jaune cadmium, vermillon, garance foncée, bleu de cobalt, vert émeraude et c'est tout", where
 * vert émeraude is viridian. Roy (2007) also finds cobalt violet and French ultramarine in the
 * Water-Lilies of these years, and no copper-arsenite emerald green, which he had given up.
 * The Phase 0 test paintings keep MONET_PALETTE, so their logs still replay to the same images.
 */
export const PALETTE_1903 = ["lead_white", "cadmium_yellow", "vermilion", "madder", "cobalt_violet", "ultramarine", "cobalt_blue", "viridian"]

export const DEFAULT_INTENT: Intent = {
  warmth: 0.3,
  looseness: 0.5,
  shadowViolet: 0.6,
  key: 0.3,
  palette: MONET_PALETTE,
  brokenness: 0.6,
  impasto: 0.5,
  handAngle: -0.55,
  handWeight: 0.2,
  seed: 1,
}

/** Scene knowledge a painter brings: where strokes should lie flat (water) and how strongly. */
export interface Hints {
  /** preferred stroke angle per working pixel (radians) */
  angle: Float32Array
  /** 0..1 per working pixel */
  weight: Float32Array
}

interface PassSpec {
  pass: number
  /** canonical px */
  width: number
  len: [number, number]
  /** blur of the target this pass paints toward, canonical px */
  sigma: number
  /** orientation scale, canonical px */
  fieldSigma: number
  /** cell size as a fraction of the brush width */
  grid: number
  /** mean OKLab error a cell needs before it gets a stroke (lay-in: none) */
  threshold: number
  scans: number
  /** stroke budget as a multiple of the number of cells */
  budget: number
  tools: [number, number][]
  load: [number, number]
  thin: [number, number]
  pressure: [number, number]
  /** colour jitter scale */
  jitter: number
  /** chance of a complementary touch, times brokenness */
  complement: number
  /** chance of a touch of a neighbouring hue, times brokenness */
  analogous: number
  /** angle play, radians */
  anglePlay: number
  /** sim seconds per stroke */
  seconds: number
}

const PASS_SPECS: PassSpec[] = [
  {
    pass: PASS.layIn, width: 44, len: [70, 130], sigma: 18, fieldSigma: 24, grid: 0.8, threshold: 0, scans: 2, budget: 1.4,
    tools: [[TOOL.flat, 1]], load: [100, 150], thin: [150, 215], pressure: [110, 150], jitter: 0.35, complement: 0, analogous: 0, anglePlay: 0.3, seconds: 5,
  },
  {
    pass: PASS.masses, width: 16, len: [34, 72], sigma: 8, fieldSigma: 12, grid: 0.85, threshold: 0.045, scans: 2, budget: 1.4,
    tools: [[TOOL.flat, 0.5], [TOOL.filbert, 0.5]], load: [150, 205], thin: [0, 40], pressure: [130, 185], jitter: 0.6, complement: 0.03, analogous: 0.2, anglePlay: 0.25, seconds: 3.5,
  },
  {
    pass: PASS.broken, width: 7.5, len: [18, 42], sigma: 4, fieldSigma: 7, grid: 0.8, threshold: 0.02, scans: 1, budget: 1.2,
    tools: [[TOOL.filbert, 0.6], [TOOL.flat, 0.25], [TOOL.round, 0.15]], load: [110, 200], thin: [0, 20], pressure: [140, 200], jitter: 1, complement: 0.05, analogous: 0.5, anglePlay: 0.45, seconds: 2.5,
  },
  // Revision 1: the museum works, seen at the size the judges saw them, are made of many small
  // marks over the broad ones: their pixel-scale value texture measured 1.45x the engine's.
  // A last round of small touches, sparse in quiet passages and dense where the scene is busy.
  {
    pass: PASS.touches, width: 4.2, len: [9, 28], sigma: 2.5, fieldSigma: 4, grid: 2, threshold: 0.022, scans: 1, budget: 0.8,
    tools: [[TOOL.round, 0.45], [TOOL.filbert, 0.4], [TOOL.flat, 0.15]], load: [90, 180], thin: [0, 12], pressure: [120, 190], jitter: 0.9, complement: 0.04, analogous: 0.45, anglePlay: 0.4, seconds: 2,
  },
  {
    pass: PASS.accents, width: 5.5, len: [8, 22], sigma: 3, fieldSigma: 5, grid: 0.85, threshold: 0.075, scans: 1, budget: 0.25,
    tools: [[TOOL.round, 0.7], [TOOL.filbert, 0.3]], load: [170, 240], thin: [0, 10], pressure: [140, 200], jitter: 0.7, complement: 0.03, analogous: 0.35, anglePlay: 0.35, seconds: 2.5,
  },
]

/** Returning to a canvas on another day: mid-size strokes wherever it has drifted from the scene. */
const CORRECTIONS: PassSpec = {
  pass: PASS.corrections, width: 11, len: [20, 46], sigma: 5, fieldSigma: 8, grid: 0.85, threshold: 0.05, scans: 1, budget: 0.8,
  tools: [[TOOL.filbert, 0.6], [TOOL.flat, 0.4]], load: [150, 210], thin: [0, 30], pressure: [140, 200], jitter: 0.8, complement: 0.06, analogous: 0.3, anglePlay: 0.3, seconds: 3,
}

export const PASS_COUNT = PASS_SPECS.length

/** What he is looking at, seen through his manner, prepared at the working scale. */
export class Target {
  readonly w: number
  readonly h: number
  readonly scale: number
  readonly base: LabImage
  private levels = new Map<number, LabImage>()
  private fields = new Map<number, OrientationField>()
  private details = new Map<number, Float32Array>()
  hints?: Hints

  constructor(img: RGBImage, canonW: number, canonH: number, scale: number, intent: Intent, hints?: Hints) {
    this.scale = scale
    this.w = Math.round(canonW * scale)
    this.h = Math.round(canonH * scale)
    this.base = manner(toLab(img, this.w, this.h), intent)
    this.hints = hints
  }

  level(sigmaCanon: number): LabImage {
    const k = Math.round(sigmaCanon * 10)
    let l = this.levels.get(k)
    if (!l) {
      l = blurLab(this.base, sigmaCanon * this.scale)
      this.levels.set(k, l)
    }
    return l
  }

  field(sigmaCanon: number): OrientationField {
    const k = Math.round(sigmaCanon * 10)
    let f = this.fields.get(k)
    if (!f) {
      f = orientation(this.level(Math.max(1, sigmaCanon * 0.35)), Math.max(1, sigmaCanon * this.scale))
      this.fields.set(k, f)
    }
    return f
  }

  /**
   * How busy the scene is around each working pixel at this scale, 0 (a quiet sky, still water)
   * to 1 (foliage, flowers, a facade): the detail a σ blur keeps that a 3σ blur loses.
   */
  detail(sigmaCanon: number): Float32Array {
    const k = Math.round(sigmaCanon * 10)
    let d = this.details.get(k)
    if (!d) {
      const a = this.level(sigmaCanon).data
      const b = this.level(sigmaCanon * 3).data
      const raw = new Float32Array(this.w * this.h)
      for (let i = 0; i < raw.length; i++) raw[i] = dist(a[i * 3], a[i * 3 + 1], a[i * 3 + 2], b[i * 3], b[i * 3 + 1], b[i * 3 + 2])
      const soft = boxBlur(raw, this.w, this.h, 1, sigmaCanon * 2 * this.scale)
      d = new Float32Array(raw.length)
      for (let i = 0; i < raw.length; i++) d[i] = smooth(0.012, 0.06, soft[i])
      this.details.set(k, d)
    }
    return d
  }
}

/**
 * His manner, as a colour transform from what is there to what he paints. Measured against his
 * own canvases (AIC 1933.1157, Water Lilies, 1906): the darks are lifted (no black) and the lights
 * held well under white, so the values sit closer together than the motif's; there are almost no
 * greys, but no loud colours either; and colour temperature carries the light. A passage darker
 * than its surroundings turns cool, toward blue-violet, and one lighter than its surroundings
 * turns toward the colour of the light. Hue is rotated rather than mixed toward the tint, because
 * mixing a green toward violet in OKLab greys it, and greying is exactly what he did not do.
 *
 * Revision 1 (after blind test round 1): the first version kept the photo's value range and pushed
 * chroma. Measured on the round 1 images, its paintings had 1.4x the museum works' mean chroma, a
 * value spread of 0.13 against 0.09 (OKLab L standard deviation), and lights near 0.82 where the
 * museum works stop near 0.72. Values are now pulled together and chroma is held lower. And the
 * temperature shift is now added as a vector in OKLab instead of turning each hue toward the
 * tint: turning "the shorter way round" split hues near the tint's opposite (the olive of
 * foliage, opposite blue-violet) into teal on one side and magenta on the other, so neighbouring
 * shadows in one bush came out in clashing colours. A shift moves neighbouring hues together.
 */
export function manner(img: LabImage, intent: Intent): LabImage {
  const out = new Float32Array(img.data.length)
  const around = blurLab(img, Math.max(img.w, img.h) * 0.05)
  const k = intent.key
  const lo = 0.3 + 0.04 * k
  const hi = 0.88
  const mid = 0.58 + 0.03 * k
  const close = 0.8
  const coolH = (272 * Math.PI) / 180
  const lightH = ((intent.warmth >= 0 ? 82 : 240) * Math.PI) / 180
  const coolA = Math.cos(coolH)
  const coolB = Math.sin(coolH)
  const foliageCoolA = Math.cos(FOLIAGE_COOL_H)
  const foliageCoolB = Math.sin(FOLIAGE_COOL_H)
  const lightA = Math.cos(lightH)
  const lightB = Math.sin(lightH)
  const warm = Math.abs(intent.warmth)
  const g = 0.92 + 0.1 * intent.brokenness
  const cmax = 0.105
  const floor = 0.016
  for (let i = 0; i < img.data.length; i += 3) {
    const L = img.data[i]
    const a = img.data[i + 1]
    const b = img.data[i + 2]
    // values: soft floor and ceiling, drawn together, then the key
    let L2 = smax(L, lo, 0.14)
    L2 = -smax(-L2, -hi, 0.1)
    L2 = mid + (L2 - mid) * close
    L2 += 0.035 * k * (1 - L2)
    // the strongest colours held back (tanh knee) so the whole canvas keeps one key
    const C = Math.sqrt(a * a + b * b)
    const s = C > 1e-6 ? (cmax * Math.tanh((C * g) / cmax)) / C : g
    let a2 = a * s
    let b2 = b * s
    // temperature against the surroundings: shadows cooler, toward blue-violet; lights toward
    // the colour of the light
    const rel = around.data[i] - L
    const shade = clamp01((smooth(0, 0.12, rel) * 0.75 + smooth(0.5, 0.28, L) * 0.55) * intent.shadowViolet * 1.4)
    const lit = clamp01((smooth(0, 0.1, -rel) * 0.6 + smooth(0.68, 0.92, L) * 0.6) * warm * 1.6)
    // Which way "cooler" goes depends on the colour (Revision 1): foliage in shadow turns
    // blue-green, warm colours turn violet. One blue-violet push for every hue sat nearly opposite
    // the olive of foliage, cancelled its colour, and left the trees grey-brown ("a bit muddy",
    // round 1). The weight is smooth in hue, so neighbouring hues still move together, and greys,
    // whose hue means nothing, take the halfway direction.
    const hue = Math.atan2(b, a)
    const fromGreen = Math.abs(wrapAngle(hue - GREEN_H))
    const greenness = fromGreen < GREEN_HALF ? Math.cos(((fromGreen / GREEN_HALF) * Math.PI) / 2) ** 2 : 0
    const sure = smooth(0.004, 0.025, C)
    const coolW = 0.5 + (greenness - 0.5) * sure
    const coolA2 = coolA + (foliageCoolA - coolA) * coolW
    const coolB2 = coolB + (foliageCoolB - coolB) * coolW
    const cl = Math.sqrt(coolA2 * coolA2 + coolB2 * coolB2) || 1
    a2 += (coolA2 / cl) * 0.045 * shade + lightA * 0.03 * lit
    b2 += (coolB2 / cl) * 0.045 * shade + lightB * 0.03 * lit
    // and no dead greys: a soft floor under the chroma
    const C2 = Math.sqrt(a2 * a2 + b2 * b2)
    if (C2 > 1e-6) {
      const f = Math.sqrt(C2 * C2 + floor * floor) / C2
      a2 *= f
      b2 *= f
    }
    out[i] = L2
    out[i + 1] = a2
    out[i + 2] = b2
  }
  return { w: img.w, h: img.h, data: out }
}

/** OKLab hue (radians) of foliage greens, and how far either side of it a hue counts as green */
const GREEN_H = (125 * Math.PI) / 180
const GREEN_HALF = (80 * Math.PI) / 180
/** the hue foliage turns toward in shadow: blue-green */
const FOLIAGE_COOL_H = (220 * Math.PI) / 180

function wrapAngle(x: number): number {
  return Math.atan2(Math.sin(x), Math.cos(x))
}

/** smooth maximum of x and m, with a knee of width k */
function smax(x: number, m: number, k: number): number {
  const d = x - m
  return 0.5 * (x + m + Math.sqrt(d * d + k * k))
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export interface PlanState {
  /** index into the passes; PASS_COUNT and beyond are correction rounds */
  pass: number
  strokesInPass: number
  scans: number
  /** the pass whose start is already written to the log */
  marked?: number
}

/** What a later tick needs to carry a painting on: the plan's place, and how far into a round it got. */
export interface SavedPlan extends PlanState {
  midScan: boolean
  /** base64 bitmaps over the round's grid: cells already looked at, and cells a stroke crossed */
  visited?: string
  covered?: string
}

function packBits(a: Uint8Array): string {
  const out = new Uint8Array(Math.ceil(a.length / 8))
  for (let i = 0; i < a.length; i++) if (a[i]) out[i >> 3] |= 1 << (i & 7)
  let bin = ""
  for (let i = 0; i < out.length; i++) bin += String.fromCharCode(out[i])
  return btoa(bin)
}

function unpackBits(b64: string, n: number): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1
  return out
}

export interface StepBack {
  /** share of the canvas covered by more than a wash */
  coverage: number
  /** mean OKLab distance from the scene (through his manner), softened at the scale he judges by */
  error: number
}

const TILE = 32

/** A painting in progress: the log, a working canvas replayed from it, and the planner state. */
export class PaintJob {
  readonly log: LogWriter
  readonly canvas: PaintCanvas
  target: Target
  intent: Intent
  state: PlanState
  private book: RecipeBook
  private random: () => number
  private lab: Float32Array
  private lin: Float32Array
  private dirty: Uint8Array
  private tilesX: number
  private tilesY: number
  private queue: number[] = []
  private queueSpec: PassSpec | null = null
  private spare: number | null = null
  /** cells of the current scan's grid already crossed by one of its strokes */
  private covered: Uint8Array = new Uint8Array(0)
  /** cells of the current scan's grid already taken from the queue */
  private visited: Uint8Array = new Uint8Array(0)
  private carry: { visited: string; covered: string } | null = null
  private coverG = 1
  private coverW = 1
  /**
   * How fast his hand is: sim seconds per stroke are each pass's `seconds` times `hand`, plus
   * `mixSeconds` for each fresh mixture. Only time accounting; it never changes a stroke. The
   * defaults are Phase 0's; the world sets its own (lib/sim/paint.ts).
   */
  hand = 1
  mixSeconds = 25

  constructor(log: LogWriter, canvas: PaintCanvas, target: Target, intent: Intent, state: PlanState, chunkSeed: number) {
    this.log = log
    this.canvas = canvas
    this.target = target
    this.intent = intent
    this.state = state
    this.book = new RecipeBook(intent.palette)
    this.random = rng((intent.seed * 7919) ^ chunkSeed)
    if (canvas.w !== target.w || canvas.h !== target.h) throw new Error("target and canvas sizes differ")
    this.lab = new Float32Array(canvas.w * canvas.h * 3)
    this.lin = new Float32Array(canvas.w * canvas.h * 3)
    this.tilesX = Math.ceil(canvas.w / TILE)
    this.tilesY = Math.ceil(canvas.h / TILE)
    this.dirty = new Uint8Array(this.tilesX * this.tilesY).fill(1)
  }

  /**
   * Carry on a saved plan in a new job, on a canvas replayed from the log. A round cut off
   * mid-scan is looked at afresh: he steps back, sees what still needs paint, and goes on.
   */
  static resume(log: LogWriter, canvas: PaintCanvas, target: Target, intent: Intent, saved: SavedPlan, chunkSeed: number): PaintJob {
    const state: PlanState = { pass: saved.pass, strokesInPass: saved.strokesInPass, scans: saved.midScan ? Math.max(0, saved.scans - 1) : saved.scans, marked: saved.marked }
    const job = new PaintJob(log, canvas, target, intent, state, chunkSeed)
    if (saved.midScan && saved.visited && saved.covered) job.carry = { visited: saved.visited, covered: saved.covered }
    return job
  }

  snapshot(): SavedPlan {
    const state = { pass: this.state.pass, strokesInPass: this.state.strokesInPass, scans: this.state.scans, marked: this.state.marked }
    if (this.queue.length === 0) return { ...state, midScan: false }
    return { ...state, midScan: true, visited: packBits(this.visited), covered: packBits(this.covered) }
  }

  /** Start a sitting. Paint from earlier days is drier and takes new paint on top. */
  session(day: number, minute: number) {
    this.log.session(day, minute)
    this.canvas.day = day
  }

  get done(): boolean {
    return this.state.pass >= PASS_COUNT
  }

  /** Return to a finished lay-out for another round of corrections against today's scene. */
  reopen() {
    if (this.state.pass < PASS_COUNT) return
    this.state = { pass: PASS_COUNT, strokesInPass: 0, scans: 0 }
    this.queue = []
  }

  private spec(): PassSpec | null {
    if (this.state.pass < PASS_COUNT) return PASS_SPECS[this.state.pass]
    if (this.state.pass === PASS_COUNT) return CORRECTIONS
    return null
  }

  /**
   * Paint up to maxStrokes strokes. Returns how many were painted, the sim seconds they took,
   * and whether the plan for this canvas has run out.
   */
  paint(maxStrokes: number): { strokes: number; seconds: number; finished: boolean } {
    let strokes = 0
    let seconds = 0
    while (strokes < maxStrokes) {
      const spec = this.spec()
      if (!spec) break
      const cells = this.cellCount(spec)
      if (this.state.strokesInPass >= cells * spec.budget) {
        this.advance()
        continue
      }
      if (this.queueSpec !== spec || this.queue.length === 0) {
        if (this.state.scans >= spec.scans) {
          this.advance()
          continue
        }
        if (this.state.marked !== this.state.pass) {
          this.log.pass(spec.pass)
          this.state.marked = this.state.pass
        }
        this.queue = this.scan(spec)
        this.queueSpec = spec
        this.coverG = this.cellSize(spec)
        this.coverW = Math.ceil(this.canvas.w / this.coverG)
        this.covered = new Uint8Array(this.coverW * Math.ceil(this.canvas.h / this.coverG))
        this.visited = new Uint8Array(this.covered.length)
        if (this.carry) {
          // a round an earlier tick began: what it already looked at is not looked at again
          const n = this.covered.length
          this.visited = unpackBits(this.carry.visited, n)
          this.covered = unpackBits(this.carry.covered, n)
          const seen = this.visited
          this.queue = this.queue.filter((q) => !seen[this.cellOf(q)])
          this.carry = null
        }
        this.state.scans++
        if (this.queue.length === 0) continue
      }
      const p = this.queue.pop()!
      // A long stroke already laid across this cell in this round: usually leave it alone, so
      // marks keep their length instead of being buried under their neighbours.
      const cell = this.cellOf(p)
      this.visited[cell] = 1
      const filling = spec.pass === PASS.layIn && this.state.scans > 1
      if (!filling && this.covered[cell] && this.random() < 0.8) continue
      const r = this.strokeAt(p, spec)
      if (r) {
        strokes++
        seconds += spec.seconds * this.hand + r.mixed * this.mixSeconds
        this.state.strokesInPass++
      }
    }
    return { strokes, seconds, finished: this.state.pass >= PASS_COUNT }
  }

  private cellOf(p: number): number {
    return Math.floor((p % this.canvas.w) / this.coverG) + Math.floor(p / this.canvas.w / this.coverG) * this.coverW
  }

  private advance() {
    this.state = { pass: this.state.pass + 1, strokesInPass: 0, scans: 0 }
    this.queue = []
    this.queueSpec = null
  }

  private widthScale(): number {
    return 0.85 + 0.4 * this.intent.looseness
  }

  private cellCount(spec: PassSpec): number {
    const g = this.cellSize(spec)
    return Math.ceil(this.canvas.w / g) * Math.ceil(this.canvas.h / g)
  }

  private cellSize(spec: PassSpec): number {
    return Math.max(2, Math.round(spec.width * this.widthScale() * this.canvas.scale * spec.grid))
  }

  /** Bring the cached colour of the canvas up to date where strokes have landed. */
  private refresh() {
    const { canvas, lab, lin } = this
    const W = canvas.w
    for (let ty = 0; ty < this.tilesY; ty++) {
      for (let tx = 0; tx < this.tilesX; tx++) {
        const t = ty * this.tilesX + tx
        if (!this.dirty[t]) continue
        this.dirty[t] = 0
        const rect: Rect = { x0: tx * TILE, y0: ty * TILE, x1: Math.min(W, tx * TILE + TILE), y1: Math.min(canvas.h, ty * TILE + TILE) }
        canvas.colourLinear(lin, rect)
        for (let y = rect.y0; y < rect.y1; y++)
          for (let x = rect.x0; x < rect.x1; x++) {
            const p = (y * W + x) * 3
            linearToOklab(lin[p], lin[p + 1], lin[p + 2], lab, p)
          }
      }
    }
  }

  private markDirty(r: Rect) {
    const tx0 = Math.max(0, Math.floor(r.x0 / TILE))
    const ty0 = Math.max(0, Math.floor(r.y0 / TILE))
    const tx1 = Math.min(this.tilesX - 1, Math.floor((r.x1 - 1) / TILE))
    const ty1 = Math.min(this.tilesY - 1, Math.floor((r.y1 - 1) / TILE))
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.dirty[ty * this.tilesX + tx] = 1
  }

  /** Cells where the canvas is still wrong, as pixel indices to paint at, in random order. */
  private scan(spec: PassSpec): number[] {
    this.refresh()
    const T = this.target.level(spec.sigma).data
    const { lab, canvas } = this
    const W = canvas.w
    const H = canvas.h
    const g = this.cellSize(spec)
    const out: number[] = []
    const layIn = spec.pass === PASS.layIn
    for (let cy = 0; cy < H; cy += g) {
      for (let cx = 0; cx < W; cx += g) {
        const x1 = Math.min(W, cx + g)
        const y1 = Math.min(H, cy + g)
        if (layIn && this.state.scans > 0) {
          // then he scrubs the wash into whatever ground still shows between those strokes
          // (Revision 1: gaps left here stayed bare under everything after, as white specks)
          let bare = -1
          for (let y = cy; y < y1 && bare < 0; y++)
            for (let x = cx; x < x1; x++)
              if (canvas.thick[y * W + x] < 0.35) {
                bare = y * W + x
                break
              }
          if (bare >= 0) out.push(bare)
          continue
        }
        if (layIn) {
          // the whole canvas is laid in thinly, to kill the white of the ground; a lay-in resumed
          // on a later tick passes over what is already laid in (on a fresh canvas, nothing is)
          const x = Math.min(W - 1, Math.floor(cx + this.random() * (x1 - cx)))
          const y = Math.min(H - 1, Math.floor(cy + this.random() * (y1 - cy)))
          if (canvas.thick[y * W + x] < 0.35) out.push(y * W + x)
          continue
        }
        let sum = 0
        let best = -1
        let bi = 0
        for (let y = cy; y < y1; y++)
          for (let x = cx; x < x1; x++) {
            const p = (y * W + x) * 3
            const dL = lab[p] - T[p]
            const da = lab[p + 1] - T[p + 1]
            const db = lab[p + 2] - T[p + 2]
            const d = Math.sqrt(dL * dL * 1.3 + da * da + db * db)
            sum += d
            if (d > best) {
              best = d
              bi = y * W + x
            }
          }
        const mean = sum / ((x1 - cx) * (y1 - cy))
        if (mean > spec.threshold) out.push(bi)
      }
    }
    // shuffle
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      const t = out[i]
      out[i] = out[j]
      out[j] = t
    }
    return out
  }

  private gauss(): number {
    if (this.spare !== null) {
      const s = this.spare
      this.spare = null
      return s
    }
    let u = 0
    let v = 0
    while (u === 0) u = this.random()
    while (v === 0) v = this.random()
    const m = Math.sqrt(-2 * Math.log(u))
    this.spare = m * Math.sin(2 * Math.PI * v)
    return m * Math.cos(2 * Math.PI * v)
  }

  private pick<T>(list: [T, number][]): T {
    let r = this.random()
    for (const [v, w] of list) {
      if (r < w) return v
      r -= w
    }
    return list[list.length - 1][0]
  }

  /**
   * The direction (doubled-angle vector) strokes should take here: the form where the scene has
   * a clear direction at this scale, else the form at a broader scale (the lie of a whole bush or
   * bank), and only where neither is clear his habitual hand, which wanders across the canvas.
   */
  private direction(field: OrientationField, broad: OrientationField, x: number, y: number): [number, number] {
    const W = this.canvas.w
    const xi = Math.max(0, Math.min(W - 1, Math.round(x)))
    const yi = Math.max(0, Math.min(this.canvas.h - 1, Math.round(y)))
    const p = yi * W + xi
    const it = this.intent
    const sc = this.canvas.scale
    // His hand keeps to a few habitual directions, one holding each patch of the canvas, and
    // wanders within it. (Revision 1: one global diagonal read as "parallel, computer-generated
    // diagonal dabs" to the round 1 judges.)
    const fam = noise2(it.seed + 17, x / (170 * sc), y / (170 * sc))
    const base = fam < 0.4 ? it.handAngle : fam < 0.72 ? it.handAngle + 1.15 : 0.08
    const hand = base + (noise2(it.seed, x / (110 * sc), y / (110 * sc)) - 0.5) * 1.8 * (0.3 + it.looseness)
    const fx2 = broad.data[p * 3]
    const fy2 = broad.data[p * 3 + 1]
    const s2 = Math.min(1, broad.data[p * 3 + 2] * 2.2) * (1 - 0.5 * it.handWeight)
    let vx = s2 * (fx2 * fx2 - fy2 * fy2) + (1 - s2) * Math.cos(2 * hand)
    let vy = s2 * (2 * fx2 * fy2) + (1 - s2) * Math.sin(2 * hand)
    const fx = field.data[p * 3]
    const fy = field.data[p * 3 + 1]
    const sw = Math.min(1, field.data[p * 3 + 2] * 1.8) * (1 - 0.4 * it.handWeight)
    vx = sw * (fx * fx - fy * fy) + (1 - sw) * vx
    vy = sw * (2 * fx * fy) + (1 - sw) * vy
    const hints = this.target.hints
    if (hints) {
      const hw = hints.weight[p]
      if (hw > 0) {
        vx = vx * (1 - hw) + hw * Math.cos(2 * hints.angle[p])
        vy = vy * (1 - hw) + hw * Math.sin(2 * hints.angle[p])
      }
    }
    return [vx, vy]
  }

  private strokeAt(p: number, spec: PassSpec): { mixed: number } | null {
    const { canvas, intent } = this
    const W = canvas.w
    const sc = canvas.scale
    const cx = (p % W) + 0.5
    const cy = Math.floor(p / W) + 0.5
    const T = this.target.level(spec.sigma).data
    const field = this.target.field(spec.fieldSigma)
    const broad = this.target.field(spec.fieldSigma * 3)
    const L0 = T[p * 3]
    const a0 = T[p * 3 + 1]
    const b0 = T[p * 3 + 2]

    // How busy the scene is here, 0 (a quiet sky, still water) to 1 (foliage, flowers, a facade).
    // (Revision 1: round 1's paintings were worked the same way all over; his quiet passages are
    // worked closer to one colour, with fewer and longer marks, and the busy ones are broken up.)
    const later = spec.pass !== PASS.layIn
    const busy = later ? this.target.detail(spec.sigma)[p] : 0.5
    const calm = 0.3 + 1.5 * busy
    // the last small touches go where there is something to say
    if (spec.pass === PASS.touches && this.random() > 0.25 + 0.75 * busy) return null

    // the colour he mixes: what he sees here, broken
    // Broken colour: most touches are the colour seen there, varied; some are a neighbouring
    // hue placed beside it (cooler and a little darker, or warmer and a little lighter); a few
    // are its complement. Side by side they mix in the eye rather than on the palette.
    const j = spec.jitter * (0.3 + 0.7 * intent.brokenness) * calm
    let L = L0
    let C = Math.sqrt(a0 * a0 + b0 * b0)
    let h = Math.atan2(b0, a0)
    const roll = this.random()
    // complements belong where the passage is already broken up; alone in a quiet sky, one reads as a slip
    const pc = spec.complement * intent.brokenness * busy
    const pa = spec.analogous * intent.brokenness
    let complement = false
    if (roll < pc && C > 0.03) {
      // a complement only vibrates at the same value and a low chroma; louder, it is a spot
      complement = true
      h += Math.PI + this.gauss() * 0.3
      C = C * 0.25 + 0.014
      L += this.gauss() * 0.012
    } else if (roll < pc + pa) {
      // Revision 1: neighbouring touches differ more in value and less in hue. Round 1's
      // paintings had 1.65x the museum works' hue busyness at stroke scale and less value play.
      const side = this.random() < 0.5 ? -1 : 1
      h += side * (0.2 + 0.2 * this.random())
      L += side * 0.04 * (0.5 + this.random()) * calm
      C = Math.max(0.025, C * (1 + 0.1 * this.random()))
    } else {
      h += this.gauss() * 0.06 * j
      L += this.gauss() * 0.04 * j
      C = Math.max(0, C * (1 + this.gauss() * 0.12 * j))
    }
    // Touches of different hues side by side grey each other a little in the eye, so each one is
    // mixed a little purer than the colour it has to make.
    if (spec.pass !== PASS.layIn && !complement) C *= 1 + 0.1 * intent.brokenness * Math.min(1, spec.analogous * 2)
    L = Math.max(0.2, Math.min(0.985, L))
    const recipe = this.book.match(L, C * Math.cos(h), C * Math.sin(h))

    // Its size: broad where the scene is quiet, smaller where it is busy, and never two quite
    // alike (Revision 1: round 1's judges saw "evenly sized dabs" everywhere). Some touches are
    // short dabs; some, in quiet passages, are scumbles: a half-dry brush dragged broadly over the
    // paint below so that it catches on the ridges and leaves the colour under it showing.
    const sizeF = later ? 1.45 - 0.65 * busy : 1
    const scumble = (spec.pass === PASS.masses || spec.pass === PASS.broken) && this.random() < 0.3 * (1 - busy) * (1 - busy)
    let width = spec.width * this.widthScale() * sizeF * Math.exp(this.gauss() * 0.25)
    width = Math.max(spec.width * 0.45, Math.min(spec.width * 2.4, width))
    let len = (spec.len[0] + (spec.len[1] - spec.len[0]) * this.random()) * (0.8 + 0.5 * intent.looseness) * (0.7 + 0.3 * sizeF) * Math.exp(this.gauss() * 0.2)
    if (scumble) {
      width *= 1.2
      len *= 1.25
    } else if (complement) {
      width *= 0.75
      len = width * (1 + 0.8 * this.random())
    } else if (spec.pass >= PASS.broken && this.random() < 0.06 + 0.22 * busy) len = width * (0.9 + 0.8 * this.random())

    // its shape: follow the direction field both ways from the cell, stopping where the scene
    // turns a different colour (Hertzmann's rule: stop when the stroke would make it worse)
    const step = Math.max(1.5, width * 0.45) * sc
    const steps = Math.max(1, Math.round((len * sc) / 2 / step))
    const [vx, vy] = this.direction(field, broad, cx, cy)
    let ang = 0.5 * Math.atan2(vy, vx) + this.gauss() * spec.anglePlay * (0.5 + intent.looseness)
    let dx = Math.cos(ang)
    let dy = Math.sin(ang)
    if (this.random() < 0.5) {
      dx = -dx
      dy = -dy
    }
    const lab = this.lab
    const minSteps = Math.max(1, Math.round(steps * 0.35))
    const trace = (sx: number, sy: number, tx: number, ty: number): [number, number][] => {
      const pts: [number, number][] = []
      let x = sx
      let y = sy
      let ddx = tx
      let ddy = ty
      for (let i = 0; i < steps; i++) {
        const nx = x + ddx * step
        const ny = y + ddy * step
        if (nx < -2 || ny < -2 || nx > W + 2 || ny > canvas.h + 2) break
        const xi = Math.max(0, Math.min(W - 1, Math.round(nx)))
        const yi = Math.max(0, Math.min(canvas.h - 1, Math.round(ny)))
        const q = (yi * W + xi) * 3
        if (i >= minSteps) {
          const dT = dist(T[q], T[q + 1], T[q + 2], L0, a0, b0)
          const dC = dist(T[q], T[q + 1], T[q + 2], lab[q], lab[q + 1], lab[q + 2])
          // (Revision 1: a looser tolerance, so marks run across small changes the way a
          // painter's do, instead of tracing the photograph's edges)
          if (dT > Math.max(0.085, dC)) break
        }
        x = nx
        y = ny
        pts.push([x, y])
        const [ux, uy] = this.direction(field, broad, x, y)
        ang = 0.5 * Math.atan2(uy, ux)
        let ex = Math.cos(ang)
        let ey = Math.sin(ang)
        if (ex * ddx + ey * ddy < 0) {
          ex = -ex
          ey = -ey
        }
        // a hand does not turn on a pin: keep most of the heading
        const mx = ddx * 0.65 + ex * 0.35
        const my = ddy * 0.65 + ey * 0.35
        const ml = Math.sqrt(mx * mx + my * my) || 1
        ddx = mx / ml
        ddy = my / ml
      }
      return pts
    }
    const fwd = trace(cx, cy, dx, dy)
    const back = trace(cx, cy, -dx, -dy)
    const pts: [number, number][] = [...back.reverse(), [cx, cy], ...fwd]
    let p0 = pts[0]
    let p2 = pts[pts.length - 1]
    if (pts.length < 2) {
      p0 = [cx - dx * step * 0.5, cy - dy * step * 0.5]
      p2 = [cx + dx * step * 0.5, cy + dy * step * 0.5]
    }
    const pm = pts[Math.floor(pts.length / 2)]
    let c1x = 2 * pm[0] - 0.5 * (p0[0] + p2[0])
    let c1y = 2 * pm[1] - 0.5 * (p0[1] + p2[1])
    // A wrist sweeps a long mark into a curve, but a short touch goes down nearly straight.
    // (Revision 1: short marks that followed the field closely curled into hooks and swirls.)
    {
      const mx = 0.5 * (p0[0] + p2[0])
      const my = 0.5 * (p0[1] + p2[1])
      const chord = Math.hypot(p2[0] - p0[0], p2[1] - p0[1])
      const dev = Math.hypot(c1x - mx, c1y - my)
      const maxDev = chord * (spec.pass === PASS.layIn || spec.pass === PASS.masses ? 0.5 : 0.18)
      if (dev > maxDev && dev > 0) {
        c1x = mx + ((c1x - mx) * maxDev) / dev
        c1y = my + ((c1y - my) * maxDev) / dev
      }
    }

    // paint and pressure: thick in the lights, thinner in the shadows
    const light = smooth(0.7, 0.9, L)
    let load = lerpRange(spec.load, this.random())
    const thin = lerpRange(spec.thin, this.random())
    let pressure = lerpRange(spec.pressure, this.random())
    if (spec.pass !== PASS.layIn) {
      load = Math.min(255, load + light * intent.impasto * 70)
      // quiet passages are brushed out flat under a firmer hand; busy ones are touched in lightly
      // and keep their ridges (Revision 1: the relief was the same everywhere)
      pressure = Math.max(60, Math.min(255, pressure - light * intent.impasto * 50 + (0.5 - busy) * 100))
    }
    let tool = this.pick(spec.tools)
    // a pointed round makes commas; in a quiet passage he lays the flat of a brush instead
    if (tool === TOOL.round && busy < 0.35) tool = TOOL.filbert
    if (spec.pass === PASS.masses && light > 0.5 && this.random() < intent.impasto * 0.04) tool = TOOL.knife
    if (scumble) {
      tool = TOOL.flat
      load = 55 + 55 * this.random()
      pressure = 90 + 45 * this.random()
    }

    const before = this.log.pileParts.length
    const pile = this.log.pile(recipe.parts)
    let mixed = 0
    if (pile >= canvas.piles.length) {
      canvas.addPile(recipe.parts)
      mixed = this.log.pileParts.length - before
    }
    const inv = 1 / sc
    const s: Stroke = quantise({
      tool,
      x0: clampC(p0[0] * inv, canvas.canonW),
      y0: clampC(p0[1] * inv, canvas.canonH),
      x1: clampC(c1x * inv, canvas.canonW),
      y1: clampC(c1y * inv, canvas.canonH),
      x2: clampC(p2[0] * inv, canvas.canonW),
      y2: clampC(p2[1] * inv, canvas.canonH),
      width,
      pile,
      load,
      thin,
      pressure,
      seed: Math.floor(this.random() * 65536),
    })
    const r = canvas.applyStroke(s)
    this.log.stroke(s)
    if (r) this.markDirty(r)
    this.markCovered(p0, [c1x, c1y], p2, width * sc * 0.35)
    return { mixed }
  }

  private markCovered(a: [number, number], b: [number, number], c: [number, number], radius: number) {
    const g = this.coverG
    const rows = this.covered.length / this.coverW
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])
    const n = Math.max(1, Math.ceil(len / (g * 0.5)))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const mt = 1 - t
      const x = mt * mt * a[0] + 2 * mt * t * b[0] + t * t * c[0]
      const y = mt * mt * a[1] + 2 * mt * t * b[1] + t * t * c[1]
      const gx0 = Math.max(0, Math.floor((x - radius) / g))
      const gx1 = Math.min(this.coverW - 1, Math.floor((x + radius) / g))
      const gy0 = Math.max(0, Math.floor((y - radius) / g))
      const gy1 = Math.min(rows - 1, Math.floor((y + radius) / g))
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) this.covered[gy * this.coverW + gx] = 1
    }
  }

  /** Step back from the easel: how covered is the canvas, and how far is it from what he sees. */
  stepBack(): StepBack {
    this.refresh()
    const { canvas, lab } = this
    const n = canvas.w * canvas.h
    const sigma = 3
    const C = blurLab({ w: canvas.w, h: canvas.h, data: lab }, sigma * canvas.scale).data
    const T = this.target.level(sigma).data
    let err = 0
    for (let i = 0; i < n; i++) err += dist(C[i * 3], C[i * 3 + 1], C[i * 3 + 2], T[i * 3], T[i * 3 + 1], T[i * 3 + 2])
    return { coverage: 1 - canvas.bareFraction(), error: err / n }
  }

  /**
   * Scrape a passage: the palette knife drags the body of the paint off the part of the canvas
   * furthest from what he sees, down to a stain in the weave, so it can be painted again. The
   * passage is then repainted by the plan (a finished plan reopens for a round of corrections).
   * Returns the strokes, their sim seconds, and the passage in canonical pixels.
   */
  scrapeWorst(): { strokes: number; seconds: number; rect: Rect } | null {
    const { canvas, lab } = this
    if (canvas.piles.length === 0) return null
    this.refresh()
    const W = canvas.w
    const T = this.target.level(3).data
    const B = Math.min(2 * TILE, canvas.w, canvas.h)
    let best = -1
    let bx = 0
    let by = 0
    for (let y0 = 0; y0 + B <= canvas.h; y0 += TILE / 2)
      for (let x0 = 0; x0 + B <= W; x0 += TILE / 2) {
        let s = 0
        for (let y = y0; y < y0 + B; y += 2)
          for (let x = x0; x < x0 + B; x += 2) {
            const p = (y * W + x) * 3
            s += dist(lab[p], lab[p + 1], lab[p + 2], T[p], T[p + 1], T[p + 2])
          }
        if (s > best) {
          best = s
          bx = x0
          by = y0
        }
      }
    const sc = canvas.scale
    const inv = 1 / sc
    const knife = 30
    const rows = Math.max(2, Math.ceil(B / (knife * sc * 0.7)))
    let strokes = 0
    for (let r = 0; r < rows; r++) {
      const y = by + ((r + 0.5) * B) / rows + (this.random() - 0.5) * 3
      const bow = (this.random() - 0.5) * 6
      const s: Stroke = quantise({
        tool: TOOL.scrape,
        x0: clampC((bx - 4) * inv, canvas.canonW),
        y0: clampC(y * inv, canvas.canonH),
        x1: clampC((bx + B / 2) * inv, canvas.canonW),
        y1: clampC((y + bow) * inv, canvas.canonH),
        x2: clampC((bx + B + 4) * inv, canvas.canonW),
        y2: clampC((y + (this.random() - 0.5) * 4) * inv, canvas.canonH),
        width: knife,
        pile: 0,
        load: 0,
        thin: 0,
        pressure: 200 + Math.floor(this.random() * 40),
        seed: Math.floor(this.random() * 65536),
      })
      const hit = canvas.applyStroke(s)
      this.log.stroke(s)
      if (hit) this.markDirty(hit)
      strokes++
    }
    // the round under way was planned against the paint that is now gone
    this.queue = []
    this.queueSpec = null
    if (this.done) this.reopen()
    return { strokes, seconds: strokes * 8, rect: { x0: Math.round(bx * inv), y0: Math.round(by * inv), x1: Math.round((bx + B) * inv), y1: Math.round((by + B) * inv) } }
  }

  /**
   * Date the canvas, the way he dated a canvas only once he judged it finished: the year, small,
   * in the lower right, with a pointed round brush in red. Never a name: these are not his
   * pictures. Lighter red over a dark corner, deep red over a light one.
   */
  sign(text: string): { strokes: number; seconds: number } {
    const { canvas, lab } = this
    if (canvas.piles.length === 0) return { strokes: 0, seconds: 0 }
    this.refresh()
    const H = 26
    const advance = H * 0.7
    const glyphs = [...text].map((c) => GLYPHS[c]).filter(Boolean)
    const right = canvas.canonW - 30
    const bottom = canvas.canonH - 24
    let x = right - glyphs.length * advance
    const top = bottom - H
    // how light is the corner it goes on?
    const sc = canvas.scale
    let sumL = 0
    let n = 0
    for (let yy = Math.floor(top * sc); yy < Math.ceil(bottom * sc); yy++)
      for (let xx = Math.floor(x * sc); xx < Math.ceil(right * sc); xx++) {
        sumL += lab[(yy * canvas.w + xx) * 3]
        n++
      }
    const light = n ? sumL / n > 0.6 : true
    const parts = new Array(NP).fill(0)
    parts[pigmentIndex("vermilion")] = 255
    parts[pigmentIndex("madder")] = light ? 210 : 40
    if (!light) parts[WHITE] = 70
    const pile = this.log.pile(parts)
    let mixed = 0
    if (pile >= canvas.piles.length) {
      canvas.addPile(parts)
      mixed = 1
    }
    this.log.pass(PASS.signature)
    let strokes = 0
    const j = () => (this.random() - 0.5) * 0.05
    for (const g of glyphs) {
      const slant = (yN: number) => (1 - yN) * 0.12 * H
      for (const [ax, ay, bx2, by2, cx, cy] of g) {
        const P = (u: number, v: number): [number, number] => [x + (u + j()) * advance * 0.82 + slant(v), top + (v + j()) * H]
        const p0 = P(ax, ay)
        const p1 = P(bx2, by2)
        const p2 = P(cx, cy)
        const s: Stroke = quantise({
          tool: TOOL.round,
          x0: clampC(p0[0], canvas.canonW),
          y0: clampC(p0[1], canvas.canonH),
          x1: clampC(p1[0], canvas.canonW),
          y1: clampC(p1[1], canvas.canonH),
          x2: clampC(p2[0], canvas.canonW),
          y2: clampC(p2[1], canvas.canonH),
          width: 3.6,
          pile,
          load: 175,
          thin: 50,
          pressure: 150,
          seed: Math.floor(this.random() * 65536),
        })
        const hit = canvas.applyStroke(s)
        this.log.stroke(s)
        if (hit) this.markDirty(hit)
        strokes++
      }
      x += advance
    }
    return { strokes, seconds: strokes * 4 + mixed * 25 }
  }
}

/** Digits as quadratic strokes in a unit box (x right, y down): x0 y0, control, x2 y2. */
const GLYPHS: Record<string, [number, number, number, number, number, number][]> = {
  "0": [[0.5, 0, 0, 0.5, 0.45, 1], [0.45, 1, 1.05, 0.55, 0.5, 0]],
  "1": [[0.25, 0.22, 0.45, 0.12, 0.6, 0], [0.6, 0, 0.55, 0.5, 0.5, 1]],
  "2": [[0.15, 0.25, 0.5, -0.15, 0.85, 0.3], [0.85, 0.3, 0.6, 0.6, 0.1, 1], [0.1, 1, 0.5, 0.95, 0.9, 1]],
  "3": [[0.15, 0.12, 0.85, -0.12, 0.45, 0.48], [0.45, 0.48, 1.05, 0.75, 0.15, 0.95]],
  "4": [[0.65, 0, 0.4, 0.35, 0.1, 0.68], [0.1, 0.68, 0.5, 0.66, 0.9, 0.66], [0.66, 0.35, 0.64, 0.7, 0.62, 1]],
  "5": [[0.85, 0, 0.55, 0.02, 0.25, 0], [0.25, 0, 0.22, 0.25, 0.2, 0.45], [0.2, 0.45, 1.1, 0.4, 0.15, 1]],
  "6": [[0.8, 0.05, 0.1, 0.2, 0.25, 0.95], [0.25, 0.95, 0.95, 0.95, 0.25, 0.55]],
  "7": [[0.1, 0, 0.5, 0.03, 0.9, 0], [0.9, 0, 0.55, 0.45, 0.35, 1]],
  "8": [[0.5, 0.48, -0.1, 0.2, 0.5, 0], [0.5, 0, 1.05, 0.2, 0.5, 0.48], [0.5, 0.48, -0.15, 0.8, 0.5, 1], [0.5, 1, 1.15, 0.8, 0.5, 0.48]],
  "9": [[0.8, 0.3, 0.45, -0.15, 0.2, 0.3], [0.2, 0.3, 0.45, 0.7, 0.8, 0.3], [0.8, 0.3, 0.75, 0.75, 0.35, 1]],
}

function dist(L1: number, a1: number, b1: number, L2: number, a2: number, b2: number): number {
  const dL = L1 - L2
  const da = a1 - a2
  const db = b1 - b2
  return Math.sqrt(dL * dL * 1.3 + da * da + db * db)
}

function lerpRange(r: [number, number], t: number): number {
  return r[0] + (r[1] - r[0]) * t
}

function clampC(v: number, max: number): number {
  return v < 0 ? 0 : v > max ? max : v
}

void NP
