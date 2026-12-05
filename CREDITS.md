# Credits

Every outside source, dataset, method, paper and piece of software Lilyhour uses. Lilyhour is an AI
simulation inspired by Claude Monet; nothing in it is his work, and no painting of his is ever fed
into the engine. The sources behind the painter's identity core are in [SOURCES.md](SOURCES.md);
every real person, place and institution the project names is listed in
[REAL_NAMES.md](REAL_NAMES.md).

## Code adapted

- **Monsieur Claude** (Brandon Lai's askClaude build, `brandon-lai/monsieurclaude` at commit
  `9873c7826aa63cc79733cf0f18d16296c0bb431d`, live at monsieurclaude.vercel.app). Its procedural oil
  painter (`lib/painter`) gave Lilyhour's engine its starting ideas: painting in passes from large to
  small, bristle marks inside a stroke, an impasto height map lit by raking light, and a linen
  weave. Lilyhour's engine is a rewrite, not a copy: Monsieur Claude paints with Canvas2D, which is
  not bit-exact across machines, and Lilyhour needs any stroke log to replay to the identical image
  on the server and in every browser, so it rasterizes in plain TypeScript with deterministic
  arithmetic and mixes colour with Kubelka–Munk instead of in RGB.

No GLSL was used. The view renderer runs on the CPU (Vercel functions have no WebGL), so nothing
from `gokayfem/glsl-studies` was adapted. Mixbox was not used either: its licence (CC BY-NC 4.0)
forbids commercial use, and the PRD keeps editions open as a later option.

## Pigment data and colour science

- **revigo-spectra** (CC0 1.0): reflectance spectra of historical oil paint-outs over black and
  white, with their tints in zinc white. Geldof, M., Proaño Gaibor, A. N., Kirchner, A. & Ligterink,
  F. (2018). "Reconstructing Van Gogh's palette to determine the optical characteristics of his
  paints." *Heritage Science* 6, 17. doi:10.1186/s40494-018-0181-6. Data:
  github.com/fligt/revigo-spectra at commit `f09ed729f0826f0161b70ecb125fe597b31ea297`.
- **Hyperspectral Pigment Dataset** (CC BY 4.0): Deborah, H. (2022). Kremer pigment cards in four
  layer thicknesses. Zenodo, doi:10.5281/zenodo.5592485. Used for the cadmium yellow, cobalt violet
  and madder lake the paint-outs lack.
- **Kubelka–Munk theory**: Kubelka, P. & Munk, F. (1931). "Ein Beitrag zur Optik der
  Farbanstriche." *Zeitschrift für technische Physik* 12, 593–601. Kubelka, P. (1948). "New
  contributions to the optics of intensely light-scattering materials. Part I." *JOSA* 38(5),
  448–457 (the two-background method).
- **Saunderson correction**: Saunderson, J. L. (1942). "Calculation of the color of pigmented
  plastics." *JOSA* 32(12), 727–736.
- **Mixing rule**: Duncan, D. R. (1940). "The colour of pigment mixtures." *Proceedings of the
  Physical Society* 52(3), 390–401.
- **CIE 1931 2° standard observer and illuminant D65**, through the `colour-science` Python
  package (BSD-3-Clause), used only by the offline fit script `scripts/km/fit_pigments.py`.
- **sRGB**: IEC 61966-2-1:1999 transfer curve, frozen as literals in `lib/engine/srgb.generated.ts`.
- **OKLab**: Björn Ottosson (2020), "A perceptual color space for image processing" (public
  domain), used by the planner, and by the simple mind's step-back, to compare colours.

The fit's results and residuals are in `docs/engine/pigments-fit.json`.

## Painting method

- Hertzmann, A. (1998). "Painterly rendering with curved brush strokes of multiple sizes."
  *SIGGRAPH 98*, 453–460. The planner's coarse-to-fine passes and curved strokes follow its idea.
- **mulberry32** (Tommy Ettinger, public domain): the seeded generator inside the planner.
- **FNV-1a** (Fowler, Noll and Vo, public domain): the identity core's fingerprint.

## The world

- **Solar position**: NOAA Global Monitoring Laboratory, "General Solar Position Calculations",
  after Spencer, J. W. (1971), "Fourier series representation of the position of the sun,"
  *Search* 2(5), 172.
- **Weather**: [Open-Meteo](https://open-meteo.com) forecast API, hourly for Giverny
  (49.076 N, 1.534 E). Data licensed CC BY 4.0 and credited on the site's About page. The free API
  is for non-commercial use; Lilyhour makes no money. The local rehearsal's weather (14 November to
  5 December 2026) came from the same API's recent past hours.
- **The seasonal fallback**: a climatology of Giverny's hours from 2014 to 2023, built from ERA5
  reanalysis through Open-Meteo's historical weather API (CC BY 4.0) into
  `lib/world/climate.generated.ts`. Hersbach, H. et al. (2020). "The ERA5 global reanalysis."
  *Quarterly Journal of the Royal Meteorological Society* 146, 1999–2049. Contains modified
  Copernicus Climate Change Service information.
- **Seasonal look of the water garden**: the bloom calendar and the plants' dates are sourced in
  [SOURCES.md](SOURCES.md#the-water-garden).

## The mind

- Park, J. S., O'Brien, J. C., Cai, C. J., Morris, M. R., Liang, P. & Bernstein, M. S. (2023).
  "Generative Agents: Interactive Simulacra of Human Behavior." *UIST '23*. arXiv:2304.03442. The
  perceive, retrieve, decide, act and remember loop, retrieval scored on recency, importance and
  relevance, and nightly reflection into beliefs all follow it.
- Memory relevance uses PostgreSQL's built-in full-text search (`tsvector`, `ts_rank`).
- The Copilot mind runs through the official GitHub Copilot SDK, `@microsoft/copilot-sdk` 2.0.8
  (MIT).

## Images

- **Phase 0 photographs**: six photographs of the water garden and the house at Giverny from
  Wikimedia Commons, by Jean-Pierre Dalbéra, Remi Jouan, Bernard Fidel and Michal Osmenda, under
  CC BY 2.0 or CC BY 4.0. Full credits and links: [`phase0/photos/ATTRIBUTION.md`](phase0/photos/ATTRIBUTION.md).
  The Phase 0 test paintings in [`docs/phase-0/`](docs/phase-0/) are derived works of them and
  carry the same credit.
- **Museum paintings in the blind test** (CC0, open access), used only as the blind test's
  reference set, never as input to the engine:
  - Claude Monet, *Water Lilies*, 1906. Art Institute of Chicago (artic.edu/artworks/16568).
  - Claude Monet, *Irises*, 1914–17. Art Institute of Chicago (artic.edu/artworks/4887).
  - Claude Monet, *Poppy Field (Giverny)*, 1890–91. Art Institute of Chicago (artic.edu/artworks/4783).
  - Claude Monet, *The Artist's House at Argenteuil*, 1873. Art Institute of Chicago (artic.edu/artworks/16554).
  - Alfred Sisley, *Sahurs Meadows in Morning Sun*, 1894. The Metropolitan Museum of Art (metmuseum.org, object 437683).
  - Alfred Sisley, *The Seine at Bougival*, 1876. The Metropolitan Museum of Art (metmuseum.org, object 901617).
- **The blind test's filter control**: OpenCV's `xphoto.oilPainting` (Apache 2.0, from
  `opencv-contrib-python`), applied to the same photographs and renders.

## Type

- **Spectral** by Production Type (SIL Open Font License 1.1). Licence: `app/fonts/OFL-Spectral.txt`.
- **Atkinson Hyperlegible Next** by the Braille Institute of America (SIL Open Font License 1.1).
  Licence: `app/fonts/OFL-AtkinsonHyperlegibleNext.txt`.

Both are self-hosted as Latin subsets.

## Software

Next.js and React (MIT), shadcn/ui and Base UI (MIT), Tailwind CSS (MIT), tw-animate-css (MIT),
class-variance-authority (Apache-2.0), lucide (ISC), postgres.js (Unlicense), sharp (Apache-2.0,
with libvips under LGPL-3.0), culori (MIT, design scripts only), tsx and TypeScript (MIT and
Apache-2.0). Supabase hosts the database, with pg_cron (PostgreSQL licence), pg_net (Apache-2.0)
and Vault. Vercel hosts the site. FFmpeg (LGPL/GPL) encoded the timelapse MP4s on the build
machine; it is not shipped.

The build's design checks used scripts from Brandon's `build` skill: a CDP screenshot and probe
driver, a rendered-contrast checker, and `sloplint`, vendored from Nutlope/hallmark.
