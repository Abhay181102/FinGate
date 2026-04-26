"""rebuild the state-to-regime map for each hmm pickle, using actual spy behaviour."""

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
from training.train_hmm import (                                # noqa: E402
    compute_empirical_state_stats,
    label_states,
)


MODELS_DIR = os.path.join(os.path.dirname(__file__), "..", "models")
OUT_TXT = os.path.join(os.path.dirname(__file__), "relabel_hmm_pickles_stdout.txt")

PICKLES = [
    # filename, training start, fallback training end if not in the pickle
    ("hmm_model.pkl", "2000-01-01", "2024-12-31"),
    ("hmm_2007.pkl",  "2000-01-01", "2007-12-31"),
    ("hmm_2011.pkl",  "2000-01-01", "2011-12-31"),
    ("hmm_2015.pkl",  "2000-01-01", "2015-12-31"),
    ("hmm_2019.pkl",  "2000-01-01", "2019-12-31"),
    ("hmm_2021.pkl",  "2000-01-01", "2021-12-31"),
]


def _log(lines: list[str], msg: str = "") -> None:
    print(msg)
    lines.append(msg)


def _prepare_spy_data(start: str, end: str) -> tuple:
    """fetch spy + macro and return raw features, dates and daily returns."""
    spy = fetch_prices("SPY", start, end)
    if len(spy) == 0:
        raise SystemExit("Could not fetch SPY prices")

    macro = {
        "vix_df": fetch_prices("^VIX", start, end),
        "tnx_df": fetch_prices("^TNX", start, end),
        "irx_df": fetch_prices("^IRX", start, end),
        "rsp_df": fetch_prices("RSP", start, end),
    }
    features, feat_index = compute_hmm_features(
        spy, **macro, spy_df=spy, return_index=True
    )
    if features is None:
        raise SystemExit("HMM features unavailable (macro data fetch failed)")

    close = spy.loc[feat_index, "Close"]
    daily_ret = close.pct_change().reindex(feat_index).values
    return features, feat_index, daily_ret


def _relabel_one(path: str, spy_features: np.ndarray, feat_index: pd.DatetimeIndex,
                 daily_returns: np.ndarray, training_end_fallback: str,
                 out: list[str]) -> dict:
    """relabel one pickle and return a summary row."""
    bundle = joblib.load(path)
    model = bundle["model"]
    scaler = bundle.get("scaler")
    n_features = bundle.get("n_features", spy_features.shape[1])
    k = int(bundle.get("n_states", model.n_components))
    training_end = bundle.get("training_end_date") or training_end_fallback

    # only use spy rows from this pickle's training window
    cutoff_ts = pd.Timestamp(training_end)
    mask = feat_index <= cutoff_ts
    feats = spy_features[mask]
    rets = daily_returns[mask]

    if scaler is not None:
        feats_scaled = scaler.transform(feats)
    else:
        feats_scaled = feats

    states = model.predict(feats_scaled)
    stats = compute_empirical_state_stats(states, rets, k=k)

    old_map = dict(bundle.get("state_map", {}))
    new_map = label_states(
        model, n_features=n_features, n_states=k, empirical_stats=stats
    )

    _log(out, f"\n{os.path.basename(path)}  (training_end={training_end}, rows={int(mask.sum())})")
    _log(out, "  Per-state SPY empirical behaviour (in training window):")
    _log(out, "    state | n_days | ann_return% | ann_vol% | max_dd% | old label       | new label")
    _log(out, "    ------+--------+-------------+----------+---------+-----------------+-----------------")
    for i in range(k):
        s = stats[i]
        old = old_map.get(i, old_map.get(str(i), "-"))
        new = new_map.get(i, "-")
        changed = " *" if old != new else ""
        _log(out,
             f"    {i:5d} | {s['n_days']:6d} | {s['ann_return']:+11.2f} | "
             f"{s['ann_vol']:8.2f} | {s['max_dd']:7.2f} | {str(old):15s} | "
             f"{str(new):15s}{changed}")

    # save the new map, leave everything else alone
    bundle["state_map"] = new_map
    bundle["state_map_source"] = "empirical_ret_vol_dd"
    bundle["state_map_relabelled_at"] = datetime.now().isoformat(timespec="seconds")
    joblib.dump(bundle, path)
    _log(out, f"  wrote new state_map -> {path}")

    # sanity check, bear should own the deepest drawdown among non-hv states
    bear_idx = next((i for i, lbl in new_map.items() if lbl == "Bear"), None)
    hv_idx = next((i for i, lbl in new_map.items() if lbl == "High Volatility"), None)
    bear_dd = stats[bear_idx]["max_dd"] if bear_idx is not None else None
    bear_return = stats[bear_idx]["ann_return"] if bear_idx is not None else None
    non_hv_reached = [
        i for i in range(k)
        if i != hv_idx and stats.get(i, {}).get("n_days", 0) > 0
    ]
    deepest_dd_non_hv = (
        min(stats[i]["max_dd"] for i in non_hv_reached) if non_hv_reached else None
    )
    bear_is_deepest = (
        bear_dd is not None
        and deepest_dd_non_hv is not None
        and abs(bear_dd - deepest_dd_non_hv) < 1e-9
    )

    return {
        "pickle": os.path.basename(path),
        "training_end": training_end,
        "old_map": old_map,
        "new_map": new_map,
        "bear_idx": bear_idx,
        "bear_return": bear_return,
        "bear_dd": bear_dd,
        "deepest_dd_non_hv": deepest_dd_non_hv,
        "bear_is_deepest": bear_is_deepest,
        "stats": stats,
    }


def main() -> None:
    out: list[str] = []
    _log(out, "=" * 92)
    _log(out, "HMM state relabel using actual SPY return, vol and drawdown")
    _log(out, "=" * 92)
    _log(out, f"Generated: {datetime.now().isoformat(timespec='seconds')}")

    # grab spy + macro once and reuse for every pickle
    _log(out, "\nFetching SPY + macro (2000-2024) once, reusing per pickle...")
    full_feats, full_index, full_rets = _prepare_spy_data("2000-01-01", "2024-12-31")
    _log(out, f"SPY feature rows: {len(full_feats)} (dates {full_index[0].date()} .. {full_index[-1].date()})")

    results = []
    for name, _start, end_fallback in PICKLES:
        path = os.path.join(MODELS_DIR, name)
        if not os.path.exists(path):
            _log(out, f"\n[skip] {name} not found")
            continue
        results.append(_relabel_one(path, full_feats, full_index, full_rets,
                                     end_fallback, out))

    _log(out, "\n" + "=" * 92)
    _log(out, "Verification, does Bear own the deepest drawdown among non-HV states?")
    _log(out, "=" * 92)
    _log(out, f"{'pickle':20s} {'train_end':12s} {'bear':>5s} "
              f"{'bear_dd%':>9s} {'deepest_non_hv%':>16s} {'ann_ret%':>10s} "
              f"{'verdict':>10s}")
    _log(out, "-" * 92)
    any_fail = False
    for r in results:
        br = r["bear_return"]
        bd = r["bear_dd"]
        dd = r["deepest_dd_non_hv"]
        ok = r["bear_is_deepest"]
        verdict = "OK" if ok else "FAIL"
        _log(out, f"{r['pickle']:20s} {r['training_end']:12s} "
                  f"{str(r['bear_idx']):>5s} "
                  f"{(f'{bd:+.2f}' if bd is not None else 'n/a'):>9s} "
                  f"{(f'{dd:+.2f}' if dd is not None else 'n/a'):>16s} "
                  f"{(f'{br:+.2f}' if br is not None else 'n/a'):>10s} "
                  f"{verdict:>10s}")
        if not ok:
            any_fail = True

    _log(out, "")
    if any_fail:
        _log(out, "WARNING: one or more pickles failed the "
                  "deepest-drawdown-among-non-HV-states check for Bear.")
    else:
        _log(out, "All pickles: Bear holds the deepest max drawdown among "
                  "non-HV states. Verification OK.")

    with open(OUT_TXT, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print(f"\nWrote {OUT_TXT}")


if __name__ == "__main__":
    main()
