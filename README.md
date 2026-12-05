# Lilyhour

An AI painter, inspired by Claude Monet, who lives on his own in a small simulated Giverny, on the
real clock and the real weather, and paints what he sees, stroke by stroke, in simulated oil paint.

**Lilyhour is an AI simulation inspired by Claude Monet. Nothing in it is a work by Claude Monet,
lost or otherwise.** The site says so on every page, on each painting's page, in each painting's
share text and in its og:image alt text.

- **The site:** https://lilyhour.vercel.app
- **Is he running?** https://lilyhour.vercel.app/health, and the same record as JSON at
  https://lilyhour.vercel.app/api/health
- **Built from** Brandon's PRD, "Monet, Autonomous". The PRD itself is not in this repository.

This README is the record of what was built and why. Every decision the PRD left open is answered
here, with its reason.

## What it is

He lives on his own. He decides when to paint and what, and he paints from what he sees in his
world, never from a text prompt. Nobody schedules his paintings or picks his subjects. Visitors can
watch and read, and nothing they do reaches him.

It is not:

- a prompt-to-Monet image generator;
- a game, or anything a visitor can steer;
- a historically exact reconstruction;
- a copy of any Monet painting.

## Status

| | |
|---|---|
| **Phase 0:** the painting engine's proof | Done. It passed its gate, a pre-registered blind test, in the second round. See [The blind test](#the-blind-test). |
| **Phase 1:** one painter in his garden | Live since Saturday 5 December 2026, 07:12 Giverny time (06:12 UTC). Before that came a 21-day rehearsal over Giverny's recorded weather, labelled as rehearsal wherever it shows. |
| **Phase 1's gate:** 14 days running with no human fix, cost per day under budget | To be checked from outside, with [the health check](#checking-the-phase-1-gate). The no-fix count last restarted at 10:32 Giverny time on 5 December, when the world first ticked on its current code, so the earliest the gate can pass is 10:32 on Saturday 19 December 2026. |

### Checking the Phase 1 gate

The health page reads the world's own record of its ticks. Nothing on it is secret, and reading it
never steps the world or calls a model.

```sh
curl -s https://lilyhour.vercel.app/api/health | jq '{ok, lastTick: .lastTick.at, today, noFix, cost, week, days}'
```

| Field | What it holds |
|---|---|
| `ok` | He is running on his own: the world is no more than 20 minutes past its next step, and fewer than three ticks in a row have failed. |
| `lastTick` | When the last tick finished, whether it was clean, its steps, which mind ran and where the weather came from. |
| `today` | Since midnight in Giverny: ticks, calls turned away by the lock (`busy`), errors, steps, AI Credits against the daily cap, and CPU seconds. |
| `noFix` | Whole days since the latest of three things: going live, the world's code changing, or a recorded human intervention. `reason` says which, and `since` says when. |
| `lastIntervention` | The latest recorded human intervention, and what it was. |
| `cost` | AI Credits today and over 30 days, hosting in dollars (0, on free plans), and CPU seconds over 30 days. |
| `week` | The last seven days, or since he went live if that's later: canvases begun, finished, given up and destroyed, and the number of days he painted. |
| `days` | Cost per sim-day: ticks, errors, credits and CPU seconds for each of the last seven days. |
| `code` | The world-code hash deployed, the one the world last ticked on, and whether his identity core is unchanged. |
| `cron` | The scheduler's last run and its status. |

"The world's code" is everything that decides how he lives: the engine, the world, his minds, the
tick and its route, and the database migrations. `scripts/gen-code-hash.mjs` hashes it on every
build, and the tick records the hash it runs on. When that hash changes, a person has changed how he
lives, so the count starts again. Changes to the site alone (pages, the health check, the player)
don't restart it. Every restart so far is listed under [Interventions](#interventions).

## Scope

The PRD's roadmap says each phase starts only after the gate before it passes. This build is Phase 0
and Phase 1, in that order. The engine came first because everything depends on it: if his canvases
looked like a filter, an autonomous life wouldn't save the project.

**Phase 0, the painting engine's proof.** A stroke engine, a canvas simulation and pigment mixing,
tried on fixed photographs of a pond and a garden, with no agent yet. Its output is six test
paintings and their timelapses ([`docs/phase-0`](docs/phase-0/README.md)), plus the blind test that
gated Phase 1 ([`docs/blind-test`](docs/blind-test)).

**Phase 1, the MVP.** One painter, in the house and the water garden, on Giverny's real clock and
weather, painting through the engine. He has memory, a daily plan, a nightly reflection, needs and
moods. The archive shows every painting with its day and its timelapse.

Two small additions keep Phase 1 truthful:

- **A one-line "now" status** at the top of the archive. It gives Giverny's time and weather, where
  he is and what he's doing. It comes from the PRD's Live view and shows that he's alive. The rest
  of the Live view is Phase 2.
- **A fixed seasonal look for the water garden, by date,** so December looks like December. See
  [The world](#the-world). A garden that grows and dies on its own is Phase 2.

**Not built, on purpose.** Each of these belongs to a later phase or is one of the PRD's non-goals,
and building any of them would be a bug.

- **Phase 2:**
  - villagers, or any other people;
  - the flower garden (the Clos Normand), the village lane and the riverbank as places;
  - plants growing and dying as a simulation;
  - the Live view: watching him move about, and the canvas filling stroke by stroke as he paints;
  - the studio journal feed;
  - shareable clips.
- **Phase 3:**
  - letters from viewers;
  - daily posts, a newsletter or RSS;
  - monthly periods;
  - editions;
  - other painters.
- **Non-goals:**
  - a prompt-to-Monet generator;
  - a game, or anything a visitor can steer;
  - a historically exact reconstruction;
  - copying specific Monet paintings.

## Decisions

### The PRD's open questions

**Which year is the world set in, and does it move forward with real time?** 1903, and yes.

- His date is ours with the year shifted: 2026 is 1903, and 2027 will be 1904. 1903 and 2026 share
  a calendar (both begin on a Thursday, and neither is a leap year), so this year his weekdays are
  1903's own. In later years the real calendar wins, because the weather is real and its dates must
  be too.
- Why 1903:
  - The water garden is made. He dug the lily pond in 1893 and enlarged it in 1901; the footbridge
    and the wisteria trellis are there.
  - He has just begun a new series of the pond, and he is finishing his views of London in the
    studio. A painter mid-series is the PRD's own premise.
  - He is 62 and still sees well. The cataracts of his last years are a decade away, so eye strain
    is a need that rest restores, not a disability.
  - His household is whole and documented: Alice, his son Michel, the gardeners. See
    [SOURCES.md](SOURCES.md).
- Why it moves with real time: the world runs on the real clock, so a year a year is the only
  rate that keeps his seasons on ours. His biography stops at 1903. From then on his life is his
  own, and real history after 1903 is not imposed on him.

**Real-time clock only, or a faster clock with a "today in Giverny" replay?** Real time only.

- The product is the real hour and the real weather. A faster clock would put his sky out of step
  with Giverny's.
- A "today in Giverny" replay belongs to the Live view, which is Phase 2.
- What costs money and CPU scales with sim time, so a faster clock would multiply the bill.
- The local runner (`scripts/sim/run.ts`) runs a sim clock on this Mac only, for testing, and refuses
  any database that isn't local. Production never runs one. The 21 days of rehearsal before launch
  ran on that clock, and the site labels every one of them as rehearsal, never as days he lived
  live.

**Letters at launch or later?** Later. The roadmap puts them in Phase 3. At launch nothing a visitor
does reaches him, and the site has no input of any kind. With nobody to talk to, his `talk` verb is
unused in Phase 1 (see [His mind](#his-mind)).

**Final name?** Lilyhour.

- It names his main subject, the lily pond, at the real hour. That is the PRD's own point about
  fit: Monet painted the same motifs again and again under changing light, and this world runs on
  the real clock and the real weather.
- It keeps "Monet" and "Giverny" out of the brand. The PRD's risk table says both could raise
  trademark or brand questions.
- Rejected:
  - Still Painting: Stillwet is an existing art project in which AI models paint in a simulated
    oil-paint studio. It's the same niche, and the names are too close.
  - Hourlight: a planner brand (hourlightgoods.com). It would also have been Brandon's fourth
    "light" name, after Sandlight, Same Light and Lightpetal.
  - pleinair and nympheas: both already taken on vercel.app.
- A known clash outside the category: Lily Hour is a virtual wedding-planning service
  (lilyhour.com). It's a different field.
- The GitHub name and lilyhour.vercel.app were free on 4 December 2026, and lilyhour.vercel.app was
  still unclaimed when the Vercel project was created. It is the production address.

**Monthly budget ceiling?** This is **Brandon's decision**. The proposal: $0 for infrastructure,
plus at most 620 AI Credits ($6.20) a month.

- **Infrastructure:** $0. It runs on Vercel Hobby and Supabase's free plan, designed to stay inside
  both with margin. See [Limits](#limits).
- **AI:** $0 for now, because production runs the simple mind, which calls no model. Once the
  Copilot mind is switched on:
  - The daily cap of 20 credits (`LILYHOUR_DAILY_CREDITS`) bounds a month at 20 × 31 = 620 credits,
    or $6.20, at $0.01 a credit.
  - The expected spend is 8 to 15 credits a sim-day, or about $2.50 to $4.65 a month. A grey
    December day on the Copilot mind cost 8.4 credits.
- The gate's "cost per day under budget" is then simple to check: `today.credits` stays at or under
  the cap every day, and `cost.hostingUsd` stays 0.
- Changing the ceiling means changing one environment variable.

**His documented palette, working habits and household?** All three were checked against primary
sources before the identity core was written. Every line of the core cites its source in
[SOURCES.md](SOURCES.md). In short:

- **Palette:** his own list, in a letter to Georges Durand-Ruel of June 1905: lead white, cadmium
  yellow, vermilion, deep madder, cobalt blue and *vert émeraude* (viridian, in French trade usage).
  His colour merchant's account and the National Gallery's analysis of his late canvases add
  French ultramarine and cobalt violet. There's no black in any of them. His palette in this world
  is those eight pigments.
- **Working habits:**
  - he paints outdoors, in front of the motif;
  - he works several canvases of one motif, changing canvas as the light changes, and comes back
    to each when its light returns;
  - he is slow, and never satisfied;
  - he scrapes down, abandons and destroys work;
  - he dates a canvas only when he judges it finished.
- **Household:**
  - Alice runs the house;
  - his son Michel lives at home;
  - gardeners keep the pond, one from a boat each morning;
  - the first meal is at half past six, lunch at half past eleven precisely, so that the afternoon
    light isn't lost;
  - he goes to bed early, to be up at dawn.

**Merge with askClaude, or keep two projects?** Keep two.

- Brandon's askClaude build is Monsieur Claude (monsieurclaude.vercel.app). It paints on request.
  The PRD names a prompt-to-Monet generator as Lilyhour's non-goal, and contrasts the two products
  in those terms.
- Their costs work differently. In Monsieur Claude a visitor's request does the work. In Lilyhour
  visitors trigger nothing, and only the world's tick runs anything.
- One backend would tie Lilyhour's 14-day gate to another product's deploys. Under the no-fix rule,
  every deploy that touches the shared world code would restart the count.
- What could be shared later is the painting engine and its pigment data, as a package rather than a
  merged backend. Lilyhour's engine began as Monsieur Claude's painter, and its Kubelka–Munk mixing
  could go back the other way.

### Where the PRD's rules collide

Where two of the PRD's rules couldn't both hold, the code follows the reading that serves the
product, and a comment at that spot says why.

1. **Places.** The PRD's table of MVP places lists five places, but the roadmap's Phase 1 has only
   the house and the water garden. The roadmap wins: it is the scope, and it puts the flower
   garden, the village lane and the riverbank in Phase 2 (`lib/world/garden.ts`).
2. **A daily cost cap that "slows the clock".** The world runs on the real clock, and slowing his
   time would put his sky out of step with Giverny's, which is the product. So the cap never touches
   his time. It slows the tick rate and hands moves to the simple mind instead (`lib/mind/index.ts`):
   - past 70% of the cap, routine moves go to the simple mind;
   - past the cap, every move goes to the simple mind, and the gap between ticks doubles, to a
     floor of two minutes;
   - he is never stopped, and a test proves it ("the daily credit cap slows his ticks and never
     stops him").

### Other decisions

| Decision | Why |
|---|---|
| **Stack:** Next.js 16 (app router), TypeScript, postgres.js, shadcn/ui on Base UI, Tailwind 4 | The build skill's default. No ORM at this size. |
| **Two minds:** the simple mind in production, and a Copilot mind behind a flag | Production needs a credential only Brandon can make. Meanwhile the simple mind runs the whole loop with no model. See [The Copilot mind](#the-copilot-mind). |
| **Memory relevance:** Postgres full-text search | It costs nothing, puts no model in the tick, and is the cheapest option on CPU. Supabase's gte-small only runs in Edge Functions, which would add a network hop to every retrieval. A local embedding model in the tick would spend the Hobby plan's CPU on every memory. His memories are short, plain sentences, which keyword ranking handles well. |
| **Images and stroke logs:** stored as `bytea` in Postgres, not Supabase Storage | It's one credential and no service-role key. A finished painting is about 360 kB, so the database holds years of them (see [Limits](#limits)). |
| **The view renderer:** a ray caster on the CPU | The PRD suggests headless three.js, but Vercel functions have no WebGL. |
| **Weather:** Open-Meteo, cached by the hour, with a seasonal model as fallback | Open-Meteo is the PRD's source. Its free API is for non-commercial use, and its data needs CC BY 4.0 credit, which is on the site. |
| **Signature:** he dates a finished canvas with the world's year, "1903", in brushstrokes, and never writes a name | It keeps "Claude Monet" off every image. Dating a canvas when he judged it finished was his habit. He may also leave a canvas undated. |
| **Destroyed canvases:** kept as a record only, with no image | Destroying a canvas means it's gone. The record and his memory of doing it remain. |
| **Abandoned canvases:** shown as they are, and labelled | Giving up is part of the story, and the PRD wants it visible. |
| **The rehearsal:** 21 sim-days before launch, kept and labelled | The archive had paintings on day one, and the rehearsal tested every path. It is never presented as days he lived live. |
| **Production deploys:** only by `git push` | What runs is always a commit. |

## The painting engine

`lib/engine`. This is where the effort went. The engine began as the procedural oil painter in
Brandon's Monsieur Claude ([CREDITS.md](CREDITS.md#code-adapted)), and was rebuilt to paint from
observation, with physical pigment mixing and a replayable stroke log.

**The tools,** as the PRD's table lists them:

| Tool | In the engine |
|---|---|
| Easel and canvas | An easel position and view direction for each motif. The canvas is 1024 × 768, on a lead-white ground warmed by a trace of cadmium yellow and vermilion. |
| Palette | The eight pigments of his documented palette (see SOURCES.md), mixed by Kubelka–Munk. |
| Brushes | Flat, filbert and round in a few sizes, each with its own stroke shape, bristle marks and paint load that runs out along the stroke. |
| Palette knife | Scrapes paint off a passage, or lays it on thick. |
| Multiple canvases | He keeps several canvases of a motif, swaps them as the light changes, and comes back to one on another day. A painting carries on across ticks and days. |

**Mixing.** The mixing is my own Kubelka–Munk code, with Saunderson's surface correction, over ten
wavelength bands. The pigment constants are fitted from published measurements of oil paint-outs:
revigo-spectra (CC0) and Deborah's 2022 hyperspectral pigment library (CC BY 4.0). The fit is in
`scripts/km/fit_pigments.py`, the results in `docs/engine/pigments-fit.json`, and the data credits in
[CREDITS.md](CREDITS.md#pigment-data-and-colour-science). Mixbox is not used: its licence is CC BY-NC
4.0, and editions are a later option for this project.

**His manner.** The strokes move the canvas towards his view of the motif, within his manner:

- broken colour;
- short visible strokes;
- coloured shadows (violet and blue, never grey);
- no black: there's none on the palette.

His intent for each canvas sets the weights: looser or tighter, warmer or cooler, how broken, how
thick. The planner after Hertzmann (1998) lays in large strokes first, then smaller ones where the
canvas still differs from what he sees.

**The stroke log is the painting.** Every stroke is recorded in a compact binary log (format
version 2, `lib/engine/log.ts`): 23 bytes a stroke, about 21 once gzipped.

- **The replay tolerance is zero.** Replaying a log reproduces the stored image byte for byte,
  checked by SHA-256 of the RGBA pixels. The replay maths is deterministic (no `Math.exp` or
  `Math.sin` in its path), so a browser and a server render the same bytes.
- `tests/replay.test.ts` proves it on every test run, and `scripts/sim/verify-archive.ts` proves it
  for every painting in a database. A log made under another engine version is refused rather than
  misrendered.
- **The timelapse** on each painting's page replays the log in the visitor's browser with the same
  renderer, at half size. When it reaches the end it checks its own last frame against the
  half-size hash stored when he finished, and says whether they match.

**Painting fits in Vercel's limits.** Each tick paints a chunk of strokes for the sim-minutes that
have passed, on a half-size canvas replayed from the log so far. The full-size render is made only
when he finishes. A painting can go on for days, and does.

**Inputs.**

- **Phase 0** painted six fixed photographs of a pond and a garden, all CC BY 2.0 or 4.0 from
  Wikimedia Commons. Their credits are in
  [`phase0/photos/ATTRIBUTION.md`](phase0/photos/ATTRIBUTION.md). No NC or SA licence touches
  anything that ships.
- **Phase 1** paints only from the world's rendered views of his motifs. Before Phase 1 opened,
  Phase 0-style test paintings were made from renderer views (`scripts/world/paint-view.ts`) and
  checked until they held up as oil sketches rather than a filter over a render.
- No painting, his or anyone's, is ever fed into the engine as an input.

## The blind test

This is the PRD's blind "reads as Impressionist" check, the gate between Phase 0 and Phase 1. It is
all in [`docs/blind-test`](docs/blind-test).

- **Pre-registered.** [`PREREGISTRATION.md`](docs/blind-test/PREREGISTRATION.md) fixed the design,
  the questions and the pass threshold in commit `e3ee26e`, before any judge saw an image. Each
  round's answer-key hash was committed before that round was judged.
- **The set** has 18 images, shuffled, unlabelled and the same size:
  - six engine test paintings;
  - six CC0 Impressionist paintings from the Art Institute of Chicago and the Met (four Monets and
    two Sisleys);
  - six control images: OpenCV's oil-painting filter applied to the same photographs.
- **The judges:** three fresh subagents on three different models (claude-sonnet-5.5, gpt-6.2-sol
  and gemini-4-argon). Each saw only the images and the questions, and none had any history.
  - The first question, for each image: "Does this read as an Impressionist painting?", with one
    line on why.
  - The second: a forced choice of which images a computer made.
- **The thresholds:**
  - The round is valid if the museum paintings score at least 0.80 and beat the filter by at least
    0.30.
  - The engine passes if it scores at least 0.75 and beats the filter by at least 0.40.

| Round | Engine | Museum | Filter | Result |
|---|---|---|---|---|
| 1 (engine at `dd2e884`) | 0.67 (12/18) | 1.00 (18/18) | 0.00 (0/18) | Valid. **Failed:** the engine scored under 0.75. |
| 2 (engine revision 1, `7655234`) | **0.89** (16/18) | 0.83 (15/18) | 0.11 (2/18) | Valid. **Passed.** |

The gate passed after one engine revision, with two revisions to spare. Read the result for what
it is:

- The judges are language models, not people.
- Round 2 was valid by one answer: one more "no" to a museum painting would have made it invalid.
- Told that twelve of the eighteen images were made by a computer, two of the three judges picked
  exactly those twelve, in both rounds. Sonnet did it by pairing each engine painting with the
  filter image of the same photograph, which the design can't avoid. The gate asked whether the
  paintings read as Impressionist, not whether they pass for a person's.
- The third judge, gemini-4-argon, barely separated the groups in round 2: yes to 3 of 6 museum
  paintings and 2 of 6 filter images.

Every judge's exact answers are in each round's `answers/`, and each round has a `REPORT.md`. The
critique carried forward is in [Known issues](#known-issues). The protocol runs once more, on
paintings he made in Phase 1, with fresh judges; that round is reported in
`docs/blind-test/phase-1/`.

## The world

`lib/world`.

- **The clock** is Giverny's: Europe/Paris, real time, with only the year shifted.
- **The sun** stands where it really stands over Giverny (49.076° N, 1.534° E). Its position comes
  from NOAA's general solar position equations, after Spencer (1971).
- **The weather** is Giverny's real hourly weather from Open-Meteo:
  - cloud cover, rain, fog and visibility, wind and temperature;
  - cached in the database, and refreshed when the cache is over three hours old;
  - credited on the site (CC BY 4.0).
  - If Open-Meteo can't be reached, a seasonal model of Giverny's climate stands in. It is built
    from ten years (2014–2023) of ERA5 hourly records (`scripts/world/climate.py`), and the tick
    records which source it used.
- **The places** are the house with its studio, and the water garden with the lily pond and the
  Japanese footbridge. Each has a few spots to stand, and the water garden has his motifs, each
  with an easel position and a view.
- **The seasons** follow a fixed calendar, eased day by day (`lib/world/season.ts`; sources in
  SOURCES.md):
  - water lilies flower from late June into September;
  - wisteria flowers on the footbridge in May (thinly in 1903, because the trellis went up only
    in 1901);
  - irises flower by the water in May and June;
  - the willows leaf in early March, yellow in autumn, and are bare from late November.

**The view renderer** (`lib/world/render.ts`) renders his view from an easel position and direction,
at the current minute and weather. It renders at 160 × 120 for a glance, at 512 × 384 for the
painting's reference, and at 384 × 288 for an image the Copilot mind can see. It isn't photoreal,
but it carries the real light:

- the sun's angle and colour by the hour;
- overcast against sun;
- mist on the pond, and rain on the water;
- wind on the surface;
- reflections;
- the season.

While he paints, the reference is re-rendered every 30 sim-minutes, as the clouds move and the
sun shifts.

## His mind

`lib/mind` and `lib/sim/world.ts`. The loop is the one in Generative Agents (Park et al., 2023). It
runs each time something he is doing ends: a walk, a meal, a stretch at the easel.

1. **Perceive.** A text description of what's around him: the place, the hour, the light, the
   weather, his canvases, his needs as feelings, and the next bell. When he looks at something on
   purpose, the world renders a low-resolution view of it.
2. **Retrieve.** He pulls memories, scored on recency (0.995 per hour), importance (1 to 10) and
   relevance (Postgres full-text rank), each scaled to 0..1.
3. **Decide.** He chooses from a fixed set of verbs:
   - walk, look, sketch, paint, rest, eat, garden, write, destroy;
   - `write` means his journal;
   - `talk` exists but is never offered in Phase 1, because there is nobody to talk to and there are
     no letters.
4. **Act.** The world carries the action out and returns what happened.
5. **Remember.** The result becomes a memory with an importance score.

**The day.** He plans each morning when he wakes, and reflects each night when he goes to bed.
Reflections become beliefs, such as "the pond is better before nine in autumn". A belief has a
confidence that later days raise or retire, and beliefs shape later choices.

**Needs and mood.** He has six: energy, hunger, eye strain, frustration, satisfaction and
inspiration. They are numbers from 0 to 1 that the world updates as he acts, rests and eats, and his
mind is shown them as feelings ("tired", "hungry", "his eyes ache").

**Identity.** A fixed core he can't change (`lib/mind/identity.ts`):

- his biography up to 1903;
- his household;
- his temperament;
- his convictions about painting outdoors and painting light;
- his palette.

The core's hash is checked on every tick, and the health page reports it. A growing layer of
beliefs and habits lives in the database, and he can change that.

**Memory upkeep.** Each night, memories older than three days with importance under 4 are folded
into one summary per day. Summaries and important memories stay. The same night,
`lib/mind/journal-check.ts` checks his journal for drift into nonsense and flags it without
changing anything. It looks for:

- words a man in 1903 wouldn't write, such as "computer", "digital", "AI" or "simulation" (motor
  cars are allowed: he owned one from 1901);
- an entry that repeats one from the last seven days;
- gibberish;
- an entry under 20 or over 2,400 characters;
- more than 40 beliefs held at once;
- breaks with the core: black paint, painting from a photograph, or talk about who he is;
- any change to the core.

**Provenance.** Every plan, decision, painting intent, step-back judgement, reflection, belief and
journal entry records which mind made it: `simple`, `world`, or `copilot:<model>`. The site shows
it, and never presents the simple mind's words as a model's.

**Autonomy.** Nothing schedules his paintings or picks his subjects. The only scheduled things are
the world's own: the sun, the weather, and the household's meals. The hard limits are on the world
(which verbs and places exist), not on him. He may go days without painting, give a canvas up or
destroy one, and nothing forces any of it. So far, in the rehearsal and live, he has chosen
neither to give up a canvas nor to destroy one. Only a scripted test in a scratch database proves
those two verbs work.

### Step back

Every so often at the easel he steps back and compares the canvas with the scene. The simple mind
measures the difference as the mean OKLab distance between the canvas and the reference after a
blur (σ 3 px). It then decides, in this order:

1. **Stop for today** at the lunch bell, if the light no longer matches the canvas, if it rains or
   the light goes, if his energy is under 0.12, if his eye strain is over 0.85, or if he is very
   hungry.
2. **Finish,** once his plan for the canvas has run its course and the canvas is covered (over
   97%), if the distance is 0.032 or less. After four sittings, the midpoint of 0.032 and 0.045 is
   enough. He usually dates it, and sometimes doesn't.
3. **Give it up** (rarely): after five sittings with the distance still over 0.045 and his
   frustration over 0.55, he gives it up three times in five.
4. **Change approach or scrape a passage** when two step-backs in a row gain less than 0.001. Very
   rarely, when frustration is high and the canvas is bad, he gives it up instead.
5. **Stop** when the sitting reaches the minutes he intended.
6. Otherwise **go on.**

The thresholds were calibrated on rehearsal runs (`JUDGE` in `lib/mind/simple.ts`). Every draw is
seeded by the moment and the canvas, so a rerun of the same world makes the same choices.

### The Copilot mind

`lib/mind/copilot.ts`. It is built, tested and switched off.

- **What it is:** the same verbs, tools and storage, with Claude models deciding through Brandon's
  GitHub Copilot plan, using the official Copilot SDK (`@microsoft/copilot-sdk`).
  - The strong model (claude-sonnet-5.5) makes plans, painting intents, step-back judgements and
    reflections.
  - The routine model (claude-haiku-5.5) makes routine moves and the evening journal.
  - It is never called through paid API keys, BYOK, GitHub Models, Vercel AI Gateway, or direct
    calls to the Copilot API.
- **Why it's off:** a hosted app needs a token of its own. Brandon makes that token himself, and no
  existing token of his goes into production.
- **How it runs in production:** the SDK's runtime is 179 MB, too big to share the tick's function,
  so the tick posts each question to `/api/mind`, a separate function that takes the tick's secret
  as its bearer.
- **The prompt gate:** `scripts/mind/prompt-test.ts` was committed before any paid run, with its
  pass rule fixed in advance. It tests every call type on real perceptions.
  - Run 1 **failed**: the API rejected the schemas' numeric bounds.
  - Runs 2 and 3 **passed**: 0 hard failures each, with 1 and 2 soft ones (the limit is 20%).
  - The records are in [`docs/mind`](docs/mind).
- **One sim day on the Copilot mind:** 54 ticks, 0 errors, 8.438 credits
  ([`docs/mind/copilot-day.md`](docs/mind/copilot-day.md)).
- **Credits used** in all local testing: about 27 of the 100 allowed.
  - Gate run 1 cost 0.098, run 2 9.385, run 3 9.116, and the Copilot day 8.438.
- **Projected spend:** 8 to 15 credits a sim-day, capped at 20.

**The terms,** checked on 5 December 2026 (not legal advice; Brandon decides):

- The Copilot SDK's docs offer environment-token auth "For automation, CI/CD pipelines, and
  server-to-server scenarios", and list "Server-side applications with service accounts" among
  its uses. It takes a fine-grained personal access token "owned by your personal account (not an
  organization) with the Copilot Requests account permission". Classic tokens aren't supported.
- GitHub's Terms of Service, section J (AI features):
  - "GitHub does not claim ownership of your Input or Output."
  - "You are responsible for reviewing, testing, and validating any Output before use."
  - "You are responsible for your use of Output, including ensuring it complies with applicable
    law and does not infringe third-party rights."
  - Nothing in section J restricts scheduled use or publishing output.
- Section B.3: "a single login may not be shared by multiple people." Here only Brandon's own agent
  uses his token, and visitors never trigger a model call.
- Under section J.3, prompts and outputs may be used for training unless the account opts out in
  its settings. That's Brandon's setting to choose.
- The Acceptable Use Policies forbid "excessive automated bulk activity". Lilyhour makes a few
  dozen calls a day, all from the world's own tick, under a hard cap of 20 credits.

**To switch it on** (Brandon only):

1. Create a fine-grained personal access token on the personal account, with the account
   permission "Copilot Requests".
2. Run `vercel env add COPILOT_GITHUB_TOKEN production` and paste the token.
3. Run `vercel env add LILYHOUR_MIND production` and enter `copilot`.
4. Push any commit, for example `git commit --allow-empty -m "Switch on the Copilot mind" && git push`.

The env change counts as a fix: the deploy carries a new build but the same world code, so record
it in `interventions` if the gate is running.

## The tick

`lib/sim/tick.ts`, `app/api/tick/route.ts` and `supabase/migrations/20261205000100_cron.sql`.

- **The scheduler.** Supabase's pg_cron runs `lilyhour_private.maybe_tick()` every minute, inside
  the database. If the world's `next_tick_at` has come and no tick holds the world, it calls
  `/api/tick` through pg_net, with a 120-second timeout. The URL and the bearer secret live in
  Supabase Vault, and the cron job's SQL holds neither. Vercel is called only when a step is due.
- **The secret.** `/api/tick` answers 401 without the secret, and to a wrong or short one. The
  comparison takes constant time.
- **The lock.** A tick takes a 150-second lease on the world row, longer than the route's 120-second
  limit. An overlapping call finds it taken and leaves the world alone. Each step writes in one
  transaction that first checks the lease is still its own.
- **Catching up.** A tick runs steps from where the world stopped up to now, so missed ticks catch
  up. It starts new steps for 25 seconds at most (15 with the Copilot mind), and the next tick
  carries on.
- **Failing safe.** An error ends the tick and is recorded, and the next try comes five minutes
  later. The world is left exactly as the last good step wrote it. If the same step fails three
  ticks running, the world steps round it: a canvas that faulted is set aside, never given up on his
  behalf, and the tick says so.
- **The cadence** follows what he's doing:
  - asleep: hourly, with no model call;
  - at the easel: hourly, plus at the lunch bell and the end of the light, with the step-backs
    inside the hour at their own sim times;
  - anything else: when it ends.

  That comes to about 25 to 45 ticks a day.

## Limits

Both free plans' limits were checked in their docs on 5 December 2026.

**Vercel Hobby.** Brandon's Hobby projects share one team and its limits. Vercel's docs say that
"if you exceed your usage limits on the Hobby plan, you will have to wait until 30 days have passed
before you can use the feature again". For Lilyhour that would mean a month without ticks, and the
same for Brandon's other projects. So Lilyhour's share of Active CPU is set at half an hour a
month: the team had used 1.26 of its 4 hours by 4 December.

| Limit (Hobby, per month) | Lilyhour |
|---|---|
| Active CPU: 4 h, team-wide | 0.2 to 0.45 h expected in December (below), against a target of 0.5 h. |
| Function duration: 300 s max | The tick is capped at 120 s, and `/api/mind` at 60 s. |
| Function invocations: 1,000,000 | About 1,000 to 1,400 ticks. Pages are rebuilt on a timer, not per visit, so even if every page were visited constantly they'd add at most about 160,000, plus about 750 per painting. |
| Provisioned memory: 360 GB-h | About 2 to 5 GB-h: functions run with 2 GB, and ticks take about an hour of wall time a month. |
| CDN requests: 1,000,000 | **Visitors' requests count here, and this is the limit a successful launch could reach.** A first visit to the home page makes about 30 requests before any scrolling (the page, its scripts, fonts, thumbnails and link prefetches), so it allows roughly 30,000 first visits a month. Returning visits mostly hit the browser's cache. |
| Fast Origin Transfer: 10 GB; Fast Data Transfer: 100 GB | Images and logs are served with immutable caching, so each one leaves the origin about once per region. |

**Active CPU.** Ticks without painting cost 45 to 100 ms each in production. Painting ticks are what
count: each one replays the canvas's log so far and renders the reference view, and costs 5 to 11 s
in production, two to three times what it costs on this Mac.

- Before commit `3007576`, painting ticks ran every 15 to 30 minutes. The 21-day rehearsal averaged
  24 s of CPU a sim-day on this Mac, which comes to 50 to 70 s a day in production, or 0.4 to
  0.6 h a month in December.
- Commit `3007576` made two changes:
  - painting ticks became hourly, with the step-backs inside the hour still at their own sim times;
  - the reference is refreshed every 30 sim-minutes instead of 15.
- Over the same seven sim-days on this Mac, CPU fell from 108.6 s to 80.5 s (−26%), with the same
  hours at the easel (20.9 and 19.9) and the same 34 step-backs.
- Expected in production: 0.2 to 0.45 h a month in December. Summer days have about twice the
  light, so by June it could reach 0.4 to 0.9 h. The levers below come before then.
- The health check shows CPU seconds per day, so this is watched, not assumed. The next levers, in
  order:
  1. cache the renderer's scene geometry between renders;
  2. keep a canvas snapshot instead of replaying the log;
  3. refresh the reference every 60 minutes.

**Supabase free plan.**

| Limit | Lilyhour |
|---|---|
| Database: 500 MB | 18 MB on 5 December: 7 MB of his tables, and the rest Supabase's own. At the rehearsal's pace it grows about 135 MB a year (below), so it lasts about three and a half years. |
| Storage: 1 GB | Not used. It's the first lever on database size: finished paintings' images and logs can move there. |
| Egress: 5 GB a month, for the whole organization | About 50 to 150 MB a month. Each painting tick reads its canvas's strokes so far (up to about 500 kB), and the site's reads are cached at Vercel. |
| Projects pause after a week of inactivity | The tick reaches the database at least hourly. If the project were paused anyway, restoring it from the dashboard lets the world catch up. |
| Two active free projects per user | This is Brandon's second. |

Growth a year, measured on the rehearsal. In its 21 days he began 19 canvases and finished 7. The
light and the month name a series, so each month brings new canvases.

- canvases, about 115 MB:
  - a finished painting is about 360 kB: a 107 kB WebP, a 17 kB thumbnail and a 236 kB gzipped log;
  - an unfinished canvas is about 285 kB: its strokes so far and the plan it carries between days;
- memories, about 7 MB;
- weather, about 5 MB;
- tick records, about 4 MB;
- days, sittings, beliefs and journal checks, about 5 MB.

pg_cron's run history is trimmed to seven days by a nightly job. The tick records are kept for
good, and they're the evidence for the gate.

## The site

The archive is an almanac of his days, on a dusk-violet wall with one viridian accent. The design
and its reasons are in [DESIGN.md](DESIGN.md).

| Route | What it is |
|---|---|
| `/` | The now line, the latest painting off the easel, his last fourteen days, and the earlier paintings. |
| `/days` | Every day, newest first: the weather at dawn, what he meant to do, what he did, and what he wrote at night. |
| `/p/[id]` | One painting: the timelapse, then its date and weather, subject, time spent, sittings, the thought that led to it, and its place in its series ("Lilies, November broken cloud, 1 of 3"). Each has its own og:image. |
| `/about` | What this is and isn't. |
| `/health` | Is he running? The same record is at `/api/health`. |

- **The signature** is the timelapse. It replays the stroke log from bare canvas to the last stroke,
  can be scrubbed by sitting, and checks its own last frame against the stored painting.
- **Nothing a visitor does changes anything.** There's no login, no account and no input, and
  visitors never trigger a model call or a tick.
- **Empty states** cover a new archive before his first painting, and days when he doesn't paint.
- **Rehearsal days** are labelled on every page that shows them, including the share text and the
  og:image.
- **No analytics, and no cookies.**

## Success metrics

| The PRD's metric | Where it's recorded |
|---|---|
| Days running with no human fix | `/health`: `noFix`. |
| Share of paintings rated "reads as Impressionist" | The blind test: 0.89 for the engine in Phase 0's passing round. The Phase 1 re-run is in `docs/blind-test/phase-1/`. |
| Paintings and abandoned canvases per week | `/health`: `week` (begun, finished, given up, destroyed, and days painted). |
| Cost per sim-day | `/health`: `days` (credits and CPU seconds for each day). |
| Day-7 return rate | Not measured. See below. |
| Shares per painting | Not measured. See below. |

**Day-7 return rate without tracking.** A true return rate needs the same person recognised a week
apart, and that needs an identifier: a cookie, a fingerprint or an account. Each of those is the
tracking this site doesn't do. Without one, the honest measures are aggregate:

- **Direct visits per day.** Count requests with no referrer, server-side, as a bare number per day,
  storing nothing about the visitor. Most people who come back come direct.
- **An opt-in audience, once Phase 3 adds RSS or a newsletter.** People who subscribe are a
  returning audience you can count without following anyone, for example feed fetches per day.

Neither is built in Phase 1.

**Shares per painting.** When someone shares a painting's link, the platform's crawler fetches its
`/p/[id]/og.png`. A counter per painting, keeping no IP address and no user agent, would estimate
shares. It would undercount, because platforms cache previews and Vercel's CDN serves repeat
fetches, so the count would have to be taken before the cache. It isn't built: it would add a
database write per crawler fetch, and Phase 1 doesn't need it.

## Verification

**Tests:** `npm test` runs 16 tests against a real local Postgres:

- the replay is exact, and the browser path ends on the stored image;
- logs from another engine version are refused;
- a painting resumes across ticks;
- the Copilot mind's schemas are accepted by the API;
- `/api/tick` and `/api/mind` answer 401 without the secret;
- an overlapping tick leaves the world alone;
- missed ticks catch up;
- an Open-Meteo failure falls back to the seasonal model;
- the daily cap slows him and never stops him;
- a step that keeps failing is stepped round;
- giving up and destroying a canvas work, and the health check counts them.

**The rehearsal:** 21 sim-days, from 14 November to 5 December 2026, over Open-Meteo's record of
Giverny's real weather, on the simple mind.

- 917 ticks, 0 errors.
- 19 canvases begun, 7 finished and 12 still in progress. He gave none up and destroyed none, by his
  own choice.
- 9 beliefs formed (some later retired).
- 412 memories, 105 of them consolidated.
- 21 journal checks, all clean.
- He took days off from painting on 15, 22, 24 and 25 November and 1 December.
- His identity core was unchanged throughout.
- `verify-archive --full`: 7 of 7 paintings replay exactly.

It's live in the archive, labelled as rehearsal.

**The Copilot mind:** the prompt gate and one sim day, as above.

**Production:** the tick has run on its own since 06:12 UTC on 5 December. The evidence (pg_cron's
run history, the tick records, and the now line changing across a Giverny morning) is in the build
report.

**The site:**

- captures at 1440, 768 and 390 pixels;
- contrast measured on every page: the lowest pair is 5.51:1;
- keyboard order and focus checked;
- sloplint and the motion scan run;
- two fresh-eyes review rounds (the second asked for fixes, which went in at `193b7a9`).

The details are in DESIGN.md and the build report.

## Known issues

- **Two cosmetic quirks in his own text,** left alone on purpose. Fixing them would change the
  world's code and restart the no-fix count. They'll go with the next real change to the world.
  - A memory of a sitting reads "93 minutes at The east end, …", with a capital "The", because it
    quotes the canvas's title.
  - Temperatures below zero are written with a hyphen ("-2 degrees") rather than a minus sign.
- **The engine critique from the blind test is still open:**
  - stroke sizes are too even;
  - the same mark covers every kind of thing;
  - a few passages are muddy;
  - the canvas weave repeats evenly.
- **A guessed painting URL can be cached as a 404 for up to an hour.** If someone visits
  `/p/<id>` for a painting he hasn't made yet, that page may keep answering 404 for up to an hour
  after he makes it. The archive's own links aren't affected.
- **The fresh-eyes review's second round asked for fixes.** They are in `193b7a9` and verified by
  captures, but they weren't sent back for a third review: the build skill stops at two rounds.
- **Active CPU in summer.** Long June days could take him to 0.4 to 0.9 h of Active CPU a month,
  past his half-hour share of the team's 4 hours. Watch `days[].cpuSeconds` on the health check:
  above about 58 s a day, apply the first lever in [Limits](#limits) before the long days come.
- **The database fills in about three and a half years** at the rehearsal's pace. Moving finished
  paintings' images and logs to Supabase Storage (1 GB, unused) roughly doubles that. Do it when
  the database passes about 400 MB.

## Interventions

Every human change to how he lives after he went live. Each restarts the no-fix count, and each is
a row in the `interventions` table, shown on the health page.

| When (UTC, 5 Dec 2026) | What | Why |
|---|---|---|
| 08:17 | `2bc8d45`: the database handle stopped pipelining queries. | Supabase's transaction pooler never answers a pipelined query outside a transaction. The first site build hung on it, and his bedtime routine would have hung every night. Found before his first night live. |
| 08:56 | `bc0a2dd`: destroying a canvas drops it from the step's cache. | A later decision in the same step could see a destroyed canvas again. A scripted test found it before he had ever chosen to destroy anything, and no canvas was affected. |
| 09:16 | `3007576`: painting ticks hourly, and the reference refreshed every 30 minutes. | Not a fault. It keeps Active CPU inside the team's Hobby allowance (see [Limits](#limits)). |

The count runs from the first tick on the last change: 09:32 UTC (10:32 Giverny time) on 5 December
2026.

## Running it

Requires Node 22 and, for the world, Postgres 16.

```sh
npm install
npm run dev        # with no DATABASE_URL the site runs, says there is no world, and the tick refuses
npm test           # needs a local Postgres for the world tests; they're skipped without one

# a local world on a sim clock, over Giverny's recorded weather (resumable; local databases only)
npx tsx scripts/sim/run.ts --db lilyhour_sim --from 2026-11-28T05:00:00Z --until 2026-12-05T15:00:00Z --reset
DATABASE_URL=postgres://localhost:5432/lilyhour_sim npm run dev
npx tsx scripts/sim/verify-archive.ts --db lilyhour_sim     # every painting replays exactly

# the engine on its own
npx tsx scripts/engine/paint-photo.ts                        # Phase 0: paint the fixed photos
npx tsx scripts/world/render-views.ts                        # look at the renderer
npx tsx scripts/engine/timelapse.ts <log.lhsl.gz> <out.mp4>  # a timelapse MP4 (needs ffmpeg)
```

The environment variables are listed in [`.env.example`](.env.example). Production needs only
`DATABASE_URL` (Supabase's transaction pooler, port 6543) and `LILYHOUR_TICK_SECRET` (32 characters
or more, the same value as in Vault). `scripts/ops/set-tick-secrets.sh` puts the tick's URL and
secret into Vault, and `scripts/ops/seed-production.sh` copied the rehearsal into the empty
production database once, before launch.

## The repository

| Path | What's there |
|---|---|
| `app/`, `components/` | The site, its routes and its components (shadcn/ui on Base UI). |
| `lib/engine/` | The painting engine: pigments, Kubelka–Munk mixing, brushes, the planner, the stroke log, replay and the timelapse. |
| `lib/world/` | The clock, the sun, the weather, the seasons, the garden and the view renderer. |
| `lib/mind/` | The simple mind, the Copilot mind, the identity core and the journal checks. |
| `lib/sim/` | The tick, the world's steps, the database and the paint carried across ticks. |
| `lib/server/` | What the site reads: the archive, the home page and the health check. |
| `supabase/migrations/` | The schema (RLS on every table, no policies, no access for `anon`), and the cron job. |
| `scripts/` | The engine, pigment fit, world, sim, mind, blind-test, design and ops scripts. |
| `tests/` | `npm test`. |
| `docs/` | The Phase 0 proof, the blind test, and the Copilot mind's records. |
| `phase0/photos/` | Phase 0's input photographs and their attribution. |

## Credits, sources and names

- [CREDITS.md](CREDITS.md): every outside source, dataset, method, paper, photograph, museum image,
  font and piece of code used.
- [SOURCES.md](SOURCES.md): the sources behind his identity core, line by line.
- [REAL_NAMES.md](REAL_NAMES.md): every real person, place and institution named, for review.
- [DESIGN.md](DESIGN.md): the design direction, its tokens and its checks.

Weather data by [Open-Meteo.com](https://open-meteo.com/), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Lilyhour is an AI simulation inspired by Claude Monet. It is not affiliated with the Fondation
Claude Monet or the Musée Claude Monet at Giverny.
