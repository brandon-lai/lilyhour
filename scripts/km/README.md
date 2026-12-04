# Pigment fit

`fit_pigments.py` turns published spectral measurements into the
Kubelka–Munk constants the painting engine mixes with
(`lib/engine/pigments.generated.ts`). The method is in the script's
docstring; the fit report, with every error, is `docs/engine/pigments-fit.json`.

## Data

Neither dataset is committed. Fetch them into any folder:

```sh
git clone https://github.com/fligt/revigo-spectra /tmp/revigo-spectra
git -C /tmp/revigo-spectra checkout f09ed729f0826f0161b70ecb125fe597b31ea297

mkdir -p /tmp/hyppig && cd /tmp/hyppig
for f in __speclib_medians.hdr __speclib_medians.sli __pigmentlistZenodo.xls; do
  curl -sL -o "$f" "https://zenodo.org/api/records/5592485/files/$f/content"
done
```

- **revigo-spectra** (CC0 1.0). Paint-outs of reconstructed 19th-century oil
  paints over black and white, with tints in zinc and lead white. From
  Geldof, Proaño Gaibor, Kirchner & Ligterink, "Reconstructing Van
  Gogh's palette to determine the optical characteristics of his paints",
  *Heritage Science* 6:17 (2018), doi:10.1186/s40494-018-0181-6.
- **Hyperspectral Pigments** (CC BY 4.0). H. Deborah, Zenodo (2022),
  doi:10.5281/zenodo.5592485. Kremer pigment cards in four layer steps;
  used only for cadmium yellow (Kremer 21030) and cobalt violet (Kremer 45800),
  which revigo lacks, against vermilion (42000) and cobalt blue (45710).

## Run

```sh
python3 -m venv /tmp/lh-venv
/tmp/lh-venv/bin/pip install numpy scipy colour-science==0.4.6
/tmp/lh-venv/bin/python scripts/km/fit_pigments.py \
  --revigo /tmp/revigo-spectra/data --deborah /tmp/hyppig --write
```

## Results (10 runtime bands)

- Masstones and tints the fit was made from: ΔE (OKLab × 100) at most 2.3 for
  revigo's own zinc-white series, and 3.7 for two lead-white tints
  (08F cobalt blue, 08G chrome yellow). A just-noticeable difference is about 2.
- Reducing 31 bands to 10, over 6,000 random mixtures of the palette:
  mean 0.37, 95th percentile 0.80, max 1.46.

## Approximations, stated

- **Deep madder lake** uses the measured cochineal (carmine) lake in oil.
  Reshaping it with Deborah's madder cards came out brown: lean-bound lake
  cards scatter and absorb nothing like oil films. Both are dyes laked on
  alumina, transparent and crimson in oil.
- **Cadmium yellow** and **cobalt violet** take an analogue's oil K and S
  (vermilion; cobalt blue), with K reshaped band by band by the two pigments'
  K/S ratio on Deborah's cards.
- Display: the measurements include the gloss (Saunderson k1 = 0.04). A
  painting seen off the gloss angle shows only a little sheen, so colour is
  rendered with 0.02.
