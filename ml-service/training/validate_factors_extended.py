"""factor IC validation, both per-class (production style) and flat."""

from __future__ import annotations

import os
import sys
import warnings

import numpy as np
import pandas as pd
from scipy.stats import ConstantInputWarning, spearmanr

# small universes can hit constant columns, the resulting NaN ICs get filtered
warnings.filterwarnings("ignore", category=ConstantInputWarning)

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.factor_scoring import FACTOR_WEIGHTS              # noqa: E402
from services.regime_detection import fetch_prices              # noqa: E402
from shared.constants import SECURITY_UNIVERSE                  # noqa: E402


FACTORS = ["momentum", "quality", "risk_score", "regime_fit", "composite"]

# big universes first so the reader sees the reliable numbers up top
PEER_RELATIVE_CLASSES = ["stocks", "etfs", "bonds", "commodities", "crypto"]

# matches the threshold in factor_scoring.py
MIN_RELIABLE_UNIVERSE_SIZE = 8


def _classes_of_ticker() -> dict[str, list[str]]:
    """build {ticker -> [class, ...]} from the security universe."""
    out: dict[str, list[str]] = {}
    for class_name, val in SECURITY_UNIVERSE.items():
        if isinstance(val, dict):
            for inner in val.values():
                for t in inner:
                    out.setdefault(t, []).append(class_name)
        else:
            for t in val:
                out.setdefault(t, []).append(class_name)
    return out


def _class_universes(exclude_crypto: bool = False) -> dict[str, list[str]]:
    """{class_name: [tickers]} grouped by asset class."""
    out: dict[str, list[str]] = {}
    for class_name, val in SECURITY_UNIVERSE.items():
        if exclude_crypto and class_name == "crypto":
            continue
        if isinstance(val, dict):
            tickers: list[str] = []
            for inner in val.values():
                tickers.extend(inner)
            out[class_name] = sorted(set(tickers))
        else:
            out[class_name] = sorted(set(val))
    return out


def _flatten_universe(exclude_crypto: bool = False) -> list[str]:
    """Flatten SECURITY_UNIVERSE (legacy flat-ranking path)."""
    tickers: set[str] = set()
    for key, val in SECURITY_UNIVERSE.items():
        if exclude_crypto and key == "crypto":
            continue
        if isinstance(val, dict):
            for inner in val.values():
                tickers.update(inner)
        else:
            tickers.update(val)
    return sorted(tickers)


def _build_monthly_panel(
    start: str, end: str, tickers: list[str]
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Returns (close panel, volume panel). Volume is needed for the production
    Quality formula."""
    close_panel: dict[str, pd.Series] = {}
    volume_panel: dict[str, pd.Series] = {}
    for t in tickers:
        try:
            df = fetch_prices(t, start, end)
        except Exception:
            continue
        if len(df) < 60 or "Close" not in df.columns:
            continue
        monthly_close = df["Close"].resample("ME").last().dropna()
        if len(monthly_close) < 24:
            continue
        close_panel[t] = monthly_close
        if "Volume" in df.columns:
            monthly_vol = df["Volume"].resample("ME").mean().dropna()
            volume_panel[t] = monthly_vol
    return pd.DataFrame(close_panel), pd.DataFrame(volume_panel)


def _momentum_12_1(s: pd.Series, asof: pd.Timestamp) -> float | None:
    s = s[s.index <= asof]
    if len(s) < 13:
        return None
    return float(s.iloc[-2] / s.iloc[-13] - 1)


def _quality_production(
    close: pd.Series, volume: pd.Series, asof: pd.Timestamp
) -> float | None:
    """quality = 0.35 vol stability + 0.35 trend + 0.30 drawdown resilience."""
    c = close[close.index <= asof]
    if len(c) < 13:
        return None
    monthly_returns = c.pct_change().dropna().iloc[-12:]
    if len(monthly_returns) == 0:
        return None
    trend_consistency = float((monthly_returns > 0).mean())
    peak = c.cummax()
    dd = ((c - peak) / peak).iloc[-12:]
    max_dd = float(dd.min()) if len(dd) else -0.5
    dd_resilience = 1.0 + max_dd

    # cv of monthly volume, lower means more stable
    vol_stability = 0.5  # fallback if no volume data
    if volume is not None:
        v = volume[volume.index <= asof]
        if len(v) > 3 and v.mean() > 0:
            cv = float(v.std() / v.mean())
            vol_stability = max(0.0, 1.0 - cv)

    return 0.35 * vol_stability + 0.35 * trend_consistency + 0.30 * dd_resilience


def _risk_score(s: pd.Series, asof: pd.Timestamp) -> float | None:
    s = s[s.index <= asof]
    if len(s) < 13:
        return None
    r = s.pct_change().dropna().iloc[-12:]
    if len(r) < 6:
        return None
    vol = float(r.std() * np.sqrt(12))
    return -vol  # lower vol means higher score


def _regime_fit_neutral(s: pd.Series, asof: pd.Timestamp) -> float | None:
    """neutral-regime fit score, matches the production scorer."""
    s = s[s.index <= asof]
    if len(s) < 13:
        return None
    r = s.pct_change().dropna().iloc[-12:]
    trend_consistency = float((r > 0).mean()) if len(r) else 0.5
    vol = float(r.std() * np.sqrt(12)) if len(r) > 1 else 0.3
    mom_12_1 = _momentum_12_1(s, asof)
    if mom_12_1 is None:
        mom_12_1 = 0.0
    fit = 50.0
    if trend_consistency > 0.5:
        fit += 15
    if vol < 0.25:
        fit += 15
    if mom_12_1 > 0:
        fit += 10
    return min(fit, 100.0)


def _forward_return(s: pd.Series, asof: pd.Timestamp) -> float | None:
    idx = s.index.get_indexer([asof], method="pad")[0]
    if idx < 0 or idx + 1 >= len(s):
        return None
    return float(s.iloc[idx + 1] / s.iloc[idx] - 1)


def _verdict(ic_mean: float, ic_ir: float) -> str:
    """short verdict for an IC, negative IC means wrong-way predictor."""
    if ic_mean < -0.05:
        return "NEGATIVE-DIRECTION (|IC|>0.05, wrong-way predictor)"
    if ic_mean < -0.02:
        return "Negative (weak wrong-direction signal; still concerning)"

    strong = ic_ir is not None and ic_ir > 0.5
    useful = ic_mean > 0.05
    if useful and strong:
        return "Strong (IC>0.05, IR>0.5)"
    if useful:
        return "Useful signal (IC>0.05)"
    if ic_mean > 0.02:
        return "Marginal (0.02<IC<0.05)"
    return "Weak (|IC|<=0.02)"


def _score_row(
    s: pd.Series, v: pd.Series | None, asof: pd.Timestamp
) -> tuple[float | None, float | None, float | None, float | None, float | None]:
    """all the factors plus the forward return for one ticker on one date."""
    m = _momentum_12_1(s, asof)
    q = _quality_production(s, v, asof)
    r = _risk_score(s, asof)
    rf = _regime_fit_neutral(s, asof)
    fr = _forward_return(s, asof)
    return m, q, r, rf, fr


def _add_composite(panel_df: pd.DataFrame) -> pd.DataFrame:
    """add a composite column built from the 3 factor weights."""
    panel_df["composite"] = (
        FACTOR_WEIGHTS["momentum"] * panel_df["momentum"]
        + FACTOR_WEIGHTS["quality"] * panel_df["quality"]
        + FACTOR_WEIGHTS["regime_fit"] * panel_df["regime_fit"]
    )
    return panel_df


def _ic_sweep_flat(
    close_panel: pd.DataFrame,
    volume_panel: pd.DataFrame,
    eval_dates: pd.DatetimeIndex,
) -> dict[str, list[float]]:
    """legacy flat ranking, every ticker against every other ticker each month."""
    factor_ic: dict[str, list[float]] = {f: [] for f in FACTORS}
    skipped = 0
    for asof in eval_dates:
        scores: dict[str, dict[str, float]] = {}
        forward: dict[str, float] = {}
        for t in close_panel.columns:
            s = close_panel[t].dropna()
            v = volume_panel[t].dropna() if t in volume_panel.columns else None
            m, q, r, rf, fr = _score_row(s, v, asof)
            if any(x is None for x in (m, q, r, rf, fr)):
                continue
            scores[t] = {"momentum": m, "quality": q, "risk_score": r, "regime_fit": rf}
            forward[t] = fr
        if len(scores) < 5:
            skipped += 1
            continue
        panel_df = _add_composite(pd.DataFrame(scores).T)
        ret_s = pd.Series(forward)
        for f in FACTORS:
            ic, _p = spearmanr(panel_df[f], ret_s.reindex(panel_df.index))
            if not np.isnan(ic):
                factor_ic[f].append(float(ic))
    factor_ic["_skipped"] = skipped  # type: ignore[assignment]
    return factor_ic


def _ic_sweep_per_class(
    close_panel: pd.DataFrame,
    volume_panel: pd.DataFrame,
    eval_dates: pd.DatetimeIndex,
    class_universes: dict[str, list[str]],
) -> dict[str, dict[str, list[float]]]:
    """peer-relative ranking, tickers ranked within each asset class."""
    per_class: dict[str, dict[str, list[float]]] = {
        c: {f: [] for f in FACTORS} for c in class_universes
    }
    # below 3 tickers there's nothing meaningful to rank
    MIN_TICKERS_FOR_IC = 3
    for asof in eval_dates:
        for class_name, class_tickers in class_universes.items():
            available = [t for t in class_tickers if t in close_panel.columns]
            if len(available) < MIN_TICKERS_FOR_IC:
                continue
            scores: dict[str, dict[str, float]] = {}
            forward: dict[str, float] = {}
            for t in available:
                s = close_panel[t].dropna()
                v = volume_panel[t].dropna() if t in volume_panel.columns else None
                m, q, r, rf, fr = _score_row(s, v, asof)
                if any(x is None for x in (m, q, r, rf, fr)):
                    continue
                scores[t] = {"momentum": m, "quality": q, "risk_score": r, "regime_fit": rf}
                forward[t] = fr
            if len(scores) < MIN_TICKERS_FOR_IC:
                continue
            panel_df = _add_composite(pd.DataFrame(scores).T)
            ret_s = pd.Series(forward)
            for f in FACTORS:
                ic, _p = spearmanr(panel_df[f], ret_s.reindex(panel_df.index))
                if not np.isnan(ic):
                    per_class[class_name][f].append(float(ic))
    return per_class


def _overall_from_per_class(
    per_class: dict[str, dict[str, list[float]]],
    class_universes: dict[str, list[str]],
    weight_by: str = "universe_size",
) -> dict[str, list[float]]:
    """collapse per-class IC into an overall, weighted by universe size."""
    out: dict[str, list[float]] = {}
    for f in FACTORS:
        weighted_pairs: list[tuple[float, float]] = []
        for class_name, series in per_class.items():
            if weight_by == "universe_size":
                w = float(len(class_universes.get(class_name, [])))
            else:
                w = 1.0
            for ic in series[f]:
                weighted_pairs.append((ic, w))
        if not weighted_pairs:
            out[f] = []
            continue
        ics = np.array([p[0] for p in weighted_pairs])
        ws = np.array([p[1] for p in weighted_pairs])
        ws = ws / ws.sum()
        out[f] = ics.tolist()
        out[f + "__weights"] = ws.tolist()
    return out


def _format_table(factor_ic: dict[str, list[float]], title: str) -> list[str]:
    out = [title, "-" * len(title)]
    out.append(f"{'Factor':>11} | {'IC Mean':>9} | {'IC Std':>8} | {'IC IR':>7} | {'N':>4} | Verdict")
    out.append("-" * 86)
    for f in FACTORS:
        ics = factor_ic.get(f, [])
        if not ics:
            out.append(f"{f:>11} |    n/a    |   n/a    |   n/a   |    0 | (no data)")
            continue
        m = float(np.mean(ics))
        std = float(np.std(ics))
        ir = m / std if std > 0 else 0.0
        out.append(
            f"{f:>11} | {m:>+9.4f} | {std:>8.4f} | {ir:>+7.3f} | "
            f"{len(ics):>4} | {_verdict(m, ir)}"
        )
    return out


def _format_per_class_table(
    per_class: dict[str, dict[str, list[float]]],
    class_universes: dict[str, list[str]],
    title: str,
) -> list[str]:
    """one row per class, with a reliability flag for small universes."""
    out = [title, "-" * len(title)]
    out.append(
        f"{'Class':>12} | {'Tickers':>7} | {'Reliable?':>9} | "
        f"{'Momentum':>9} | {'Quality':>8} | {'Risk':>8} | "
        f"{'Regime':>7} | {'Composite':>10} | {'N-months':>8}"
    )
    out.append("-" * 104)
    for class_name, series in per_class.items():
        n_tickers = len(class_universes.get(class_name, []))
        reliable = "YES" if n_tickers >= MIN_RELIABLE_UNIVERSE_SIZE else "no (<8)"

        def _ic(f: str) -> str:
            ics = series.get(f, [])
            if not ics:
                return "   n/a  "
            return f"{float(np.mean(ics)):+9.4f}"

        n_months = len(series.get("composite", []))
        out.append(
            f"{class_name:>12} | {n_tickers:>7} | {reliable:>9} | "
            f"{_ic('momentum'):>9} | {_ic('quality'):>8} | "
            f"{_ic('risk_score'):>8} | {_ic('regime_fit'):>7} | "
            f"{_ic('composite'):>10} | {n_months:>8}"
        )
    # final line with the size-weighted overall
    out.append("-" * 104)

    def _weighted_overall(f: str) -> float:
        pairs: list[tuple[float, float]] = []
        for class_name, series in per_class.items():
            w = float(len(class_universes.get(class_name, [])))
            for ic in series.get(f, []):
                pairs.append((ic, w))
        if not pairs:
            return float("nan")
        ics = np.array([p[0] for p in pairs])
        ws = np.array([p[1] for p in pairs])
        ws = ws / ws.sum()
        return float(np.sum(ics * ws))

    out.append(
        f"{'overall':>12} | {'---':>7} | {'size-wtd':>9} | "
        f"{_weighted_overall('momentum'):+9.4f} | "
        f"{_weighted_overall('quality'):+8.4f} | "
        f"{_weighted_overall('risk_score'):+8.4f} | "
        f"{_weighted_overall('regime_fit'):+7.4f} | "
        f"{_weighted_overall('composite'):+10.4f} | {'---':>8}"
    )
    return out


def main() -> None:
    print("=" * 104)
    print("Factor IC, per-class plus the legacy flat numbers")
    print("=" * 104)

    out_lines: list[str] = ["=" * 104,
                            "Factor IC, peer-relative validation",
                            "=" * 104, ""]

    # window A, 2014 to 2024, includes crypto
    print("\n[Window A] 2014-10 -> 2024-11 (includes crypto)")
    universe_a = _flatten_universe(exclude_crypto=False)
    class_univ_a = _class_universes(exclude_crypto=False)
    print(f"  Flat universe: {len(universe_a)} tickers | "
          f"Per-class: " + ", ".join(f"{c}={len(v)}" for c, v in class_univ_a.items()))
    close_a, volume_a = _build_monthly_panel("2013-01-01", "2024-12-31", universe_a)
    print(f"  Panel: close {close_a.shape}, volume {volume_a.shape}")
    dates_a = pd.date_range("2014-10-31", "2024-11-30", freq="ME")
    ic_a_flat = _ic_sweep_flat(close_a, volume_a, dates_a)
    ic_a_class = _ic_sweep_per_class(close_a, volume_a, dates_a, class_univ_a)
    print(f"  Flat: skipped {ic_a_flat.get('_skipped', 0)} of {len(dates_a)} dates")

    # window B, 2000 to 2024, no crypto so we can start earlier
    print("\n[Window B] 2000-01 -> 2024-11 (crypto excluded)")
    universe_b = _flatten_universe(exclude_crypto=True)
    class_univ_b = _class_universes(exclude_crypto=True)
    print(f"  Flat universe: {len(universe_b)} tickers | "
          f"Per-class: " + ", ".join(f"{c}={len(v)}" for c, v in class_univ_b.items()))
    close_b, volume_b = _build_monthly_panel("1999-01-01", "2024-12-31", universe_b)
    print(f"  Panel: close {close_b.shape}, volume {volume_b.shape}")
    dates_b = pd.date_range("2000-01-31", "2024-11-30", freq="ME")
    ic_b_flat = _ic_sweep_flat(close_b, volume_b, dates_b)
    ic_b_class = _ic_sweep_per_class(close_b, volume_b, dates_b, class_univ_b)
    print(f"  Flat: skipped {ic_b_flat.get('_skipped', 0)} of {len(dates_b)} dates")

    print()
    for tbl in (
        _format_per_class_table(
            ic_a_class, class_univ_a,
            "WINDOW A (2014-10..2024-11, with crypto) -- PEER-RELATIVE IC",
        ),
        [""],
        _format_table(ic_a_flat, "WINDOW A -- FLAT (legacy) IC"),
        [""],
        _format_per_class_table(
            ic_b_class, class_univ_b,
            "WINDOW B (2000-01..2024-11, crypto excluded) -- PEER-RELATIVE IC",
        ),
        [""],
        _format_table(ic_b_flat, "WINDOW B -- FLAT (legacy) IC"),
        [""],
    ):
        for line in tbl:
            print(line)
            out_lines.append(line)

    # compare the flat composite to the peer-relative one
    def _flat_mean(icdict: dict, f: str) -> float:
        return float(np.mean(icdict[f])) if icdict.get(f) else 0.0

    def _pr_size_wtd(per_class: dict, class_universes: dict, f: str) -> float:
        pairs: list[tuple[float, float]] = []
        for cname, series in per_class.items():
            w = float(len(class_universes.get(cname, [])))
            for ic in series.get(f, []):
                pairs.append((ic, w))
        if not pairs:
            return 0.0
        ics = np.array([p[0] for p in pairs])
        ws = np.array([p[1] for p in pairs])
        ws = ws / ws.sum()
        return float(np.sum(ics * ws))

    out_lines.append("COMPOSITE IC, flat vs peer-relative (size-weighted)")
    out_lines.append("-" * 80)
    out_lines.append(f"{'Window':>8} | {'Flat composite':>17} | "
                     f"{'Peer-relative comp.':>21} | {'Delta':>8}")
    out_lines.append("-" * 80)
    a_flat = _flat_mean(ic_a_flat, "composite")
    a_pr = _pr_size_wtd(ic_a_class, class_univ_a, "composite")
    b_flat = _flat_mean(ic_b_flat, "composite")
    b_pr = _pr_size_wtd(ic_b_class, class_univ_b, "composite")
    out_lines.append(f"{'A (10y)':>8} | {a_flat:>+17.4f} | {a_pr:>+21.4f} | {a_pr - a_flat:>+8.4f}")
    out_lines.append(f"{'B (25y)':>8} | {b_flat:>+17.4f} | {b_pr:>+21.4f} | {b_pr - b_flat:>+8.4f}")
    out_lines.append("")

    out_lines.append("Notes:")
    out_lines.append("  - peer-relative ranks tickers within each class, like the")
    out_lines.append("    production system does")
    out_lines.append("  - classes with under 8 tickers are flagged as unreliable")
    out_lines.append("  - risk score is reported per-factor but no longer in the composite")
    out_lines.append("")

    # save to disk
    out_path = os.path.join(
        os.path.dirname(__file__), "validate_factors_extended_results.txt"
    )
    for line in out_lines:
        print(line)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out_lines))
    print(f"\nSaved to {out_path}")


if __name__ == "__main__":
    main()
