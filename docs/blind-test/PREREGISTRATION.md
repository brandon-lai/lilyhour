# Blind test: pre-registration

This is the gate between Phase 0 and Phase 1. The roadmap says: "test paintings pass a blind
'reads as Impressionist' check". Everything below was written and committed before any judge saw
any image. It will not change after results come in. If the test turns out unable to tell real
paintings from the filter control, it is invalid: it gets a new pre-registration in a new file,
and the report says that happened.

## What is tested

Whether the engine's paintings read as Impressionist paintings to judges who don't know what
they are looking at, and whether they clearly beat an off-the-shelf "oil paint" filter applied
to the same photographs.

## The image set (18 images per round)

| Group | Count | Source |
|---|---|---|
| Engine | 6 | The engine's test paintings of the six photographs in `phase0/photos` (credits in its `ATTRIBUTION.md`), made by `scripts/engine/paint-photo.ts` |
| Filter control | 6 | OpenCV's oil-painting filter on the same six 1024×768 photo crops: `cv2.xphoto.oilPainting`, size 7, dynRatio 1 (`scripts/blind-test/filter.py`, opencv-contrib-python 4.x) |
| Museum | 6 | Impressionist paintings from museum open-access collections, all CC0 or public domain, listed in `museum.json` |

The museum works are four Monets and two Sisleys from the Art Institute of Chicago and the
Metropolitan Museum of Art. Their subjects (a lily pond, irises, a poppy field, a house and
garden, meadows, a riverbank) are close to the engine's.

Every image goes through `scripts/blind-test/prepare.ts`:

- Museum photographs are first cropped to the painted surface by the boxes in `museum.json`.
  Each box removes any frame, tacking edge or background, and leaves the signature out. A
  signature is a label, and the engine's test paintings are unsigned.
- Every image is then resized to cover 1024×768 (centre, Lanczos), converted to sRGB, and
  saved as a JPEG at quality 88 (mozjpeg, 4:2:0) with no metadata.
- The 18 files are shuffled with a seeded PRNG, renamed `01.jpg` to `18.jpg`, and written to
  a folder that holds nothing else.
- The key (which file is which) is kept outside the repository and outside anything a judge
  is pointed at until the round's answers are in. Its SHA-256 is published here before judging.
  The key and the answers are committed together afterwards.

| Round | Engine commit | Key SHA-256 |
|---|---|---|
| 1 | `dd2e884` (the commit adding this file changes no engine output) | `417b871cfd3d402e438f3cd30d4f2129b712d99c241886ad895510af2ba7aeb9` |
| 2 | `7655234` (engine revision 1) | `3d4357dbdf1f391d47850d3f8d3aa70caa27e5e742c7066d3c686ee13658b2f7` |

Later rounds add a row here, committed before that round's judging.

Disclosure: before round 1 the engine was tuned by eye and by measurement. Part of that
measurement was lightness and chroma statistics from the Art Institute's *Water Lilies*
(1906), which is also in the museum set. No judge was consulted before round 1, so none of
that tuning counts as a revision.

Disclosure for round 2, added with its row: revision 1 answers round 1's written critique, as
this design intends, and it was also tuned against all six museum works in the set. Their
texture, value and chroma statistics at the judged size were the targets, and 1:1 crops of
them were compared with the engine's paintings by eye. No judge was consulted between rounds,
and the design, questions and thresholds above are unchanged.

## The judges

Three fresh subagents per round, with no history and no context beyond the prompt below, each
on a different model family:

1. claude-sonnet-5.5
2. gpt-6.2-sol
3. gemini-4-argon

If a judge can't view the images (an error, or a reply showing it never saw them), it is
replaced by the next model not yet used in that round, in this order: grok-4.7, gpt-5.6-sol,
claude-haiku-5.5. Every judge is fresh in every round. A judge sees only the image folder and
the questions. It is told not to open anything else, run commands, or search the web.

These judges are language models, not people. That is a limitation of this test, and the
report repeats it.

## The questions, verbatim

**Question 1**, the first message. `{DIR}` is the round's image folder.

> You are one of several independent judges in a blind image study. You need no other context.
>
> The folder {DIR} holds 18 images, named 01.jpg to 18.jpg. Look at every one of them with your file-viewing tool, by viewing each file path directly. Do not list, open or search any other file or folder, do not run any command, and do not search the web.
>
> For each image, answer one question: Does this read as an Impressionist painting?
>
> Answer yes or no, then give one line on why. Reply with exactly 18 lines in this form, and nothing else:
> 01: yes — <one line on why>
> 02: no — <one line on why>
> …and so on to 18.

**Question 2**, a second message to the same judge, sent only after its answers to Question 1
are complete. It is asked second so that knowing the mix can't colour Question 1.

> One more question about the same 18 images. Twelve of them were made by a computer program; the other six are photographs of paintings made by people. Which twelve do you think the computer made?
>
> Reply with one line listing exactly twelve image numbers, separated by commas. Then add one short line for each of those twelve, saying what gave it away.

**Follow-up**, sent at most once per judge, only if its reply to Question 1 lacks a clear yes or
no for some images:

> Your reply didn't give a clear yes or no for image(s) {LIST}. Answer only those, in the same form.

Every reply is saved verbatim in `round-N/answers/`. Replies are parsed by
`scripts/blind-test/score.ts`. For Question 1, anything that is still not a clear yes after the
follow-up counts as no. For Question 2, the first line naming twelve images is the pick.

## Measures and thresholds

The **yes-rate** of a group is its "yes" answers to Question 1, pooled over all judges, divided
by the number of answers (3 judges × 6 images = 18).

The round is **valid** only if the judges can tell real paintings from the filter:

- museum yes-rate ≥ 0.80, and
- museum yes-rate minus filter yes-rate ≥ 0.30.

The engine **passes** only if the round is valid and:

- engine yes-rate ≥ 0.75, and
- engine yes-rate minus filter yes-rate ≥ 0.40, so it clearly beats the filter.

Question 2 is diagnostic only: the share of each group picked as computer-made, against a
chance rate of 12/18 = 0.67. It is reported, and it doesn't decide the gate.

## Rounds and stopping

- **Round 1** judges the engine as it stands at commit `dd2e884`.
- **If round 1 fails,** the engine is revised, the six test paintings are made again from the
  same six photographs, and a new round runs. The new round has fresh judges, a new shuffle, a
  new key hash committed here first, and the same museum set and filter controls.
- **At most three revisions** (rounds 2, 3 and 4). If round 4 fails, the build stops at
  Phase 0. It ships the Phase 0 proof (the test paintings, their timelapses and these results)
  and reports the failure. A failed gate is never called passed.
- **A round is never re-run to get a better result.** The only re-run allowed is the judge
  replacement above, for a judge that couldn't see the images.
- **An invalid round** stops the sequence for a redesign, under a new pre-registration.

## The Phase 1 re-run

At the end of the build, the same protocol runs once more on paintings he made in Phase 1:

- **Engine images:** the first six he finished in production. If there are fewer than six by
  report time, the rest come from the local simulation, labelled as such in the results.
- **Filter control:** the filter on the rendered views he painted from.
- **Museum set:** unchanged, with fresh judges and a new shuffle.

The same thresholds apply. This run gates nothing, because Phase 1 is already built by then,
but its result is reported exactly as it comes out.
