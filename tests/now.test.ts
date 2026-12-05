// The site's one-line "now" says where he is and what he is doing.
import { test } from "node:test"
import assert from "node:assert/strict"

import { doingLine } from "../lib/server/now"
import type { Act } from "../lib/sim/state"

const at = new Date("2026-12-05T11:40:00Z")
const walk = (mind: Act["mind"], reason: string): Act => ({
  verb: "walk",
  place: "water-garden",
  target: "water-garden",
  from: "2026-12-05T11:34:00.000Z",
  until: "2026-12-05T12:06:00.000Z",
  reason,
  mind,
})

test("a walk he chose is a turn round the pond, not a walk to where he already is", () => {
  const s = { place: "water-garden", awake: true } as const
  assert.equal(doingLine(walk("simple", "A turn round the pond."), s, null, at), "He is taking a turn round the pond.")
  assert.equal(doingLine(walk("copilot:claude-haiku-5.5", "a turn round the pond"), s, null, at), "He is taking a turn round the pond.")
  assert.equal(doingLine(walk("world", "To the water garden."), s, null, at), "He is walking to the water garden.")
})
