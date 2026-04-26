"""same as validate_taa.py but split into a training and a held-out window."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.allocation_engine import SAA_TEMPLATES, compute_allocation  # noqa: E402
from services.benchmark_service import (  # noqa: E402
    SAVINGS_MONTHLY_RATE,
    _compute_metrics,
    _compute_portfolio_value,
    _get_monthly_prices,
)
from shared.constants import ASSET_TICKERS  # noqa: E402


PROFILES = ["Conservative", "Moderate", "Aggressive"]
REGIMES = ["Bull", "Bear", "High Volatility", "Neutral", "Recovery"]

# what each tilt should do, see validate_taa.py
EXPECTED_DIRECTION = {
    "Bull": "+",
    "Bear": "-",
    "High Volatility": "-",
    "Neutral": "0",
    "Recovery": "-",
}

TRAIN_START = "2000-01-01"
TRAIN_END = "2019-12-31"
TEST_START = "2020-01-01"
TEST_END = "2024-12-31"

NOISE_THRESHOLD = 0.05


def _sharpe(allocation: dict, monthly_returns) -> float:
    values = _compute_portfolio_value(monthly_returns, allocation, initial_value=1000)
    if len(values) < 2:
        return 0.0
    return _compute_metrics(values)["sharpeRatio"]


def _bucket(delta: float) -> str:
    """+ helps, - hurts, 0 noise."""
    if delta > NOISE_THRESHOLD:
        return "+"
    if delta < -NOISE_THRESHOLD:
        return "-"
    return "0"


def _classify(train_delta: float, test_delta: float, expected: str) -> tuple[str, str]:
    """label one cell, returns the bucket and the verdict text."""
    tr = _bucket(train_delta)
    te = _bucket(test_delta)

    # neutral cells should be near zero in both windows
    if expected == "0":
        if tr == "0" and te == "0":
            return ("consistent", "Neutral shift stays near zero, OK")
        return ("inconsistent", f"Neutral shift drifted (train {tr}, test {te})")

    # tilt direction matches in both windows
    if tr == expected and te == expected:
        note = "offensive OK" if expected == "+" else "insurance OK"
        return ("consistent", f"Direction matches intent in both windows ({note})")

    if tr == "0" and te == "0":
        return ("consistent", "Shift too small to move Sharpe in either window")

    if tr == "0" or te == "0":
        non_noise = te if tr == "0" else tr
        if non_noise == expected:
            return ("weak", "One window inside noise, other matches intent")
        return ("weak", "One window inside noise, other opposes intent")

    if tr == expected and te != expected:
        # train matched intent but test flipped, looks like overfit
        if expected == "+":
            return ("inconsistent", "Helps in train, hurts in test, possible overfit")
        return ("inconsistent", "Defensive shift reversed in test, insurance failed")

    if tr != expected and te == expected:
        return ("unexpected", "Training contradicted intent, test matched")

    # both windows wrong
    return ("inconsistent", "Direction opposes intent in both windows")


def main() -> None:
    print("=" * 110)
    print("Walk-Forward TAA Validation")
    print(f"Training: {TRAIN_START} -> {TRAIN_END}   Test: {TEST_START} -> {TEST_END}")
    print("=" * 110)

    print("\nFetching monthly returns (training + test)...")
    train = _get_monthly_prices(ASSET_TICKERS, TRAIN_START, TRAIN_END)
    test = _get_monthly_prices(ASSET_TICKERS, TEST_START, TEST_END)
    for df, name in [(train, "train"), (test, "test")]:
        if df.empty:
            print(f"ERROR: no monthly returns fetched for {name}")
            return
        df["savings"] = SAVINGS_MONTHLY_RATE

    print(
        f"  Train: {len(train)} months, range "
        f"{train.index[0].date()} -> {train.index[-1].date()}"
    )
    print(
        f"  Test:  {len(test)} months, range "
        f"{test.index[0].date()} -> {test.index[-1].date()}"
    )

    # base sharpe per profile in each window
    saa_train = {p: _sharpe(SAA_TEMPLATES[p], train) for p in PROFILES}
    saa_test = {p: _sharpe(SAA_TEMPLATES[p], test) for p in PROFILES}

    print("\nSAA baseline Sharpes:")
    for p in PROFILES:
        print(f"  {p:>12}:  train={saa_train[p]:>5.2f}   test={saa_test[p]:>5.2f}")

    results: list[dict] = []
    for regime in REGIMES:
        for profile in PROFILES:
            taa = compute_allocation(profile, regime)
            tr = _sharpe(taa, train)
            te = _sharpe(taa, test)
            d_tr = tr - saa_train[profile]
            d_te = te - saa_test[profile]
            label, verdict = _classify(d_tr, d_te, EXPECTED_DIRECTION[regime])
            results.append({
                "regime": regime,
                "profile": profile,
                "saa_train": saa_train[profile],
                "taa_train": tr,
                "delta_train": d_tr,
                "saa_test": saa_test[profile],
                "taa_test": te,
                "delta_test": d_te,
                "expected": EXPECTED_DIRECTION[regime],
                "label": label,
                "verdict": verdict,
            })

    # final table
    print("\n" + "=" * 110)
    print("RESULTS")
    print("=" * 110)
    header = (
        f"{'Regime':>16} | {'Profile':>12} | "
        f"{'SAA tr':>6} | {'TAA tr':>6} | {'Delta tr':>8} | "
        f"{'SAA te':>6} | {'TAA te':>6} | {'Delta te':>8} | {'Consistent?':<14} | Verdict"
    )
    print(header)
    print("-" * len(header))
    for r in results:
        marker = {
            "consistent": "OK",
            "weak": "weak",
            "inconsistent": "NO",
            "unexpected": "?",
        }[r["label"]]
        print(
            f"{r['regime']:>16} | {r['profile']:>12} | "
            f"{r['saa_train']:>6.2f} | {r['taa_train']:>6.2f} | {r['delta_train']:>+8.3f} | "
            f"{r['saa_test']:>6.2f} | {r['taa_test']:>6.2f} | {r['delta_test']:>+8.3f} | "
            f"{marker:<14} | {r['verdict']}"
        )

    # Summary
    consistent = sum(r["label"] == "consistent" for r in results)
    weak = sum(r["label"] == "weak" for r in results)
    inconsistent = sum(r["label"] == "inconsistent" for r in results)
    unexpected = sum(r["label"] == "unexpected" for r in results)

    print("\n" + "=" * 110)
    print("SUMMARY")
    print("=" * 110)
    print(f"  Consistent         : {consistent:>2}/18")
    print(f"  Weak (noise-bound) : {weak:>2}/18")
    print(f"  Inconsistent       : {inconsistent:>2}/18")
    print(f"  Unexpected         : {unexpected:>2}/18")

    flagged = [r for r in results if r["label"] in ("inconsistent", "unexpected")]
    if flagged:
        print("\nFlagged cells (for dissertation discussion):")
        for r in flagged:
            print(
                f"  {r['regime']:>16} / {r['profile']:>12}: "
                f"train Δ={r['delta_train']:+.3f}  test Δ={r['delta_test']:+.3f}  "
                f"-> {r['verdict']}"
            )
    else:
        print("\nAll 18 cells behaved consistently across training and test windows.")

    print("\n" + "=" * 110)


if __name__ == "__main__":
    main()
