"""run the end-to-end backtest and dump results to json."""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime

import joblib

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.allocation_engine import compute_allocation        # noqa: E402
from services.benchmark_service import calculate_benchmark_comparison  # noqa: E402


MODELS_DIR = os.path.join(os.path.dirname(__file__), "..", "models")
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "reports", "e2e_backtest_results.json")

PERIODS = [
    ("2008_crisis", "2007-01-01", "2009-12-31"),
    ("covid",       "2020-01-01", "2021-06-30"),
    ("2022_bear",   "2022-01-01", "2023-06-30"),
    ("recent_5yr",  "2021-01-01", "2025-12-31"),
]

PROFILES = ["Conservative", "Moderate", "Aggressive"]

WALK_FORWARD = [
    (2007, "hmm_2007.pkl"),
    (2011, "hmm_2011.pkl"),
    (2015, "hmm_2015.pkl"),
    (2019, "hmm_2019.pkl"),
    (2021, "hmm_2021.pkl"),
]


def _pick_walkforward(start_date: str) -> tuple:
    year = int(start_date[:4])
    eligible = [(yr, name) for yr, name in WALK_FORWARD if yr < year]
    if not eligible:
        return None, None, "full_history"
    cutoff_year, filename = eligible[-1]
    path = os.path.join(MODELS_DIR, filename)
    if not os.path.exists(path):
        return None, None, "full_history"
    data = joblib.load(path)
    return data["model"], data["state_map"], f"{cutoff_year}"


def _load_full_history_hmm():
    path = os.path.join(MODELS_DIR, "hmm_model.pkl")
    data = joblib.load(path)
    return data["model"], data["state_map"], data.get("scaler")


def main() -> None:
    all_results = {
        "generated": datetime.now().isoformat(timespec="seconds"),
        "runs": [],
    }

    full_model, full_state_map, full_scaler = _load_full_history_hmm()

    for period_key, start, end in PERIODS:
        for profile in PROFILES:
            print(f"\n==> {period_key} / {profile}   ({start} -> {end})")

            wf_model, wf_state_map, wf_label = _pick_walkforward(start)
            if wf_model is None:
                model, state_map, scaler, src = full_model, full_state_map, full_scaler, "full_history"
            else:
                model, state_map, scaler = wf_model, wf_state_map, None
                # newer pickles also have a scaler, older ones might not
                wf_path = os.path.join(MODELS_DIR, f"hmm_{wf_label}.pkl")
                try:
                    wf_data = joblib.load(wf_path)
                    scaler = wf_data.get("scaler")
                except Exception:
                    scaler = None
                src = f"walkforward_{wf_label}"

            ai_alloc = compute_allocation(profile, "Neutral")

            try:
                result = calculate_benchmark_comparison(
                    risk_profile=profile,
                    ai_allocation=ai_alloc,
                    start_date=start,
                    end_date=end,
                    hmm_model=model,
                    state_map=state_map,
                    hmm_scaler=scaler,
                )
            except Exception as e:
                print(f"   FAILED: {type(e).__name__}: {e}")
                all_results["runs"].append({
                    "period": period_key, "profile": profile,
                    "hmm_source": src, "error": f"{type(e).__name__}: {e}",
                })
                continue

            strategies = result.get("strategies", {})
            if not strategies:
                print("   no strategies returned")
                all_results["runs"].append({
                    "period": period_key, "profile": profile,
                    "hmm_source": src, "error": "no strategies returned",
                })
                continue

            compact = {}
            # also save the monthly value series so the bootstrap scripts
            # don't have to re-run the backtest
            monthly_values = result.get("monthly_values", {})
            for name, m in strategies.items():
                compact[name] = {
                    "total_return": m.get("totalReturn"),
                    "annualised_return": m.get("annualisedReturn"),
                    "volatility": m.get("volatility"),
                    "sharpe_ratio": m.get("sharpeRatio"),
                    "max_drawdown": m.get("maxDrawdown"),
                    "monthly_values": monthly_values.get(name, []),
                }
            # one-line summary per strategy
            print(f"   HMM: {src}")
            print(f"   {'strategy':<40} {'Tot%':>8} {'CAGR%':>7} {'Vol%':>6} {'Sharpe':>7} {'MaxDD%':>8}")
            for name, v in compact.items():
                print(f"   {name:<40} "
                      f"{v['total_return']:>8.2f} "
                      f"{v['annualised_return']:>7.2f} "
                      f"{v['volatility']:>6.2f} "
                      f"{v['sharpe_ratio']:>7.2f} "
                      f"{v['max_drawdown']:>8.2f}")

            all_results["runs"].append({
                "period": period_key, "profile": profile,
                "start": start, "end": end,
                "hmm_source": src,
                "strategies": compact,
                "winners": result.get("winners", {}),
            })

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(all_results, f, indent=2)
    print(f"\nSaved to {OUT}")


if __name__ == "__main__":
    main()
