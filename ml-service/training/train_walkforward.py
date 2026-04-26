"""train hmms at multiple cutoff dates and check held-out log-likelihood."""

import math
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from training.train_hmm import (  # noqa: E402
    build_features_with_dates,
    fetch_raw_data,
    train_from_features,
)


WALK_FORWARD_CUTOFFS = [
    ("2007-12-31", "hmm_2007.pkl"),
    ("2011-12-31", "hmm_2011.pkl"),
    ("2015-12-31", "hmm_2015.pkl"),
    ("2019-12-31", "hmm_2019.pkl"),
    ("2021-12-31", "hmm_2021.pkl"),
]


def _assess(degradation_pct: float) -> str:
    """label one cutoff's train vs held-out gap."""
    if not math.isfinite(degradation_pct):
        return "N/A"
    if degradation_pct < 5.0:
        return "Good"
    if degradation_pct < 15.0:
        return "Acceptable"
    return "Poor"


def _overall_assessment(mean_degradation_pct: float) -> str:
    """label the average across all cutoffs."""
    return _assess(mean_degradation_pct)


def main() -> None:
    print("=" * 92)
    print("Walk-Forward HMM Training + Held-Out Log-Likelihood Evaluation")
    print("=" * 92)

    # grab the data once
    print("\n[1/3] Fetching raw market data (SPY, EWU, VIX, TNX, IRX, RSP) 2000-2024...")
    raw = fetch_raw_data("2000-01-01", "2024-12-31")

    print("\n[2/3] Computing features on full history...")
    full_features, full_dates = build_features_with_dates(raw)
    print(f"Total feature rows: {len(full_features)} (2 tickers stacked, dates not unique)")

    # train on data up to the cutoff, evaluate on data after
    print(f"\n[3/3] Training {len(WALK_FORWARD_CUTOFFS)} cutoff models with held-out evaluation")
    print(f"      (N_STATES is read from train_hmm.py; StandardScaler applied internally)")

    results: list[dict] = []
    for cutoff_str, output_name in WALK_FORWARD_CUTOFFS:
        cutoff_ts = pd.Timestamp(cutoff_str)
        train_mask = full_dates <= cutoff_ts
        held_mask = full_dates > cutoff_ts

        train_features = full_features[train_mask]
        held_features = full_features[held_mask]

        print("\n" + "-" * 92)
        print(f"Cutoff {cutoff_str} -> {output_name}")
        print(
            f"  train rows: {len(train_features):>5d}    "
            f"held-out rows: {len(held_features):>5d}"
        )

        if len(train_features) < 260:
            print(f"  SKIP: insufficient training data ({len(train_features)} < 260)")
            continue

        # train the model and save the pickle
        payload = train_from_features(
            train_features, output_name=output_name, training_end=cutoff_str,
        )

        model = payload["model"]
        scaler = payload["scaler"]
        train_ll = payload["train_log_likelihood"]
        n_train = payload["n_samples"]

        # score on the held-out data
        if len(held_features) > 0:
            held_features_scaled = scaler.transform(held_features)
            held_ll = float(model.score(held_features_scaled))
            n_held = int(len(held_features))

            train_per_sample = train_ll / n_train
            held_per_sample = held_ll / n_held
            # how much the per-sample log-likelihood dropped, as a percentage
            degradation_pct = (
                (train_per_sample - held_per_sample) / abs(train_per_sample) * 100
                if train_per_sample != 0 else float("nan")
            )
        else:
            held_ll = float("nan")
            n_held = 0
            train_per_sample = train_ll / n_train
            held_per_sample = float("nan")
            degradation_pct = float("nan")

        print(
            f"  train LL: {train_ll:>10.0f} (per sample {train_per_sample:>6.3f})"
            f"    held-out LL: {held_ll:>10.0f} (per sample {held_per_sample:>6.3f})"
        )
        print(f"  degradation: {degradation_pct:>5.1f}%  -> {_assess(degradation_pct)}")

        results.append({
            "cutoff": cutoff_str,
            "output_name": output_name,
            "train_ll": train_ll,
            "n_train": n_train,
            "held_ll": held_ll,
            "n_held": n_held,
            "train_per_sample": train_per_sample,
            "held_per_sample": held_per_sample,
            "degradation_pct": degradation_pct,
        })

    # final table
    print("\n" + "=" * 92)
    print("WALK-FORWARD HELD-OUT LOG-LIKELIHOOD SUMMARY")
    print("=" * 92)
    header = (
        f"{'Cutoff Date':>11} | "
        f"{'Train LL':>10} | "
        f"{'Held-Out LL':>12} | "
        f"{'Train/sample':>12} | "
        f"{'Held/sample':>11} | "
        f"{'Degradation':>11} | Assessment"
    )
    print(header)
    print("-" * len(header))
    for r in results:
        print(
            f"{r['cutoff']:>11} | "
            f"{r['train_ll']:>10.0f} | "
            f"{r['held_ll']:>12.0f} | "
            f"{r['train_per_sample']:>12.3f} | "
            f"{r['held_per_sample']:>11.3f} | "
            f"{r['degradation_pct']:>10.1f}% | {_assess(r['degradation_pct'])}"
        )

    # average across cutoffs
    degradations = [r["degradation_pct"] for r in results if math.isfinite(r["degradation_pct"])]
    held_lls_per = [r["held_per_sample"] for r in results if math.isfinite(r["held_per_sample"])]

    print("\n" + "=" * 92)
    if degradations:
        mean_deg = sum(degradations) / len(degradations)
        mean_held_per = sum(held_lls_per) / len(held_lls_per)
        print(f"Average held-out LL per sample: {mean_held_per:>6.3f}")
        print(f"Average degradation:            {mean_deg:>5.1f}%")
        print(f"Overall assessment:             {_overall_assessment(mean_deg)}")
    else:
        print("No held-out evaluations completed, check cutoff dates and data range.")
    print("=" * 92)


if __name__ == "__main__":
    main()
