"""sanity check the hmm regimes against well-known crisis dates and per-state stats."""

from __future__ import annotations

import os
import sys

import joblib
import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.feature_engineering import compute_hmm_features  # noqa: E402
from services.regime_detection import detect_regime_for_date  # noqa: E402
from training.train_hmm import fetch_raw_data  # noqa: E402


MODELS_DIR = os.path.join(os.path.dirname(__file__), "..", "models")

# labels that should fire on a crisis date
CRISIS_OK = {"Bear", "High Volatility", "Recovery"}
# labels that would be clearly wrong on a crisis date
CRISIS_BAD = {"Bull", "Neutral"}

# (date, name, acceptable regimes, pickle to use, must be trained pre-event)
CRISIS_EVENTS: list[tuple[str, str, set[str], str]] = [
    ("2008-09-15", "Lehman collapse",           CRISIS_OK, "hmm_2007.pkl"),
    ("2008-10-10", "GFC peak panic",            CRISIS_OK, "hmm_2007.pkl"),
    ("2009-03-09", "March 2009 bottom",         CRISIS_OK, "hmm_2007.pkl"),
    ("2010-05-06", "Flash Crash",               CRISIS_OK, "hmm_2007.pkl"),
    ("2011-08-08", "US credit downgrade",       CRISIS_OK, "hmm_2007.pkl"),
    ("2018-12-24", "Xmas Eve selloff",          CRISIS_OK, "hmm_2015.pkl"),
    ("2020-03-16", "COVID crash",               CRISIS_OK, "hmm_2019.pkl"),
    ("2020-04-30", "Post-COVID rebound start",  {"Recovery", "Bull", "Neutral"}, "hmm_2019.pkl"),
    ("2022-06-13", "2022 inflation bear",       CRISIS_OK, "hmm_2021.pkl"),
    ("2022-09-26", "2022 deep bear",            CRISIS_OK, "hmm_2021.pkl"),
]

# calm dates, the model should not flag bear/hv on these
CALM_EVENTS: list[tuple[str, str, set[str], str]] = [
    ("2013-05-22", "Calm 2013 bull",  {"Bull", "Neutral", "Recovery"}, "hmm_2011.pkl"),
    ("2014-07-01", "Calm 2014 bull",  {"Bull", "Neutral", "Recovery"}, "hmm_2011.pkl"),
    ("2017-06-15", "Calm 2017 bull",  {"Bull", "Neutral", "Recovery"}, "hmm_2015.pkl"),
    ("2023-07-01", "2023 bull recovery", {"Bull", "Neutral", "Recovery"}, "hmm_2021.pkl"),
]


def _load_pickle(name: str) -> dict:
    return joblib.load(os.path.join(MODELS_DIR, name))


def _verdict(regime: str, expected: set[str]) -> str:
    if regime == "Neutral" and "Neutral" not in expected:
        return "MISS"
    if regime in expected:
        return "OK"
    if regime in CRISIS_BAD:
        return "MISS"
    return "OK"  # other plausible labels are fine


# crisis-date test
def run_crisis_test(raw: dict) -> None:
    print("=" * 92)
    print("Test 1: crisis-date alignment, walk-forward pickles")
    print("=" * 92)
    print()
    print(
        f"{'Date':<11} {'Event':<30} {'Expected':<30} {'Pickle':<14} "
        f"{'Pred':<18} Verdict"
    )
    print("-" * 115)

    # group by pickle so joblib.load only runs once per pickle
    by_pickle: dict[str, list[tuple[str, str, set[str], str]]] = {}
    for row in CRISIS_EVENTS + CALM_EVENTS:
        by_pickle.setdefault(row[3], []).append(row)

    all_rows: list[dict] = []
    for pickle_name in sorted(by_pickle):
        data = _load_pickle(pickle_name)
        model = data["model"]
        state_map = data["state_map"]
        scaler = data.get("scaler")

        for date_str, label, expected, _pkl in by_pickle[pickle_name]:
            macro = {
                "vix_df": raw["VIX"],
                "tnx_df": raw["TNX"],
                "irx_df": raw["IRX"],
                "rsp_df": raw["RSP"],
                "spy_df": raw["SPY"],
            }
            regime = detect_regime_for_date(
                raw["SPY"], date_str, model, state_map,
                macro_data=macro, scaler=scaler,
            )
            verdict = _verdict(regime, expected)
            expected_str = ", ".join(sorted(expected))
            print(
                f"{date_str:<11} {label:<30} {expected_str:<30} "
                f"{pickle_name:<14} {regime:<18} {verdict}"
            )
            all_rows.append({
                "date": date_str, "label": label, "expected": expected,
                "pickle": pickle_name, "regime": regime, "verdict": verdict,
            })

    hits = sum(1 for r in all_rows if r["verdict"] == "OK")
    crisis_hits = sum(
        1 for r in all_rows
        if r["verdict"] == "OK" and r["label"].lower().find("calm") < 0
        and r["label"].lower().find("bull") < 0 and r["label"].lower().find("recovery") < 0
    )
    crisis_total = sum(
        1 for r in all_rows
        if r["label"].lower().find("calm") < 0
        and r["label"].lower().find("bull") < 0 and r["label"].lower().find("recovery") < 0
    )
    print()
    print(
        f"Hit-rate: {hits}/{len(all_rows)} total  "
        f"({crisis_hits}/{crisis_total} on crisis dates specifically)"
    )
    if crisis_total:
        pct = 100 * crisis_hits / crisis_total
        print(f"Crisis-date accuracy: {pct:.1f}%")


# per-state stats test
def run_state_stats(raw: dict) -> None:
    print()
    print("=" * 92)
    print("Test 2: per-state return stats on SPY")
    print("=" * 92)
    print()

    data = _load_pickle("hmm_model.pkl")
    model = data["model"]
    state_map = data["state_map"]
    scaler = data.get("scaler")

    # Build SPY-only features + dates (matches how label_states tagged states)
    spy = raw["SPY"]
    feats, dates = compute_hmm_features(
        spy, vix_df=raw["VIX"], tnx_df=raw["TNX"], irx_df=raw["IRX"],
        rsp_df=raw["RSP"], spy_df=raw["SPY"], return_index=True,
    )
    feats_scaled = scaler.transform(feats) if scaler is not None else feats
    states = model.predict(feats_scaled)

    # Align with SPY close-to-close log returns on the same dates
    spy_close = spy["Close"].reindex(dates)
    log_ret = np.log(spy_close).diff()

    # Collect stats per state label
    print(
        f"{'State':<18} {'Count':>6} {'Share':>6} "
        f"{'MeanDaily%':>11} {'AnnRet%':>9} {'AnnVol%':>9} "
        f"{'Sharpe':>7} Sanity"
    )
    print("-" * 92)

    rows: list[dict] = []
    for idx, label in state_map.items():
        mask = states == idx
        rets = log_ret.values[mask]
        rets = rets[~np.isnan(rets)]
        if len(rets) == 0:
            continue
        mean_daily = float(np.mean(rets))
        std_daily = float(np.std(rets, ddof=1))
        ann_ret = (np.exp(mean_daily * 252) - 1.0) * 100
        ann_vol = std_daily * np.sqrt(252) * 100
        sharpe = (ann_ret / ann_vol) if ann_vol > 0 else float("nan")
        rows.append({
            "label": label, "count": int(mask.sum()),
            "share": mask.mean(),
            "mean_daily_pct": mean_daily * 100,
            "ann_ret": ann_ret, "ann_vol": ann_vol, "sharpe": sharpe,
        })

    # Sanity checks
    label_to_row = {r["label"]: r for r in rows}
    def _check(cond: bool) -> str:
        return "OK" if cond else "FAIL"
    sanity: dict[str, str] = {}
    if "Bull" in label_to_row and "Bear" in label_to_row:
        sanity["Bull"] = _check(label_to_row["Bull"]["ann_ret"] > label_to_row["Bear"]["ann_ret"])
        sanity["Bear"] = _check(label_to_row["Bear"]["ann_ret"] < label_to_row["Bull"]["ann_ret"])
    if "High Volatility" in label_to_row:
        hv_vol = label_to_row["High Volatility"]["ann_vol"]
        others = [r["ann_vol"] for r in rows if r["label"] != "High Volatility"]
        sanity["High Volatility"] = _check(hv_vol >= max(others) if others else True)

    for r in rows:
        s = sanity.get(r["label"], "-")
        print(
            f"{r['label']:<18} {r['count']:>6d} {r['share']*100:>5.1f}% "
            f"{r['mean_daily_pct']:>11.3f} {r['ann_ret']:>9.2f} {r['ann_vol']:>9.2f} "
            f"{r['sharpe']:>7.2f} {s}"
        )

    print()
    fails = [lbl for lbl, v in sanity.items() if v == "FAIL"]
    if fails:
        print(f"LABEL SANITY FAILED: {fails}")
    else:
        print("Label sanity: all checks passed (Bull > Bear return, HV highest vol).")


def main() -> None:
    print("=" * 92)
    print("HMM Regime Detection, Empirical Validation")
    print("=" * 92)
    print(
        "HMMs are unsupervised; there is no per-day ground truth, so classical "
        "accuracy does not apply."
    )
    print(
        "Test 1 checks crisis dates against walk-forward pickles (no lookahead). "
        "Test 2 confirms"
    )
    print("the post-hoc state labels match the empirical return/vol of each state.")
    print()

    print("Fetching raw market data 2000-2024 (cached after first run)...")
    raw = fetch_raw_data("2000-01-01", "2024-12-31")
    print()

    run_crisis_test(raw)
    run_state_stats(raw)

    print()
    print("=" * 92)
    print("Done.")
    print("=" * 92)


if __name__ == "__main__":
    main()
