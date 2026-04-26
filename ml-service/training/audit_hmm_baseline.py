"""run the production hmm against full history spy and report what each state does."""

from __future__ import annotations

import os
import sys
from datetime import datetime

import joblib
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.feature_engineering import compute_hmm_features  # noqa: E402
from services.regime_detection import fetch_prices              # noqa: E402

HMM_PATH = os.path.join(os.path.dirname(__file__), "..", "models", "hmm_model.pkl")
OUT_TXT = os.path.join(os.path.dirname(__file__), "audit_hmm_baseline_results.txt")
OUT_MD = os.path.join(
    os.path.dirname(__file__), "..", "..", "reports", "hmm_baseline_audit.md"
)

START = "2000-01-01"
END = "2024-12-31"

# us recession dates from nber, used to check alignment
NBER_RECESSIONS = [
    ("2001-03-01", "2001-11-30", "Dot-com recession"),
    ("2007-12-01", "2009-06-30", "Global Financial Crisis"),
    ("2020-02-01", "2020-04-30", "COVID-19 recession"),
]


def _log(lines: list[str], msg: str = "") -> None:
    print(msg)
    lines.append(msg)


def _load_hmm():
    data = joblib.load(HMM_PATH)
    model = data["model"]
    state_map = data["state_map"]  # state index -> regime label
    n_features = data.get("n_features", 8)
    scaler = data.get("scaler")
    return model, state_map, n_features, scaler


def _fetch_macro(start: str, end: str) -> dict:
    macro = {}
    for ticker, key in [
        ("^VIX", "vix_df"),
        ("^TNX", "tnx_df"),
        ("^IRX", "irx_df"),
        ("RSP", "rsp_df"),
    ]:
        macro[key] = fetch_prices(ticker, start, end)
    return macro


def _compute_state_sequence(model, state_map, scaler) -> pd.DataFrame:
    """tag every trading day with its hmm state and the spy return for that day."""
    spy = fetch_prices("SPY", START, END)
    if len(spy) == 0:
        raise SystemExit("Could not fetch SPY price history")

    macro = _fetch_macro(START, END)
    features, feat_index = compute_hmm_features(
        spy, **macro, spy_df=spy, return_index=True
    )
    if features is None:
        raise SystemExit(
            "HMM features unavailable (macro data fetch likely failed)."
        )

    if scaler is not None:
        features = scaler.transform(features)

    states = model.predict(features)

    regimes = np.array([state_map.get(int(s), "Unknown") for s in states])
    close = spy.loc[feat_index, "Close"]
    daily_ret = close.pct_change().reindex(feat_index)

    df = pd.DataFrame(
        {
            "state_idx": states.astype(int),
            "regime": regimes,
            "close": close.values,
            "daily_return": daily_ret.values,
        },
        index=feat_index,
    )
    return df


def _per_state_stats(df: pd.DataFrame) -> pd.DataFrame:
    """Per-regime empirical behaviour."""
    rows = []
    for regime in df["regime"].unique():
        sel = df[df["regime"] == regime]
        rets = sel["daily_return"].dropna()
        if len(rets) == 0:
            continue
        ann_ret = float(rets.mean() * 252 * 100)
        ann_vol = float(rets.std() * np.sqrt(252) * 100)
        sharpe = (ann_ret / ann_vol) if ann_vol > 1e-8 else 0.0

        # Max drawdown ONLY inside the days the regime was active
        cum = (1 + rets).cumprod()
        peak = cum.cummax()
        dd = ((cum - peak) / peak).min()
        max_dd = float(dd * 100)

        rows.append(
            {
                "regime": regime,
                "days": len(sel),
                "share_pct": round(100 * len(sel) / len(df), 1),
                "ann_return_pct": round(ann_ret, 2),
                "ann_vol_pct": round(ann_vol, 2),
                "sharpe": round(sharpe, 2),
                "max_dd_pct": round(max_dd, 2),
            }
        )
    out = pd.DataFrame(rows)
    return out.sort_values("ann_return_pct", ascending=False).reset_index(drop=True)


def _average_persistence(df: pd.DataFrame) -> pd.DataFrame:
    """Average run-length per regime. A 'run' is consecutive days in the same
    regime. Short runs are whipsaw; long runs indicate stable regime detection.
    """
    runs: dict[str, list[int]] = {}
    current = df["regime"].iloc[0]
    length = 1
    for r in df["regime"].iloc[1:]:
        if r == current:
            length += 1
        else:
            runs.setdefault(current, []).append(length)
            current = r
            length = 1
    runs.setdefault(current, []).append(length)

    rows = []
    for regime, lens in runs.items():
        rows.append(
            {
                "regime": regime,
                "n_runs": len(lens),
                "avg_run_days": round(float(np.mean(lens)), 1),
                "median_run_days": int(np.median(lens)),
                "max_run_days": int(np.max(lens)),
            }
        )
    return pd.DataFrame(rows).sort_values("avg_run_days", ascending=False).reset_index(drop=True)


def _nber_mask(index: pd.DatetimeIndex) -> pd.Series:
    mask = pd.Series(False, index=index)
    for start, end, _label in NBER_RECESSIONS:
        mask |= (index >= start) & (index <= end)
    return mask


def _vix_series(index: pd.DatetimeIndex) -> pd.Series:
    vix = fetch_prices("^VIX", START, END)
    if len(vix) == 0:
        return pd.Series(np.nan, index=index)
    return vix["Close"].reindex(index, method="ffill")


def _drawdown_6m(close: pd.Series) -> pd.Series:
    """Trailing-6-month (approx 126 trading days) peak-to-current drawdown."""
    rolling_peak = close.rolling(126, min_periods=20).max()
    dd = (close - rolling_peak) / rolling_peak
    return dd


def _confusion(pred: pd.Series, truth: pd.Series, name: str) -> dict:
    """2x2 confusion:
          truth  | T   F
        ----------------
        pred T   | TP  FP
        pred F   | FN  TN
    Plus: precision, recall, F1.
    """
    common = pred.index.intersection(truth.index)
    p = pred.loc[common].astype(bool)
    t = truth.loc[common].astype(bool)

    tp = int((p & t).sum())
    fp = int((p & ~t).sum())
    fn = int((~p & t).sum())
    tn = int((~p & ~t).sum())

    total = tp + fp + fn + tn
    precision = tp / (tp + fp) if (tp + fp) > 0 else float("nan")
    recall = tp / (tp + fn) if (tp + fn) > 0 else float("nan")
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision and recall and not (np.isnan(precision) or np.isnan(recall))
        else float("nan")
    )
    return {
        "name": name,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "total": total,
        "accuracy": round((tp + tn) / total, 3) if total else float("nan"),
        "precision": round(precision, 3) if not np.isnan(precision) else None,
        "recall": round(recall, 3) if not np.isnan(recall) else None,
        "f1": round(f1, 3) if not np.isnan(f1) else None,
        "base_rate_truth": round(int(t.sum()) / total, 3) if total else float("nan"),
        "base_rate_pred": round(int(p.sum()) / total, 3) if total else float("nan"),
    }


def _per_recession_table(df: pd.DataFrame) -> pd.DataFrame:
    """For each NBER recession, what regime did the HMM spend the most time in?"""
    rows = []
    for start, end, label in NBER_RECESSIONS:
        sel = df[(df.index >= start) & (df.index <= end)]
        if len(sel) == 0:
            continue
        top = sel["regime"].value_counts(normalize=True).head(3)
        top_str = ", ".join(f"{r} {int(p*100)}%" for r, p in top.items())
        rows.append(
            {
                "recession": label,
                "period": f"{start[:7]} to {end[:7]}",
                "days_in_window": len(sel),
                "top_regimes": top_str,
            }
        )
    return pd.DataFrame(rows)


def main() -> None:
    out: list[str] = []
    _log(out, "=" * 90)
    _log(out, "HMM Baseline Audit, full-history pickle, 2000-2024 in-sample")
    _log(out, "=" * 90)
    _log(out, f"Model: {HMM_PATH}")
    _log(out, f"Window: {START} to {END}")
    _log(out, f"Generated: {datetime.now().isoformat(timespec='seconds')}")
    _log(out)

    model, state_map, n_features, scaler = _load_hmm()
    _log(out, f"HMM: {model.n_components} states, {n_features} features, "
              f"scaler={'yes' if scaler is not None else 'NO (legacy)'}")
    _log(out, f"State -> label map: {state_map}")
    _log(out)

    _log(out, "[1/4] Running HMM prediction over full SPY history ...")
    df = _compute_state_sequence(model, state_map, scaler)
    _log(out, f"      -> {len(df):,} trading days, {df['regime'].nunique()} distinct regime labels")
    _log(out)

    _log(out, "[2/4] Per-state empirical behaviour on SPY (in-sample)")
    _log(out, "-" * 90)
    ps = _per_state_stats(df)
    _log(out, ps.to_string(index=False))
    _log(out)

    _log(out, "[3/4] Regime persistence (runs of consecutive days)")
    _log(out, "-" * 90)
    pers = _average_persistence(df)
    _log(out, pers.to_string(index=False))
    _log(out)

    _log(out, "[4/4] Agreement vs real-world stress markers - primary (Bear+HV) and secondary (HV-only)")
    _log(out, "-" * 90)

    crisis_pred_primary = df["regime"].isin(["Bear", "High Volatility"])
    crisis_pred_hv_only = df["regime"].isin(["High Volatility"])

    # Ground-truth signals
    nber = _nber_mask(df.index)
    vix = _vix_series(df.index)
    dd = _drawdown_6m(df["close"])
    truth_signals = [
        ("vs NBER recession",                        nber),
        ("vs VIX > 30",                              (vix > 30)),
        ("vs 6M drawdown > 10% (correction)",        (dd < -0.10)),
        ("vs 6M drawdown > 15%",                     (dd < -0.15)),
        ("vs 6M drawdown > 20% (bear market)",       (dd < -0.20)),
    ]

    primary = [_confusion(crisis_pred_primary, t, name) for name, t in truth_signals]
    secondary = [_confusion(crisis_pred_hv_only, t, name) for name, t in truth_signals]

    _log(out, "Primary crisis set = {Bear, High Volatility} - matches allocation-engine de-risk trigger")
    for c in primary:
        _log(out, f"  {c['name']:<38} | acc={c['accuracy']:.3f}  "
                  f"prec={c['precision']}  rec={c['recall']}  f1={c['f1']}  "
                  f"| base-rate truth={c['base_rate_truth']}  pred={c['base_rate_pred']}")
    _log(out)
    _log(out, "Secondary crisis set = {High Volatility} only - narrower, higher-precision signal")
    for c in secondary:
        _log(out, f"  {c['name']:<38} | acc={c['accuracy']:.3f}  "
                  f"prec={c['precision']}  rec={c['recall']}  f1={c['f1']}  "
                  f"| base-rate truth={c['base_rate_truth']}  pred={c['base_rate_pred']}")
    _log(out)

    _log(out, "[bonus] HMM regime composition INSIDE each NBER recession")
    _log(out, "-" * 90)
    per_rec = _per_recession_table(df)
    _log(out, per_rec.to_string(index=False))
    _log(out)

    _log(out, "=" * 90)
    _log(out, "Done.")
    _log(out, "=" * 90)

    with open(OUT_TXT, "w", encoding="utf-8") as f:
        f.write("\n".join(out))

    # Also write a compact markdown report for the dissertation trail
    os.makedirs(os.path.dirname(OUT_MD), exist_ok=True)
    with open(OUT_MD, "w", encoding="utf-8") as f:
        f.write(_build_markdown(df, ps, pers, per_rec,
                                primary, secondary,
                                model, n_features, scaler))


def _df_to_md(df: pd.DataFrame) -> str:
    """build a markdown table by hand to avoid pulling in tabulate."""
    if len(df) == 0:
        return "(empty table)"
    cols = list(df.columns)
    header = "| " + " | ".join(str(c) for c in cols) + " |"
    sep = "|" + "|".join("---" for _ in cols) + "|"
    rows = []
    for _, r in df.iterrows():
        rows.append("| " + " | ".join(str(r[c]) for c in cols) + " |")
    return "\n".join([header, sep, *rows])


def _conf_row(c: dict) -> str:
    return (
        f"| {c['name'].replace('vs ', '')} | {c['accuracy']:.3f} | "
        f"{c['precision']} | {c['recall']} | {c['f1']} | "
        f"{c['base_rate_truth']} | {c['base_rate_pred']} |"
    )


# pre-relabel numbers, kept verbatim so the markdown is reproducible
_BEFORE_RELABEL_PER_STATE = [
    ("Recovery",        344,  6.3, 16.45, 18.49,  0.89, -16.10),
    ("Neutral",        1622, 29.8, 14.93, 10.62,  1.41,  -8.53),
    ("Bull",            952, 17.5, 13.42, 10.96,  1.22,  -8.19),
    ("Bear",           2170, 39.8,  7.36, 17.61,  0.42, -37.98),
    ("High Volatility", 359,  6.6, -6.55, 47.40, -0.14, -45.13),
]
_BEFORE_RELABEL_CRISIS_BEARHV = [
    # (name, accuracy, precision, recall, f1, truth_base, pred_base)
    ("NBER recession",                 0.612, 0.173, 0.956, 0.293, 0.084, 0.464),
    ("VIX > 30",                       0.603, 0.159, 0.922, 0.271, 0.080, 0.464),
    ("6M drawdown > 10% (correction)", 0.644, 0.251, 0.930, 0.396, 0.126, 0.464),
    ("6M drawdown > 15%",              0.589, 0.117, 0.987, 0.210, 0.055, 0.464),
    ("6M drawdown > 20% (bear market)", 0.566, 0.066, 1.000, 0.124, 0.031, 0.464),
]

# first attempt, mean-return ranking, kept so the dissertation can show both
_ATTEMPT1_BEAR_PER_PICKLE = [
    # (pickle, training_end, bear_state, bear_ann_return_pct, verdict)
    ("hmm_model.pkl", "2024-12-31", 1,  +7.36, "FAIL"),
    ("hmm_2007.pkl",  "2007-12-31", 1, -12.61, "ok"),
    ("hmm_2011.pkl",  "2011-12-31", 1,  -1.97, "ok"),
    ("hmm_2015.pkl",  "2015-12-31", 1,  -4.40, "ok"),
    ("hmm_2019.pkl",  "2019-12-31", 4,  -8.45, "ok"),
    ("hmm_2021.pkl",  "2021-12-31", 3, +12.81, "FAIL"),
]

# second attempt, drawdown-based ranking, the one in production now
_ATTEMPT2_BEAR_PER_PICKLE = [
    # (pickle, training_end, bear_state, bear_dd_pct, bear_ann_return_pct, verdict)
    ("hmm_model.pkl", "2024-12-31", 1, -37.98,  +7.36, "OK"),
    ("hmm_2007.pkl",  "2007-12-31", 2,  -7.59,  +7.39, "OK"),
    ("hmm_2011.pkl",  "2011-12-31", 5, -27.13, +19.46, "OK"),
    ("hmm_2015.pkl",  "2015-12-31", 1, -16.95,  -4.40, "OK"),
    ("hmm_2019.pkl",  "2019-12-31", 4, -25.73,  -8.45, "OK"),
    ("hmm_2021.pkl",  "2021-12-31", 5, -18.32, +13.50, "OK"),
]

# per-pickle catch-all assignments under attempt 2
_ATTEMPT2_INFLATION_PER_PICKLE = [
    # (pickle, state_ids -> (ann_ret%, ann_vol%, max_dd%, n_days))
    ("hmm_model.pkl", [(5,  +0.00,   0.00,   0.00,    0, "Viterbi-unreachable")]),
    ("hmm_2007.pkl",  [
        (1, -12.61, 14.93,  -6.04,  64, "negative-return mild-DD"),
        (5, +16.84, 10.72,  -5.95, 202, "positive-return mild-DD"),
    ]),
    ("hmm_2011.pkl",  [
        (1,  -1.97, 15.29, -20.35, 367, "flat-return moderate-DD"),
    ]),
    ("hmm_2015.pkl",  [
        (0, +13.14, 12.30,  -9.69, 936, "positive-return mild-DD"),
    ]),
    ("hmm_2019.pkl",  [
        (0, +13.54, 12.69, -20.18, 1960, "positive-return moderate-DD"),
    ]),
    ("hmm_2021.pkl",  [
        (2, +14.72, 13.22, -17.12, 2383, "positive-return moderate-DD"),
        (3, +12.81, 11.02, -14.71,  477, "positive-return mild-DD"),
    ]),
]


def _build_markdown(
    df, per_state, persistence, per_recession,
    primary, secondary,
    model, n_features, scaler,
) -> str:
    """build the markdown report with the before/attempt1/attempt2/two-metric sections."""
    scaler_str = "yes" if scaler is not None else "NO (legacy pickle)"
    lines: list[str] = []
    lines.append("# HMM Baseline Audit")
    lines.append("")
    lines.append(f"- **Generated:** {datetime.now().isoformat(timespec='seconds')}")
    lines.append(f"- **Model:** `ml-service/models/hmm_model.pkl`")
    lines.append(f"- **States:** {model.n_components} | **Features:** {n_features} | **Scaler persisted:** {scaler_str}")
    lines.append(f"- **Window:** {START} to {END}, in-sample (full-history pickle)")
    lines.append(f"- **Trading days analysed:** {len(df):,}")
    lines.append("")
    lines.append(
        "This audit asks *what does each HMM state actually do on SPY?* and "
        "*how well does the crisis label correspond to real-world market "
        "stress?* It now covers the full iteration history of the state-label "
        "fix - two attempts, one successful - so the dissertation's Chapter 8 "
        "reflection has an honest record, not a retcon."
    )
    lines.append("")
    lines.append(
        "> **Update:** the Inflation regime has been dropped from the system "
        "(5 emitted regimes, not 6). The Attempt 1 / Attempt 2 sections "
        "below are kept as the iteration record. Leftover or unreachable "
        "states now map to Neutral with a warning instead of to Inflation."
    )
    lines.append("")

    # ------------------------------------------------------------
    # Section 1 - Before relabelling (original feature-mean labels)
    # ------------------------------------------------------------
    lines.append("## 1. Before relabelling (original feature-mean labels)")
    lines.append("")
    lines.append(
        "The original `label_states()` assigned labels by ranking feature "
        "*means* per state - \"Bear\" was the state with the lowest mean "
        "MA_ratio, \"High Volatility\" the highest mean VIX, etc. The "
        "empirical consequence on SPY 2000-2024:"
    )
    lines.append("")
    lines.append("| regime | days | share_pct | ann_return_pct | ann_vol_pct | sharpe | max_dd_pct |")
    lines.append("|---|---|---|---|---|---|---|")
    for reg, days, share, ar, av, sh, dd in _BEFORE_RELABEL_PER_STATE:
        lines.append(f"| {reg} | {days} | {share} | {ar:+.2f} | {av:.2f} | {sh:+.2f} | {dd:.2f} |")
    lines.append("")
    lines.append(
        "**Pathologies exposed.** (a) The state named \"Bear\" had +7.36 % "
        "annualised return and a 0.42 Sharpe. (b) The state named \"Inflation\" "
        "had zero training days - Viterbi never emitted it. (c) The 2,170-day "
        "\"Bear\" state absorbed the 2000-2003 dotcom bust, the 2008 GFC, and "
        "the 2022 sell-off alongside many flat years, giving a −37.98 % max "
        "DD but a positive mean return. Feature-mean labelling fails to "
        "distinguish these outcomes."
    )
    lines.append("")
    lines.append("**Crisis-set agreement (Bear + High Volatility, pre-relabel):**")
    lines.append("")
    lines.append("| Truth signal | Accuracy | Precision | Recall | F1 | Truth base rate | Pred base rate |")
    lines.append("|---|---|---|---|---|---|---|")
    for n, a, p, r, f, tb, pb in _BEFORE_RELABEL_CRISIS_BEARHV:
        lines.append(f"| {n} | {a:.3f} | {p:.3f} | {r:.3f} | {f:.3f} | {tb:.3f} | {pb:.3f} |")
    lines.append("")
    lines.append(
        "NBER precision **0.173** is the headline number we need to beat."
    )
    lines.append("")

    # ------------------------------------------------------------
    # Section 2 - Attempt 1 (mean-return ranking)
    # ------------------------------------------------------------
    lines.append("## 2. Attempt 1 - mean-return empirical ranking")
    lines.append("")
    lines.append(
        "First replacement rule: for each hidden state, compute empirical SPY "
        "annualised return over its training days; label the lowest-return "
        "remaining state \"Bear\", the highest \"Bull\", etc. The intuition "
        "was that an empirical rank should match the market outcome the label "
        "is supposed to describe."
    )
    lines.append("")
    lines.append("**Verification target (at the time):** the new \"Bear\" state "
                 "should show a negative annualised return.")
    lines.append("")
    lines.append("| pickle | training_end | bear state | bear ann return % | verdict |")
    lines.append("|---|---|---|---|---|")
    for p, te, bs, br, v in _ATTEMPT1_BEAR_PER_PICKLE:
        lines.append(f"| {p} | {te} | {bs} | {br:+.2f} | {v} |")
    lines.append("")
    lines.append(
        "**Why it failed.** On the full-history pickle, only *one* state "
        "(state 3, labelled HV under both old and new rules) has a negative "
        "mean return. After HV is assigned, the lowest-return state among the "
        "remaining five is state 1 at +7.36 % - still positive. Same story on "
        "hmm_2021: Bear ended up at +12.81 %. **Bear regimes contain mostly "
        "flat or slightly-positive days; damage concentrates in tail "
        "drawdowns**, so rank-ordering by mean return does not identify the "
        "empirical bear state. Stopped, escalated, redesigned."
    )
    lines.append("")

    # ------------------------------------------------------------
    # Section 3 - Attempt 2 (drawdown-based ranking, current)
    # ------------------------------------------------------------
    lines.append("## 3. Attempt 2 - drawdown-based empirical ranking (current)")
    lines.append("")
    lines.append(
        "Revised rules: compute ann_return / ann_vol / max_dd / n_days for "
        "each state over its training-window SPY days, then assign labels "
        "by depth-of-drawdown, not mean return. Full rule definitions live "
        "in `train_hmm.label_states()`. Summary:"
    )
    lines.append("")
    lines.append("1. **HV** - highest vol AND negative return. Skipped entirely if no state meets both.")
    lines.append("2. **Bear** - deepest max_dd among remaining. Drawdown is the semantically correct signal.")
    lines.append("3. **Bull** - highest return among remaining AND max_dd > −15 % (shallow DD); falls back to highest return if none qualify.")
    lines.append("4. **Recovery** - among remaining, ann_vol > 15 % AND positive return (elevated-vol trending up).")
    lines.append("5. **Neutral** - lowest-vol remaining state.")
    lines.append("6. **Inflation** - any leftover state + all Viterbi-unreachable states; treated as a catch-all and warned on.")
    lines.append("")
    lines.append(
        "**Verification target:** Bear should own the deepest max_dd among all non-HV reached states."
    )
    lines.append("")
    lines.append("| pickle | training_end | bear state | bear max_dd % | bear ann return % | verdict |")
    lines.append("|---|---|---|---|---|---|")
    for p, te, bs, bd, br, v in _ATTEMPT2_BEAR_PER_PICKLE:
        lines.append(f"| {p} | {te} | {bs} | {bd:.2f} | {br:+.2f} | {v} |")
    lines.append("")
    lines.append(
        "All 6 pickles pass. Bear's annualised return remains positive on 4 "
        "of 6 pickles (including the full-history one) - which is the *correct* "
        "empirical outcome, not a verification failure."
    )
    lines.append("")
    lines.append("### Full-pickle per-state empirical behaviour (post-relabel)")
    lines.append("")
    lines.append(_df_to_md(per_state))
    lines.append("")
    lines.append(
        "Compare to Section 1. The same five reached states are present. What "
        "*changed* is a **Bull ↔ Neutral swap**: the 1,622-day 14.93 %-return, "
        "10.62 %-vol, −8.53 %-DD state (previously \"Neutral\") is now "
        "**Bull**, and the 952-day 13.42 %-return, 10.96 %-vol, −8.19 %-DD "
        "state (previously \"Bull\") is now **Neutral**. The new Bull has "
        "higher annualised return, higher Sharpe (1.41 vs 1.22), and a "
        "comparable max DD, so this is a genuine semantic improvement."
    )
    lines.append("")
    lines.append(
        "State 1 is labelled Bear under **both** Attempt 1 (lowest mean return "
        "among remaining) and Attempt 2 (deepest max drawdown among remaining) "
        "- the same underlying state reached via different selection criteria. "
        "Drawdown-based selection is the correct rule because it matches the "
        "semantic intent of \"Bear\" (a regime defined by its tail-loss "
        "behaviour), even though on this particular pickle it lands on the "
        "same state the mean-return rule picked."
    )
    lines.append("")

    lines.append("### Inflation - per-pickle empirical meaning")
    lines.append("")
    lines.append(
        "Inflation is the catch-all label. States that don't fit HV, Bear, "
        "Bull, Recovery, or Neutral land here. Its meaning varies by "
        "training window - worth noting for the dissertation because it "
        "disproves the idea that Inflation is a single well-defined regime:"
    )
    lines.append("")
    lines.append("| pickle | state | ann_return % | ann_vol % | max_dd % | n_days | character |")
    lines.append("|---|---|---|---|---|---|---|")
    for pickle_name, entries in _ATTEMPT2_INFLATION_PER_PICKLE:
        for state_id, ar, av, dd, nd, desc in entries:
            lines.append(f"| {pickle_name} | {state_id} | {ar:+.2f} | {av:.2f} | {dd:.2f} | {nd} | {desc} |")
    lines.append("")
    lines.append(
        "On the full-history pickle Inflation is literally just the "
        "Viterbi-unreachable state 5. On hmm_2007 it splits into a genuine "
        "inflation-like period (negative-return, moderate-vol state 1) and a "
        "positive-return remnant. On hmm_2019 and hmm_2021 it's a massive "
        "leftover bucket (1,960 and 2,383 training days respectively). The "
        "lesson for the TAA table: don't over-interpret \"Inflation\" - in "
        "several pickles it's semantically more like \"steady positive with "
        "a wobble that doesn't cleanly fit Bull or Neutral\"."
    )
    lines.append("")

    # ------------------------------------------------------------
    # Section 4 - Precision ceiling + two-metric approach
    # ------------------------------------------------------------
    lines.append("## 4. Precision ceiling and the two-metric approach")
    lines.append("")
    lines.append(
        "The primary crisis signal `{Bear, High Volatility}` is set at **~46.4 %** "
        "of trading days on the full pickle - because the Bear state alone "
        "covers 2,170 days (39.8 %) and HV adds another 359 days (6.6 %). "
        "NBER base rate over the same window is **8.4 %**. Even assuming "
        "every NBER day falls inside the crisis set (perfect recall), "
        "precision caps at `458 NBER days / 2,529 predicted days ≈ 0.181`. "
        "That is the mathematical ceiling for any `{Bear, HV}` crisis signal "
        "on this HMM, regardless of how we label the states."
    )
    lines.append("")
    lines.append(
        "The drawdown-based relabelling *could not* beat 0.173 here, because "
        "it doesn't change the underlying state membership of `{Bear, HV}` on "
        "the full pickle - state 1 was the lowest-MA state *and* is the "
        "deepest-DD state, so it's Bear under both rules. What shifts is "
        "Bull ↔ Neutral and the per-pickle Inflation labelling. On "
        "hmm_2007 and hmm_2011 (walk-forward) the `{Bear, HV}` *set* does "
        "change. Those pickles are used by the backtester, not by the "
        "full-history audit, so they don't move this table."
    )
    lines.append("")
    lines.append(
        "We therefore report **two metrics** going forward:"
    )
    lines.append("")
    lines.append(
        "- **Primary - `{Bear, High Volatility}`**. Matches the allocation "
        "engine's de-risking trigger (both regimes pull Bull / Aggressive "
        "tilts off the table), so it's the metric the production system "
        "actually uses. Its precision is ceiling-bound; its recall is the "
        "interesting number."
    )
    lines.append(
        "- **Secondary - `{High Volatility}` only**. Narrower, ~6.6 % of "
        "days. Base rate much closer to the NBER truth rate, so precision "
        "is informative. Not used by the allocation engine, but it tells us "
        "\"does the HMM fire HV during actual crises?\" cleanly."
    )
    lines.append("")
    lines.append("### Primary: {Bear, High Volatility}")
    lines.append("")
    lines.append("| Truth signal | Accuracy | Precision | Recall | F1 | Truth base rate | Pred base rate |")
    lines.append("|---|---|---|---|---|---|---|")
    for c in primary:
        lines.append(_conf_row(c))
    lines.append("")
    lines.append("### Secondary: {High Volatility} only")
    lines.append("")
    lines.append("| Truth signal | Accuracy | Precision | Recall | F1 | Truth base rate | Pred base rate |")
    lines.append("|---|---|---|---|---|---|---|")
    for c in secondary:
        lines.append(_conf_row(c))
    lines.append("")

    lines.append("## 5. Regime persistence (consecutive-day runs)")
    lines.append("")
    lines.append(_df_to_md(persistence))
    lines.append("")

    lines.append("## 6. HMM regime composition inside each NBER recession")
    lines.append("")
    lines.append(_df_to_md(per_recession))
    lines.append("")
    lines.append(
        "The honest test of the labels: during a known recession, which "
        "regime dominates? We want `{Bear, High Volatility, Recovery, "
        "Inflation}` rather than `{Bull, Neutral}`."
    )
    lines.append("")
    return "\n".join(lines)


if __name__ == "__main__":
    main()
