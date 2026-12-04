// The palette: which pile of paint to mix for a colour he wants.
//
// A painter does not dial in an RGB value; he mixes two or three tubes and some white. The
// recipe book lists the mixtures he can make from today's palette (single pigments, pairs and
// a few triples, each at a ladder of white), with the colour each one dries to as an opaque
// masstone under Kubelka–Munk. Matching a wanted colour picks the nearest mixture, with a small
// cost for every extra tube, because simple mixtures stay clean and muddy ones do not.
//
// Planner-only (not replayed), so it may use Math freely.
import { NP, PIGMENTS, WHITE, masstoneLinear, pigmentIndex } from "./km"
import { linearToOklab } from "./color"

export interface Recipe {
  /** u8 parts per pigment, as the stroke log stores them */
  parts: number[]
  L: number
  a: number
  b: number
  /** chromatic pigments in the mix */
  n: number
}

const WHITE_LEVELS = [0, 0.25, 0.45, 0.6, 0.72, 0.81, 0.87, 0.91, 0.94, 0.96, 0.975, 0.985, 0.992]
const PAIR_RATIOS = [0.15, 0.3, 0.5, 0.7, 0.85]
const TRIPLES = [
  [0.6, 0.2, 0.2],
  [0.2, 0.6, 0.2],
  [0.2, 0.2, 0.6],
  [0.34, 0.33, 0.33],
  [0.45, 0.45, 0.1],
  [0.45, 0.1, 0.45],
  [0.1, 0.45, 0.45],
]
/** OKLab distance added per extra chromatic pigment (about a just-visible difference). */
const EXTRA_PIGMENT_COST = 0.006

export class RecipeBook {
  readonly recipes: Recipe[] = []
  private memo = new Map<number, Recipe>()
  private Ls: Float64Array
  private As: Float64Array
  private Bs: Float64Array
  private pen: Float64Array

  constructor(palette: readonly string[]) {
    const chroma = palette.map(pigmentIndex).filter((i) => i !== WHITE)
    const mixes: number[][] = []
    for (const i of chroma) mixes.push(frac([[i, 1]]))
    for (let x = 0; x < chroma.length; x++)
      for (let y = x + 1; y < chroma.length; y++) for (const r of PAIR_RATIOS) mixes.push(frac([[chroma[x], r], [chroma[y], 1 - r]]))
    for (let x = 0; x < chroma.length; x++)
      for (let y = x + 1; y < chroma.length; y++)
        for (let z = y + 1; z < chroma.length; z++)
          for (const t of TRIPLES) mixes.push(frac([[chroma[x], t[0]], [chroma[y], t[1]], [chroma[z], t[2]]]))
    mixes.push(frac([]))
    const seen = new Set<string>()
    const lin = new Float64Array(3)
    const lab = new Float64Array(3)
    const c = new Float64Array(NP)
    for (const m of mixes) {
      const chromaSum = m.reduce((s, v, i) => (i === WHITE ? s : s + v), 0)
      const levels = chromaSum === 0 ? [1] : WHITE_LEVELS
      for (const w of levels) {
        const f = m.map((v, i) => (i === WHITE ? w : v * (1 - w)))
        const top = Math.max(...f)
        const parts = f.map((v) => Math.round((255 * v) / top))
        const key = parts.join(",")
        if (seen.has(key)) continue
        seen.add(key)
        const sum = parts.reduce((s, v) => s + v, 0)
        for (let i = 0; i < NP; i++) c[i] = parts[i] / sum
        masstoneLinear(c, 0, lin)
        linearToOklab(lin[0], lin[1], lin[2], lab)
        const n = parts.filter((v, i) => i !== WHITE && v > 0).length
        this.recipes.push({ parts, L: lab[0], a: lab[1], b: lab[2], n })
      }
    }
    const N = this.recipes.length
    this.Ls = new Float64Array(N)
    this.As = new Float64Array(N)
    this.Bs = new Float64Array(N)
    this.pen = new Float64Array(N)
    this.recipes.forEach((r, i) => {
      this.Ls[i] = r.L
      this.As[i] = r.a
      this.Bs[i] = r.b
      this.pen[i] = Math.max(0, r.n - 1) * EXTRA_PIGMENT_COST
    })
  }

  /** The mixture whose masstone is nearest to the wanted OKLab colour. */
  match(L: number, a: number, b: number): Recipe {
    const key = (Math.round(L * 250) << 20) ^ ((Math.round(a * 250) + 512) << 10) ^ (Math.round(b * 250) + 512)
    const hit = this.memo.get(key)
    if (hit) return hit
    let best = Infinity
    let bi = 0
    const { Ls, As, Bs, pen } = this
    for (let i = 0; i < Ls.length; i++) {
      const dL = (Ls[i] - L) * 1.15
      const da = As[i] - a
      const db = Bs[i] - b
      const d = Math.sqrt(dL * dL + da * da + db * db) + pen[i]
      if (d < best) {
        best = d
        bi = i
      }
    }
    const r = this.recipes[bi]
    this.memo.set(key, r)
    return r
  }
}

function frac(pairs: [number, number][]): number[] {
  const f = new Array(NP).fill(0)
  for (const [i, v] of pairs) f[i] += v
  return f
}

export const ALL_PIGMENTS = PIGMENTS.map((p) => p.id)
