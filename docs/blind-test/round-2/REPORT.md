# Blind test, round 2: valid, and the engine passed

Judged on Friday 4 December 2026, 19:46–19:51 EST, against engine revision 1 at commit
`7655234`. The design, questions and thresholds are in
[`../PREREGISTRATION.md`](../PREREGISTRATION.md), unchanged since `e3ee26e`. This round's row
and disclosure were committed in `dad6430` before any judge saw an image. The key's SHA-256
matches the pre-registered `3d4357db…b2f7`.

## Result

| Group | "Reads as Impressionist" (yes-rate, 3 judges × 6 images) | Picked as computer-made (Q2) |
|---|---|---|
| Museum | **0.83** (15/18) | 0.22 |
| Engine | **0.89** (16/18) | 0.89 |
| Filter control | **0.11** (2/18) | 0.89 |

- **Valid:** museum 0.83 ≥ 0.80, and museum − filter = 0.72 ≥ 0.30. The margin on the first
  condition is one answer: a fourth "no" to a museum painting would have made the round invalid.
- **Gate: passed.** The engine's yes-rate of 0.89 is at least 0.75, and engine − filter = 0.78
  is at least 0.40.
- **By judge:**
  - claude-sonnet-5.5 and gpt-6.2-sol said yes to every museum painting and every engine
    painting, and no to every filter image, as both did in round 1.
  - gemini-4-argon said yes to 4 of 6 engine paintings (none in round 1). Its answers barely
    separated the groups: yes to 3 of 6 museum paintings and 2 of 6 filter images. It called
    Monet's *Irises* and *Poppy Field* and Sisley's *The Seine at Bougival* filters or "digital
    dabs".
- **Question 2 (diagnostic only):**
  - claude-sonnet-5.5 and gpt-6.2-sol again picked exactly the twelve computer-made images.
    Sonnet paired every engine painting with the filter image of the same photograph ("same
    scene as 10"). That's the tell the design can't avoid, because the control has to use the
    same photographs.
  - GPT named the marks: the same stroke repeated across different things.
  - gemini-4-argon's pick was at chance, 4 of 6 from each group.

No follow-up message was needed: every judge gave 18 clear answers. No judge was replaced.

## Per image

| Image | Group | Source | Yes (of 3) | Picked as computer (of 3) |
|---|---|---|---|---|
| 01 | Museum | Monet, *Irises*, 1914–17 (AIC) | 2 | 1 |
| 02 | Museum | Sisley, *Sahurs Meadows in Morning Sun*, 1894 (Met) | 3 | 1 |
| 03 | Museum | Monet, *The Artist's House at Argenteuil*, 1873 (AIC) | 3 | 0 |
| 04 | Museum | Monet, *Water Lilies*, 1906 (AIC) | 3 | 0 |
| 05 | Engine | garden-house | 3 | 3 |
| 06 | Museum | Sisley, *The Seine at Bougival*, 1876 (Met) | 2 | 1 |
| 07 | Filter | pond-willows | 0 | 3 |
| 08 | Filter | pond-willow-reflection | 0 | 3 |
| 09 | Filter | garden-blossom | 0 | 3 |
| 10 | Filter | garden-house | 0 | 3 |
| 11 | Engine | pond-lilypads | 3 | 3 |
| 12 | Engine | pond-willow-reflection | 3 | 2 |
| 13 | Museum | Monet, *Poppy Field (Giverny)*, 1890–91 (AIC) | 2 | 1 |
| 14 | Engine | garden-allee | 3 | 2 |
| 15 | Engine | pond-willows | 2 | 3 |
| 16 | Filter | garden-allee | 1 | 2 |
| 17 | Engine | garden-blossom | 2 | 3 |
| 18 | Filter | pond-lilypads | 1 | 2 |

## What the judges said about the engine's paintings

Their exact answers are in [`answers/`](answers/).

**What reads now.** Most of round 1's complaints don't come back:
- No judge mentions colour noise.
- One painting drew a remark about its stroke direction: "the same slanted stroke shapes" (14).
- The missing surface has become a surface two judges call too even: "a repeating canvas-weave
  texture", "Mechanically uniform impasto stroke embossing".

The judges wrote:
- "Short directional strokes, pastel broken color and outline-free forms";
- "Overlapping mauve, green and cream strokes with canvas texture read as a soft, Monet-like
  lily pond";
- "Directional dabs of gold, green and blue-violet make an atmospheric, broken-color water
  reflection";
- "Broken strokes let the edges of the lily pads merge with the reflections";
- "Thick, expressive directional strokes and interwoven pastel and green pigments across the
  canvas texture".

**What still gives it away** once a judge knows twelve images are computer-made. Some of these
also came up in the yes answers:
- **The stroke is still too even.**
  - "the stroke size is uniform and filter-like"
  - "Same-size swirled strokes spread evenly"
  - "Evenly sized short strokes"
  - "Equal-length strokes at random angles"
  - "Repetitive, swirling algorithmic brush marks of uniform width"
- **The same mark covers every kind of thing.**
  - "The roof, shutters, and flowers all share the same angular stroke pattern"
  - "The same short, ridged strokes repeat on the pads and the water"
  - "The same dragged texture runs across the sky, bark, and lawn"
  - "the strokes don't follow the shapes they cover"
- **The photograph shows through.** Judges cited its perspective, depth of field and smooth
  gradients ("Angular dabs sit on top of a smooth blue gradient").
- **Muddy colour.** Two of the six paintings: "if a bit muddy" (14) and "flat and murky" (17).
- **A dark edge on the branch** in 17, and a canvas weave that repeats evenly across the frame.

## What this means

The gate asks whether the paintings read as Impressionist, and whether they clearly beat a
filter. On both counts the pre-registered answer is yes, and the gate is passed. It isn't a
claim that the paintings pass for human work: two of the three judges could still pick out
every one when they knew the mix. The critique above goes forward into Phase 1. His canvases
are painted from rendered views, and the protocol runs once more on them at the end of the
build.

## Next

Phase 1 opens. Before he paints from it, the view renderer is tested with Phase 0-style
paintings of its own views, as the build plan requires. The round's images are in
[`images/`](images/) and its key is [`key.json`](key.json).

These judges are language models, not people.
