#!/usr/bin/env python3
"""Fit two-constant Kubelka-Munk coefficients for Lilyhour's palette.

Usage:
  python scripts/km/fit_pigments.py --revigo /path/to/revigo-spectra/data \
      --deborah /path/to/deborah [--write]

Data (see scripts/km/README.md for where to get it):
  * revigo-spectra (CC0 1.0): oil paint-outs over black and white with their
    zinc-white tints. Geldof, Proaño Gaibor, Kirchner & Ligterink 2018,
    "Reconstructing Van Gogh's palette to determine the optical characteristics
    of his paints", Heritage Science 6:17. github.com/fligt/revigo-spectra
    at commit f09ed729f0826f0161b70ecb125fe597b31ea297.
  * Hyperspectral Pigment Dataset (CC BY 4.0), H. Deborah 2022, Zenodo
    10.5281/zenodo.5592485: Kremer pigment cards, four layer steps each.

Method (all in the 31 bands 400-700 nm at 10 nm):
  1. Saunderson (1942) correction turns each measured reflectance into the
     internal reflectance KM speaks about (k1 = 0.04, k2 = 0.6).
  2. Kubelka's two-background method (Kubelka 1948) solves the paint film over
     black and over white for its reflectance over an ideal black (R0) and its
     transmittance (T), which give a = 1 + K/S, R_inf and S*X per band.
  3. Zinc white's S*X, smoothed across bands, sets the shape of the
     reference scattering spectrum.
  4. Each pigment's K and S come from a weighted least-squares fit, band by
     band, to its masstone and its tints with zinc white, using KM's mixing
     rule (K and S add by concentration, Duncan 1940). Weights follow how much
     a 0.2% reflectance error moves each K/S, so saturated darks count for
     little. S is then smoothed across bands and K refitted. That ties every
     pigment's S to zinc white's without assuming equal film thickness. Lead
     white is fitted the same way from its tints (08D-08G) with pigments
     already fitted.
  5. Cadmium yellow and cobalt violet were not in revigo's oil set.
     Deborah's cards have them in a lean binder. Each takes an analogue's oil
     K and S (vermilion, cobalt blue), with K reshaped band by band by the
     ratio of the two pigments' K/S on the cards, which moves the absorption
     to where the missing pigment has it. Deep madder takes the measured
     cochineal lake in oil (see the comment in main). These are
     approximations and are reported as such.
  6. The 31 bands are averaged into a few runtime bands, and a 3 x B matrix
     maps band reflectance to linear sRGB (CIE 1931 2-degree observer, D65),
     fitted by least squares over random mixtures of the palette.

Output: lib/engine/pigments.generated.ts and docs/engine/pigments-fit.json.
"""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
from scipy.optimize import brentq, minimize_scalar

WL = np.arange(400, 701, 10)
K1, K2 = 0.04, 0.6
K1D = 0.02
ROOT = Path(__file__).resolve().parents[2]


def to_internal(rm):
    rm = np.asarray(rm, float)
    return np.clip((rm - K1) / (1 - K1 - K2 + K2 * rm), 1e-4, 0.9995)


def to_measured(ri):
    ri = np.asarray(ri, float)
    return K1 + (1 - K1) * (1 - K2) * ri / (1 - K2 * ri)


def rinf_from_ks(ks):
    ks = np.maximum(ks, 1e-9)
    return 1 + ks - np.sqrt(ks * ks + 2 * ks)


def ks_from_rinf(r):
    r = np.clip(r, 1e-4, 0.9999)
    return (1 - r) ** 2 / (2 * r)


# ---------------------------------------------------------------- loading data

def load_revigo(d: Path):
    spec = {}
    for line in (d / "revigo-mixture-specifications.txt").read_text().splitlines():
        if not line.strip():
            continue
        sid, rest = line.split("\t")
        names, parts = rest.split("|")
        spec[sid] = (names.split("-"), [float(x) / 100 for x in parts.split("-")])
    rows = (d / "revigo-aggregated-palette-spectral-data.txt").read_text().splitlines()
    head = rows[0].split("\t")
    assert [int(x) for x in head[1:]] == list(WL), "unexpected revigo bands"
    meas = {}
    for line in rows[1:]:
        f = line.split("\t")
        sid, kind = f[0].rsplit("_", 1)
        meas.setdefault(sid, {})[kind] = np.array([float(x) / 100 for x in f[1:]])
    return spec, meas


def load_deborah(d: Path):
    h = (d / "__speclib_medians.hdr").read_text()

    def field(name):
        m = re.search(name + r"\s*=\s*\{(.*?)\}", h, re.S)
        return [s.strip() for s in m.group(1).split(",")]

    names = field("spectra names")
    wl = np.array([float(x) for x in field("wavelength")])
    data = np.fromfile(d / "__speclib_medians.sli", dtype="<f4").reshape(len(names), len(wl))
    idx = {n: i for i, n in enumerate(names)}

    def thickest(prefix):
        s = data[idx[prefix + "_sh4"]].astype(float)
        return np.interp(WL, wl, s)  # 400 nm takes the 405 nm value

    return thickest


# ----------------------------------------------------- two-background KM solve

def solve_film(r_ob, r_ow, r_b, r_w):
    """Per band: (K/S, S*X, or nan where the film hides both backgrounds).

    The backgrounds are lacquered chart surfaces, so they get the same
    Saunderson correction as the paint: under the film, what matters is the
    background's reflectance from inside a medium of the same index."""
    r_b, r_w = to_internal(r_b), to_internal(r_w)
    ks = np.zeros(len(WL))
    sx = np.full(len(WL), np.nan)
    for i in range(len(WL)):
        ob, ow = float(to_internal(r_ob[i])), float(to_internal(r_ow[i]))
        rb, rw = float(r_b[i]), float(r_w[i])
        if ow - ob < 0.004:  # opaque here: over black equals over white
            ks[i] = ks_from_rinf(max(ob, ow))
            continue

        def g(r0):
            t2 = (ob - r0) * (1 - r0 * rb) / rb
            return r0 + t2 * rw / (1 - r0 * rw) - ow

        lo, hi = 1e-7, ob - 1e-9
        if g(lo) * g(hi) > 0:
            ks[i] = ks_from_rinf(max(ob, ow))
            continue
        r0 = brentq(g, lo, hi)
        t2 = (ob - r0) * (1 - r0 * rb) / rb
        a = (1 + r0 * r0 - t2) / (2 * r0)
        if a <= 1:
            ks[i] = ks_from_rinf(max(ob, ow))
            continue
        b = math.sqrt(a * a - 1)
        c = (1 - a * r0) / (b * r0)  # coth(b S X)
        ks[i] = a - 1
        if c > 1:
            sx[i] = math.atanh(1 / c) / b
    return ks, sx


def smooth_log(y, w, deg=1):
    """Weighted fit of log(y) as a line in wavelength: scattering changes
    slowly across the visible. Outside the bands that actually constrain it
    (weight at least 5% of the best band), hold the end value instead of
    extrapolating a line into bands with no information."""
    ok = np.isfinite(y) & (y > 0) & (w > 0)
    if ok.sum() < deg + 2:
        return None
    x = (WL - 550) / 150
    coef = np.polynomial.polynomial.polyfit(x[ok], np.log(y[ok]), deg, w=np.sqrt(w[ok]))
    out = np.exp(np.polynomial.polynomial.polyval(x, coef))
    strong = np.where(ok & (w >= 0.05 * w[ok].max()))[0]
    lo, hi = strong.min(), strong.max()
    out[:lo] = out[lo]
    out[hi + 1:] = out[hi]
    return out


def ks_sigma(ks):
    """Standard error of K/S from a 0.2% error in the measured reflectance,
    carried through Saunderson and R_inf. Saturated darks get huge errors,
    so a masstone that reads near zero says almost nothing about K/S."""
    r = rinf_from_ks(ks)
    dri = 0.002 * (1 - K2 * r) ** 2 / ((1 - K1) * (1 - K2))
    return np.maximum((1 - r * r) / (2 * r * r) * dri, 1e-6)


def fit_ks(ks_p, eqs, s_fixed=None):
    """Per band, weighted least squares for (K, S) of one pigment from:
      its masstone:        K - ks_p S = 0
      each mixture t:      c_p K - ks_t c_p S = ks_t c_o S_o - c_o K_o
    where the other pigment o (a white, or a pigment already fitted) is known.
    eqs: (c_p, c_o, ks_t, K_o, S_o). With s_fixed, solves for K alone.
    Returns K, S, and the relative precision of S per band."""
    nb = len(WL)
    K, S, prec = np.zeros(nb), np.zeros(nb), np.zeros(nb)
    for i in range(nb):
        s_guess = 1.0 if s_fixed is None else s_fixed[i]
        for _ in range(4):
            rows, rhs, sig = [[1.0, -ks_p[i]]], [0.0], [ks_sigma(ks_p[i]) * s_guess]
            for c_p, c_o, ks_t, K_o, S_o in eqs:
                rows.append([c_p, -ks_t[i] * c_p])
                rhs.append(ks_t[i] * c_o * S_o[i] - c_o * K_o[i])
                sig.append(ks_sigma(ks_t[i]) * (c_p * s_guess + c_o * S_o[i]))
            A, b, w = np.array(rows), np.array(rhs), 1 / np.array(sig) ** 2
            if s_fixed is not None:
                # K alone: move the S terms to the right-hand side
                bk = b - A[:, 1] * s_fixed[i]
                K[i] = max(float(np.sum(w * A[:, 0] * bk) / np.sum(w * A[:, 0] ** 2)), 0.0)
                S[i] = s_fixed[i]
                break
            AtW = A.T * w
            cov = np.linalg.pinv(AtW @ A)
            k, sv = cov @ (AtW @ b)
            if sv > 0:
                s_guess = sv
            K[i], S[i] = k, sv
            prec[i] = sv * sv / max(cov[1, 1], 1e-30) if sv > 0 else 0.0
    return K, S, prec


def fit_pigment(ks_p, eqs):
    """S changes slowly with wavelength and K may not: fit both per band,
    smooth S, then refit K per band with that S."""
    _, s_raw, prec = fit_ks(ks_p, eqs)
    s = smooth_log(s_raw, prec)
    K, S, _ = fit_ks(ks_p, eqs, s_fixed=s)
    return K, S


# ------------------------------------------------------------------- colour

def colour_tables():
    import colour

    cmfs = colour.MSDS_CMFS["CIE 1931 2 Degree Standard Observer"]
    ill = colour.SDS_ILLUMINANTS["D65"]
    xbar = np.array([cmfs[w] for w in WL])
    d65 = np.array([ill[w] for w in WL])
    k = 1 / np.sum(d65 * xbar[:, 1])
    to_xyz = (xbar * d65[:, None] * k).T  # 3 x 31, white R=1 -> Y=1
    m = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]])
    to_rgb = m @ to_xyz
    # A perfect reflector is exactly (1,1,1): D65 white in sRGB.
    return to_rgb / to_rgb.sum(axis=1, keepdims=True)


def lin_to_oklab(rgb):
    rgb = np.atleast_2d(rgb)
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(np.maximum(rgb @ M1.T, 0))
    return lms @ M2.T


def to_display(ri):
    """What a viewer sees off the gloss angle: no surface reflection except a
    little sheen (K1D), unlike the specular-included measurements."""
    ri = np.asarray(ri, float)
    return K1D + (1 - K1) * (1 - K2) * ri / (1 - K2 * ri)


def srgb8(lin):
    lin = np.clip(lin, 0, 1)
    v = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * lin ** (1 / 2.4) - 0.055)
    return np.round(v * 255).astype(int)


# --------------------------------------------------------------------- main

PALETTE = [
    ("lead_white", "Lead white"),
    ("cadmium_yellow", "Cadmium yellow"),
    ("vermilion", "Vermilion"),
    ("madder", "Deep madder lake"),
    ("cobalt_violet", "Cobalt violet"),
    ("ultramarine", "French ultramarine"),
    ("cobalt_blue", "Cobalt blue"),
    ("viridian", "Viridian"),
    ("emerald_green", "Emerald green"),
]

REVIGO_MASSTONE = {
    "zinc_white": "07A",
    "lead_white": "08A",
    "cochineal": "04A",
    "vermilion": "06A",
    "viridian": "09A",
    "emerald_green": "10A",
    "ultramarine": "11A",
    "cobalt_blue": "12A",
    "chrome_yellow": "14A",
}
LEAD_WHITE_TINTS = {"08D": ("cochineal", "Cochineal"), "08E": ("viridian", "ViridianGreen"), "08F": ("cobalt_blue", "CobaltBlue"), "08G": ("chrome_yellow", "ChromeYellow")}

DEB = {
    "cadmium_yellow": "CD_1_3_p4",  # cadmium yellow no.4, light (Kremer 21030)
    "cobalt_violet": "BL_2_2_p2",  # cobalt violet, dark, semi-opaque (Kremer 45800)
    "vermilion": "RD_2_1_p2",  # vermilion, mercuric sulphide (Kremer 42000)
    "cochineal": "RD_4_3_p1",  # carmine naccarat, made of cochineal (Kremer 42100)
    "cobalt_blue": "BL_3_2_p1",  # cobalt blue medium (Kremer 45710)
}
TRANSFER = {
    "cadmium_yellow": ("vermilion", "both are opaque, high-index metal sulphides"),
    "cobalt_violet": ("cobalt_blue", "both are cobalt salts of similar refractive index"),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--revigo", type=Path, required=True)
    ap.add_argument("--deborah", type=Path, required=True)
    ap.add_argument("--bands", type=int, default=10)
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()

    spec, meas = load_revigo(args.revigo)
    thickest = load_deborah(args.deborah)
    to_rgb = colour_tables()
    report = {}

    films = {}

    def film(sid):
        if sid not in films:
            m = meas[sid]
            films[sid] = solve_film(m["ob"], m["ow"], m["b"], m["w"])
        return films[sid]

    # Zinc white is the reference: its S(lambda) shape comes from its own film.
    ks_zw, sx_zw = film("07A")
    s_zw = smooth_log(sx_zw, np.ones(len(WL)))
    s_zw = s_zw / s_zw[list(WL).index(550)]
    oil = {"zinc_white": (ks_zw * s_zw, s_zw)}

    def ks_of(sid):
        return film(sid)[0]

    def lab_rinf_ks(ks):
        return lin_to_oklab(to_rgb @ to_display(rinf_from_ks(ks)))[0]

    def mix_ks(parts):
        K = sum(c * oil[p][0] for c, p in parts)
        S = sum(c * oil[p][1] for c, p in parts)
        return K / S

    tint_de = {}
    used = {}
    for pid, sid in REVIGO_MASSTONE.items():
        if pid in ("zinc_white", "lead_white"):
            continue
        tints = []
        for tid, (names, parts) in sorted(spec.items()):
            if not tid.startswith(sid[:2]) or tid == sid or tid not in meas:
                continue
            if len(parts) < 2 or parts[1] <= 0 or parts[0] <= 0 or any(x > 0 for x in parts[2:]):
                continue  # only pigment + zinc white
            tints.append((tid, parts[0], parts[1]))
        K, S = fit_pigment(ks_of(sid), [(cp, cw, ks_of(tid), oil["zinc_white"][0], oil["zinc_white"][1]) for tid, cp, cw in tints])
        oil[pid] = (K, S)
        used[pid] = [sid] + [tid for tid, _, _ in tints]
        for tid, cp, cw in tints:
            pred = lab_rinf_ks(mix_ks([(cp, pid), (cw, "zinc_white")]))
            tint_de[tid] = round(float(np.linalg.norm(pred - lab_rinf_ks(ks_of(tid))) * 100), 2)
        tint_de[sid] = round(float(np.linalg.norm(lab_rinf_ks(K / S) - lab_rinf_ks(ks_of(sid))) * 100), 2)

    # Lead white: from its masstone and its tints with four pigments now known.
    eqs = []
    for tid, (other, label) in LEAD_WHITE_TINTS.items():
        names, parts = spec[tid]
        eqs.append((parts[0], parts[names.index(label)], ks_of(tid), oil[other][0], oil[other][1]))
    oil["lead_white"] = fit_pigment(ks_of("08A"), eqs)
    used["lead_white"] = ["08A"] + list(LEAD_WHITE_TINTS)
    for tid, (other, label) in LEAD_WHITE_TINTS.items():
        names, parts = spec[tid]
        pred = lab_rinf_ks(mix_ks([(parts[0], "lead_white"), (parts[names.index(label)], other)]))
        tint_de[tid] = round(float(np.linalg.norm(pred - lab_rinf_ks(ks_of(tid))) * 100), 2)
    report["fit_dE_ok_x100"] = tint_de
    report["samples_used"] = used

    # Pigments revigo lacks: take the analogue's oil K and S, and reshape K
    # band by band with the ratio of the two pigments' absorption on Deborah's
    # cards (same binder, same preparation), so the absorption band moves to
    # where the missing pigment has it.
    # Deep madder lake: no open measurement of a madder lake in oil exists that
    # we could find. Reshaping cochineal's oil data with Deborah's madder cards
    # (as below) came out brown, because lean-bound lake cards scatter and
    # absorb nothing like oil films. So madder takes the measured cochineal
    # (carmine) lake in oil as is: both are dyes laked on alumina, transparent
    # and crimson in oil. Stated in CREDITS.md.
    oil["madder"] = (oil["cochineal"][0].copy(), oil["cochineal"][1].copy())
    report["madder"] = "measured cochineal (carmine) lake in linseed oil, revigo 04A-04F"

    report["transfer"] = {}
    for pid, (ana, why) in TRANSFER.items():
        ks_card_ana = ks_from_rinf(to_internal(thickest(DEB[ana])))
        ks_card = ks_from_rinf(to_internal(thickest(DEB[pid])))
        Kana, Sana = oil[ana]
        ratio = ks_card / ks_card_ana
        oil[pid] = (Kana * ratio, Sana.copy())
        report["transfer"][pid] = {"analogue": ana, "why": why, "card": DEB[pid], "card_analogue": DEB[ana], "ks_ratio_by_band": ratio.round(3).tolist()}

    norm = float(oil["lead_white"][1][list(WL).index(550)])
    oil = {p: (K / norm, S / norm) for p, (K, S) in oil.items()}
    report["S_at_550_vs_lead_white"] = {p: round(float(S[list(WL).index(550)]), 4) for p, (K, S) in oil.items()}

    ids = [p for p, _ in PALETTE]
    B = args.bands
    edges = np.linspace(0, len(WL), B + 1).round().astype(int)
    groups = [list(range(edges[i], edges[i + 1])) for i in range(B)]

    def reduce(v):
        return np.array([np.mean(v[g]) for g in groups])

    rng = np.random.default_rng(7)
    full, red = [], []
    for _ in range(6000):
        n = int(rng.integers(1, 4))
        pick = list(rng.choice(np.arange(1, len(ids)), size=n, replace=False))
        c = list(rng.dirichlet(np.ones(n)))
        if rng.random() < 0.7:  # most of his mixtures carry white
            wv = rng.uniform(0.1, 0.97)
            c = [x * (1 - wv) for x in c] + [wv]
            pick = pick + [0]
        K = sum(ci * oil[ids[j]][0] for ci, j in zip(c, pick))
        S = sum(ci * oil[ids[j]][1] for ci, j in zip(c, pick))
        full.append(to_display(rinf_from_ks(K / S)))
        red.append(to_display(rinf_from_ks(reduce(K) / reduce(S))))
    full, red = np.array(full), np.array(red)
    target = full @ to_rgb.T
    Xa = np.vstack([red, np.ones((1, B)) * 50])
    Ya = np.vstack([target, np.ones((1, 3)) * 50])
    Mred = np.linalg.lstsq(Xa, Ya, rcond=None)[0].T  # 3 x B
    pred = red @ Mred.T
    dE = np.linalg.norm(lin_to_oklab(np.clip(pred, 0, 1)) - lin_to_oklab(np.clip(target, 0, 1)), axis=1) * 100
    report["runtime_bands"] = {
        "B": B,
        "groups_nm": [[int(WL[g[0]]), int(WL[g[-1]])] for g in groups],
        "mix_dE_ok_x100_mean": round(float(dE.mean()), 3),
        "mix_dE_ok_x100_p95": round(float(np.percentile(dE, 95)), 3),
        "mix_dE_ok_x100_max": round(float(dE.max()), 3),
    }

    def swatch(parts):
        K = sum(c * oil[p][0] for c, p in parts)
        S = sum(c * oil[p][1] for c, p in parts)
        return srgb8(to_rgb @ to_display(rinf_from_ks(K / S))).tolist()

    sw = {}
    for pid in ids:
        sw[pid] = {"masstone": swatch([(1, pid)]), "1:4 lead white": swatch([(0.2, pid), (0.8, "lead_white")])}
    report["swatches_srgb8"] = sw
    report["mixtures_srgb8"] = {
        "sky: ultramarine 1, lead white 6": swatch([(1 / 7, "ultramarine"), (6 / 7, "lead_white")]),
        "leaf: viridian 1, cadmium yellow 1": swatch([(0.5, "viridian"), (0.5, "cadmium_yellow")]),
        "violet shadow: ultramarine 1, madder 1, white 2": swatch([(0.25, "ultramarine"), (0.25, "madder"), (0.5, "lead_white")]),
        "deep dark: ultramarine 2, madder 1, viridian 1": swatch([(0.5, "ultramarine"), (0.25, "madder"), (0.25, "viridian")]),
        "orange: cadmium yellow 2, vermilion 1": swatch([(2 / 3, "cadmium_yellow"), (1 / 3, "vermilion")]),
        "pink: madder 1, white 5": swatch([(1 / 6, "madder"), (5 / 6, "lead_white")]),
        "mauve: cobalt violet 1, white 2": swatch([(1 / 3, "cobalt_violet"), (2 / 3, "lead_white")]),
    }
    print(json.dumps(report, indent=1))

    if args.write:
        out = {
            "bands": B,
            "saunderson": {"k1": K1, "k2": K2, "display_sheen": K1D},
            "rgb_from_bands": Mred.round(7).tolist(),
            "pigments": [{"id": pid, "name": name, "K": reduce(oil[pid][0]).round(6).tolist(), "S": reduce(oil[pid][1]).round(6).tolist()} for pid, name in PALETTE],
            "full_31_bands_400_700": {pid: {"K": oil[pid][0].round(6).tolist(), "S": oil[pid][1].round(6).tolist()} for pid, _ in PALETTE},
            "report": report,
        }
        (ROOT / "docs/engine").mkdir(parents=True, exist_ok=True)
        (ROOT / "docs/engine/pigments-fit.json").write_text(json.dumps(out, indent=1) + "\n")
        ts = [
            "// Generated by scripts/km/fit_pigments.py. Do not edit by hand.",
            "// Data: revigo-spectra (CC0) and the Hyperspectral Pigment Dataset (CC BY 4.0); see CREDITS.md.",
            "",
            f"export const BANDS = {B}",
            f"export const BAND_NM: readonly (readonly [number, number])[] = {json.dumps(report['runtime_bands']['groups_nm'])}",
            f"export const SAUNDERSON = {{ k1: {K1}, k2: {K2}, sheen: {K1D} }} as const",
            "/** linear sRGB = RGB_FROM_BANDS x displayed band reflectance (rows r, g, b) */",
            f"export const RGB_FROM_BANDS: readonly (readonly number[])[] = {json.dumps(Mred.round(7).tolist())}",
            "export const PIGMENT_DATA = [",
        ]
        for pid, name in PALETTE:
            ts.append(f"  {{ id: {json.dumps(pid)}, name: {json.dumps(name)}, K: {json.dumps(reduce(oil[pid][0]).round(6).tolist())}, S: {json.dumps(reduce(oil[pid][1]).round(6).tolist())} }},")
        ts.append("] as const")
        (ROOT / "lib/engine/pigments.generated.ts").write_text("\n".join(ts) + "\n")
        print("wrote lib/engine/pigments.generated.ts and docs/engine/pigments-fit.json")


if __name__ == "__main__":
    main()
