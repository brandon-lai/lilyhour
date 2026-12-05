# Phase 0: the painting engine's proof

The roadmap's Phase 0 asked for "a set of test paintings and their timelapses", made by the stroke
engine, the canvas simulation and Kubelka–Munk pigment mixing from fixed photographs of the pond and
the garden, with no agent. These are those six paintings, as they stood when the engine passed its
gate. They are AI-made test images, inspired by Claude Monet's way of working; none is a work of his.

- `paintings/`: each final painting at 1024×768, as JPEG.
- `logs/`: each painting's complete stroke log (`.lhsl.gz`, gzip of the binary log format in
  `lib/engine/log.ts`). The log is the painting: replaying it reproduces the image exactly.
- `timelapses/`: each log replayed as a 22-second MP4 (H.264, 1024×768, re-encoded at CRF 25 for size).
  The last frame is the painting.

| Painting | From the photograph | Strokes | Time at the easel | Sittings over | Exact render (SHA-256 of RGBA) |
|---|---|---:|---:|---:|---|
| `pond-willow-reflection` | Jean-Pierre Dalbéra, CC BY 2.0 | 6,498 | 10 h 46 min | 4 days | `c3cb9aa0…f8e52` |
| `pond-willows` | Remi Jouan, CC BY 4.0 | 12,000 | 14 h 31 min | 6 days | `8d802078…aa5eb` |
| `pond-lilypads` | Bernard Fidel, CC BY 2.0 | 14,000 | 14 h 52 min | 6 days | `f92c917a…90711` |
| `garden-blossom` | Michal Osmenda, CC BY 2.0 | 12,000 | 14 h 6 min | 6 days | `a656d016…730c8` |
| `garden-allee` | Michal Osmenda, CC BY 2.0 | 9,600 | 12 h 11 min | 5 days | `ec85d612…02a71` |
| `garden-house` | Jean-Pierre Dalbéra, CC BY 2.0 | 13,200 | 19 h 12 min | 7 days | `62c9eb66…c05eb` |

The full hashes are listed under "Replay them" below. The photographs and their full credits are in
[`phase0/photos/ATTRIBUTION.md`](../../phase0/photos/ATTRIBUTION.md). The paintings are derived works
of those photographs and carry the same credit. Time at the easel is simulated time at Phase 0's
pace (about three seconds a stroke, plus mixing), painted in sittings of up to 150 minutes across
days, as he worked a motif across sessions.

## Where they come from

Painted by engine revision 1 (commit `7655234`) with `scripts/engine/paint-photo.ts`, seeded by the
photograph's id, and judged in blind-test round 2 (commit `782032e`), which passed Phase 0's gate.

| Painting | Image in round 2 | "Reads as Impressionist" | Picked as computer-made |
|---|---|---|---|
| `garden-house` | 05 | 3 of 3 judges | 3 of 3 |
| `pond-lilypads` | 11 | 3 of 3 | 3 of 3 |
| `pond-willow-reflection` | 12 | 3 of 3 | 2 of 3 |
| `garden-allee` | 14 | 3 of 3 | 2 of 3 |
| `pond-willows` | 15 | 2 of 3 | 3 of 3 |
| `garden-blossom` | 17 | 2 of 3 | 3 of 3 |

The gate asked whether they read as Impressionist paintings, and they did (16 of 18 votes, against
15 of 18 for the museum paintings and 2 of 18 for the oil-paint filter). It did not ask whether they
pass as human-made, and they don't: two of the three judges picked out every computer-made image in
the forced choice. The pre-registration, every judge's answers and both rounds' reports are in
[`docs/blind-test/`](../blind-test/).

## Replay them

The engine at `HEAD` still replays every log here bit for bit (checked on 5 December 2026), so the
current code reproduces each painting exactly, with zero tolerance:

```sh
npx tsx scripts/engine/timelapse.ts docs/phase-0/logs/pond-lilypads.lhsl.gz /tmp/pond-lilypads.mp4
# prints {"lastFrameIsPainting": true, ...} and exits 1 if the last frame differs from the render
```

SHA-256 of each painting's exact full-size render (the RGBA bytes `renderLog` returns):

```
c3cb9aa09c6481791084fc1754ff4899d204445535539764074f59d1156e8f52  pond-willow-reflection
8d802078f07e61410d1d388c54cc0fa4980984b100f98f9a4a7a2cb6c23aa5eb  pond-willows
f92c917acded0460008e774137d8d1dab1898eb50a25327b895798d502790711  pond-lilypads
a656d0162d3bd18af1521b20abf56fd23c45114f36aa872136e23fae9e2730c8  garden-blossom
ec85d61202974deafde9224b13b431b650b8fe58d23f4d96ae0cb3e112f02a71  garden-allee
62c9eb66c2a881784c51c0d0daef53ce6d0a6bc08fefc2154df23ef1098c05eb  garden-house
```
