# Blind test, round 1: valid, and the engine failed

Judged on Friday 4 December 2026, 16:38–16:42 EST, against the engine at commit `dd2e884`. The
design, questions and thresholds are in [`../PREREGISTRATION.md`](../PREREGISTRATION.md), committed
in `e3ee26e` before any judge saw an image. The key's SHA-256 matches the pre-registered
`417b871c…aeb9`.

## Result

| Group | "Reads as Impressionist" (yes-rate, 3 judges × 6 images) | Picked as computer-made (Q2) |
|---|---|---|
| Museum | **1.00** (18/18) | 0.00 |
| Engine | **0.67** (12/18) | 1.00 |
| Filter control | **0.00** (0/18) | 1.00 |

- **Valid:** museum 1.00 ≥ 0.80, and museum − filter = 1.00 ≥ 0.30. The judges told real paintings
  from the filter without error.
- **Gate: failed.** Engine − filter = 0.67 ≥ 0.40 passes, but the engine's yes-rate of 0.67 is
  below the required 0.75.
- The split is by judge, not by image. claude-sonnet-5.5 and gpt-6.2-sol said yes to all six
  engine paintings; gemini-4-argon said no to all six.
- **Question 2 (diagnostic only):** every judge picked exactly the twelve computer-made images.
  Gemini noticed that each engine painting and a filter image share a photograph, which the
  design makes unavoidable (the control must be the same photos). The others named the marks.

No follow-up message was needed: every judge gave 18 clear answers. No judge was replaced.

## What the judges said about the engine's paintings

Their exact answers are in [`answers/`](answers/). The recurring points:

- **The strokes are too alike.** "Uniform, flat synthetic ribbon strokes", "Repetitive, opaque
  procedural dabs", "Mechanically regular, flat digital brush marks", "Every stroke shares the
  same flat, textureless digital brush stamp", "Same-size curved strokes cover sky, trees and
  path evenly", "Evenly sized dabs".
- **No surface.** "lack bristle texture, canvas weave, and authentic optical color mixing", "no
  canvas weave or paint thickness", "no canvas texture or paint relief", "lack real pigment
  depth, varied touch, and canvas grain".
- **One direction.** "Parallel, computer-generated diagonal dabs", "The same diagonal dabs cover
  the clouds and the garden path".
- **Colour noise rather than colour.** "synthetic purple-green color noise", "oddly shifted maroon
  and green colors", "algorithmic color jitter", and "if a bit muddy".

The museum works were praised for the opposite: "visible canvas texture", "woven canvas grain",
"Layered, nuanced oil impasto", "Varied broken brushwork", "natural tonal modulation".

A 1:1 comparison at the judged size bears this out. Each engine stroke is a crisp, flat-filled
shape with a hard outline, all of a size, laid evenly over the whole picture. The museum
surfaces have soft edges that merge wet into wet, streaks inside each mark, broad quiet areas
next to busy ones, and a ground and weave that show through.

## Next

Revision 1 of the engine, then round 2 with fresh judges and a new shuffle, under the same
pre-registration. The round's images are in [`images/`](images/) and its key is
[`key.json`](key.json).

These judges are language models, not people.
