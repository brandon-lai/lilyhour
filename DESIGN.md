---
name: Lilyhour
description: The archive of an AI painter, inspired by Claude Monet, who lives on his own in a simulated Giverny on the real clock and the real weather, with every painting replayable stroke by stroke.
colors:
  primary: "#76c59c"
  primary-hover: "#94d5b2"
  on-primary: "#1e1d23"
  background: "#27262f"
  surface-raised: "#31303a"
  surface-hover: "#3b3a46"
  text: "#e6e5f0"
  text-secondary: "#bdbbcc"
  text-muted: "#a8a7ba"
  hairline: "#4d4b5a"
  slider-track: "#7f7e91"
  link: "#94d5b2"
  focus: "#94d5b2"
  error: "#fa8371"
typography:
  body:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
  now-line:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.5
  his-words:
    fontFamily: Spectral
    fontSize: 19px
    fontWeight: 400
    lineHeight: 1.55
  title:
    fontFamily: Spectral
    fontSize: 24px
    fontWeight: 400
    lineHeight: 1.25
  heading:
    fontFamily: Spectral
    fontSize: 30px
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: -0.01em
  display:
    fontFamily: Spectral
    fontSize: 48px
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: -0.015em
rounded:
  canvas: 0px
  control: 10px
  panel: 14px
  pill: 999px
spacing:
  unit: 4px
  gutter: 24px
  gutter-phone: 16px
  section: 72px
  section-phone: 48px
  measure: 66ch
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    height: 44px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
  button-quiet:
    backgroundColor: "{colors.background}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: 44px
  button-quiet-hover:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.text}"
  now-line:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
  painting:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.canvas}"
  link:
    textColor: "{colors.link}"
  error-text:
    textColor: "{colors.error}"
  caption:
    textColor: "{colors.text-muted}"
  record-value:
    textColor: "{colors.text-secondary}"
  divider:
    backgroundColor: "{colors.hairline}"
  slider-track:
    backgroundColor: "{colors.slider-track}"
    rounded: "{rounded.pill}"
  slider-range:
    backgroundColor: "{colors.primary}"
    rounded: "{rounded.pill}"
  focus-ring:
    backgroundColor: "{colors.focus}"
---

# Lilyhour design

## Direction

**What it is.** A painter lives on his own in a simulated Giverny, on the real clock and the real weather, and paints what he sees in simulated oil paint, one stroke at a time. The site is his archive: every painting, the day it came from, why he painted it, and a replay of it being painted. Visitors watch; nothing they do changes anything.

**Modes, per route.**

| Route | Mode | Why |
| --- | --- | --- |
| `/` (archive) | Experience | The paintings lead; the interface is labels and a list of days. In order: the now line, the latest painting off the easel, his last five days, then the earlier paintings. |
| `/p/[id]` (a painting) | Experience, then Read | The timelapse first, then the record and the reasons, which are read. |
| `/about` | Read | What this is and is not, at a readable measure. |
| `/health` | Operate | Plain facts for whoever checks that he is still running. |
| 404 | Experience | It stays inside his world. |

**Scene.** Someone on a phone in the evening, after his day at Giverny has ended, checking what he did today: whether he painted, what the weather was, what he wrote. Second: someone at a laptop going back through the archive and scrubbing a timelapse. Evening use and paintings that need a calm surround decide a single dark scheme with `color-scheme: dark` and no toggle. It is a dusk, not a night: the wall is a mid-dark violet (OKLCH L 0.275), not black, so the paintings' own darks still read against it.

**The world.** The mechanism in one sentence: *he lives on the real hour and the real weather, and every painting carries the day it came from and the strokes that made it.* The category's rut is a museum website (a white wall, small-caps wall labels, a grid of works) or an AI-art feed (a black page and glowing type). From the audience's world, people who love Impressionism, gardens and painting:

1. the painter's day-book and the gardener's almanac: dated entries, weather, what was done (paper and ink);
2. the studio wall at dusk with canvases leaning against it (paint, wood, linen);
3. the pond at the blue hour, when the violet of the shadows takes over (water and light);
4. the wall label in a museum (card and print; the rut, refused);
5. a weather diary kept by a window (paper, pencil);
6. the Japanese footbridge, painted green (wood and paint).

The almanac carries the mechanism best, because "real clock and real weather" is what an almanac records, so the archive is organised as his days, each with its date in 2026 and in his 1903, its weather and his words. The wall is the dusk violet of his coloured shadows ("the violet in the shadows under the bridge" is the PRD's own example of an intent), and the one accent is the viridian of the footbridge, which is also a pigment on his palette. Both anchors were sampled from his finished canvases with k-means (`scripts/design/palette.mjs`).

**Mirror test.** A neighbouring "AI artist with its own life" PRD would land on the black gallery wall with white serif titles and a gold accent, and Brandon's recent builds lean near-black with a warm accent too. My first instinct here was the other rut: a light museum wall with small-caps labels under each painting. Changed decision: a mid-dark violet wall instead of either white or black, the archive built as an almanac of days instead of a grid of wall labels, and a cool green accent instead of a warm one.

**Signature.** The timelapse. On each painting's page the canvas replays from bare linen to the last stroke, from the stroke log, in the visitor's browser, with the same renderer that painted it. The slider is marked with his sittings, so scrubbing walks through the days (the caption reads "Sitting 2 of 4: 16 November 1903 from 08:49, 10°C, overcast, a light breeze"), and when the replay reaches the end it checks itself: "The last frame matches the half-size render stored when he finished, pixel for pixel (SHA-256)." That is the PRD's own claim made visible: the stroke log "proves that each one was painted, not prompted".

## Colour

Restrained posture: one tinted neutral ramp (dusk, hue 290) and one accent ramp (viridian, hue 160), with a vermilion status ramp that only `/health` renders, for errors. Generated with culori by `scripts/design/palette.mjs`; never hand-picked. Primitives are named by hue in `app/globals.css`; semantic tokens (shadcn's variables) are named by role.

| Role | Token | Step |
| --- | --- | --- |
| wall (page) | `--background` | dusk-900 `#27262f` |
| raised (now line, record) | `--card`, `--secondary` | dusk-850 `#31303a` |
| hover fill | `--muted` | dusk-800 `#3b3a46` |
| hairline (dividers) | `--border` | dusk-700 `#4d4b5a` |
| body text | `--foreground` | dusk-100 `#e6e5f0` |
| secondary text | `--text-secondary` | dusk-300 `#bdbbcc` |
| muted text | `--muted-foreground` | dusk-400 `#a8a7ba` |
| primary fill | `--primary` | viridian-400 `#76c59c` |
| text on primary | `--primary-foreground` | dusk-950 `#1e1d23` |
| links, focus ring | `--link`, `--ring` | viridian-300 `#94d5b2` |
| errors (`/health`) | `--destructive` | vermilion-400 `#fa8371` |

No pure black or white anywhere; the lightest text is dusk-50. Measured pairs (WCAG 2): body on wall 11.89, muted on wall 6.30, muted on raised 5.49, link on wall 8.81, primary-foreground on primary 8.11, error on wall 6.07, slider track on wall 3.74 (non-text, 3:1). Computed against the hover fill, muted text would be the lowest pair at 4.72, but no muted text sits on a hover fill in the build. **The lowest rendered pair is 5.51:1, muted `#a8a7ba` on raised `#31303a`** (the "As of the world's last step" line under the now line), measured by `scripts/contrast.mjs` on every page at 1440, 768 and 390 with zero failures. The full output is in the build report.

Image routes (`og:image`, the icons) cannot read CSS variables, so `lib/design.ts` mirrors the same steps as hex. Regenerate both from the script when the palette changes.

## Type

Two faces, both self-hosted under the SIL Open Font License (`app/fonts`):

- **Spectral** (400): his words, titles and headings. A screen serif with a book's colour, so his plan, journal and thoughts read as writing, not as interface. It has no arrows, so arrows are icons.
- **Atkinson Hyperlegible Next** (variable 200–800): every piece of interface, the now line, the record and `/health`. Built for legibility at small sizes, with tabular figures for times and counts.

Scale: display 48 px (painting titles on desktop; fluid down to 32 px on a phone with `clamp(2rem, 1.2rem + 3vw, 3rem)`), heading 30 px (fluid to 26), title 24, his words 19, now line 17, body 16, small 14, label 13. Line height falls as size rises. Prose holds a 66ch measure. No tracked-caps eyebrows; section names are Spectral headings in sentence case. Numbers that change (times, stroke counts) use `tabular-nums`.

## Space, surfaces and depth

- A 4 px unit. Gutters 24 px (16 on a phone); sections 72 px apart (48 on a phone).
- Paintings are square-cornered (`rounded.canvas` 0): they are canvases on a wall. Each sits on the wall with a 1 px light outline at 10 % (craft's content-image rule) and one soft shadow cast down, the only shadow on the site.
- Raised surfaces (the now line and the empty-archive panel) are dusk-850 with a ring shadow over `border: 1px solid transparent`, never a visible border plus a shadow. The record on a painting's page and the rows on `/health` are ruled lists, not panels. Real borders appear only on those rules, between days, and on outline buttons.
- Radii are concentric: panel 14 px around content padded 4 px with 10 px controls inside.
- No cards inside cards, no icon-card grids. The archive's structure is a list of days and a hang of paintings, not tiles.

## Motion

Tokens: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--dur-press: 150ms`, `--dur-quick: 200ms`, `--dur-fade: 300ms`.

- One authored moment per page. On a painting page it is the cross-fade from the finished painting to the bare canvas when the replay starts, and back to the full-size painting when it ends (300 ms opacity). The home page has none beyond states.
- Presses scale to 0.96 over 150 ms `ease-out`, only under `motion-safe`, never when disabled. Hover styling only under `(hover: hover)` (Tailwind 4's default).
- The replay itself is content, not decoration: it runs only when the visitor presses Play, never on its own, and pauses when the page is hidden. Pressing Play brings the canvas and its controls fully on screen (a smooth scroll).
- Under `prefers-reduced-motion`, Play still plays the replay, because the visitor asked for it; the cross-fade stays (opacity only); the scroll to the player jumps instead of gliding; presses don't scale. There is no global `animation: none`.
- The skip link moves into view by `translate` with no transition, so it appears at once on focus.

## Components and conventions

- shadcn/ui on Base UI is the behaviour layer: Button, Slider, Empty. The button was de-generified: no `transition-all`, `scale: 0.96` press with the disabled exclusion, solid hover steps (no `/80` fills), 44 px targets.
- Links are viridian-300 with a 3 px underline offset; underlines are always shown in prose and on hover elsewhere.
- Browser surfaces take the palette: `::selection` (viridian-300 under dusk-950 text), `caret-color`, `accent-color`, scrollbars, `color-scheme: dark`.
- The AI label ("An AI simulation inspired by Claude Monet. Not a work by Claude Monet.") is on every page through the header tagline and the footer, and on every painting through its alt text, its page, its description and share text, its `og:image` and that image's alt text. Captions on the home page carry the title, the day and the rehearsal note but not the label again, because the header and the alt text already carry it on that page. Nothing is ever presented as his work.
- Separators are words and punctuation, never middle dots: "Finished 21 November 1903, after 4 sittings." Titles take the form "Lilies, November mist – Lilyhour".
- Text written by the rules ("the simple mind") and text written by a language model carry different provenance labels, and a rehearsal painting is labelled as simulated, not lived live.
- Empty states are written in his world: a new archive says nothing has come off the easel yet; a day without painting shows what he wrote instead.

## Known lint findings

Recorded here as the skill asks; the build report lists the run's actual output.

- sloplint Gate 20 ("no Hallmark stamp") is hallmark bookkeeping and does not apply; it is the only FAIL the app scope reports.
- sloplint Gate 62 on `[data-starting-style]`/`[data-ending-style]` selectors from Base UI is a known false positive: the attributes exist only while animating.
