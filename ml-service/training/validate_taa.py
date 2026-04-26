"""compare base vs base+tilt sharpe across the full history."""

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

# what we expect each tilt to do on a long mostly-up window
#   + helps, - hurts, 0 should be near zero
EXPECTED_DIRECTION = {
    "Bull": "+",
    "Bear": "-",
    "High Volatility": "-",
    "Neutral": "0",
    "Recovery": "-",
}

# anything within this is treated as noise
NOISE_THRESHOLD = 0.05


def static_sharpe(allocation: dict, monthly_returns) -> dict:
    """compute the sharpe of an allocation held statically over the whole window."""
    values = _compute_portfolio_value(monthly_returns, allocation, initial_value=1000)
    if len(values) < 2:
        return {"sharpeRatio": 0.0, "totalReturn": 0.0, "maxDrawdown": 0.0}
    return _compute_metrics(values)


def classify(delta: float, expected: str) -> tuple[str, bool]:
    """label one cell, returns the text and whether the direction is wrong."""
    if abs(delta) <= NOISE_THRESHOLD:
        return ("Neutral (no material change)", False)

    direction = "+" if delta > 0 else "-"

    if expected == "0":
        # neutral tilts are all zero, any non-zero delta is odd
        return ("FLAG: non-zero delta on Neutral shift", True)
    if direction == expected:
        # direction matches what we expected
        if expected == "+":
            return ("TAA helps (offensive shift, as intended)", False)
        return ("TAA hurts (defensive cost, as intended)", False)

    # direction is the opposite of what we expected
    return ("FLAG: direction opposite to expected", True)


def main() -> None:
    print("=" * 96)
    # btc only has data from 2014 so the effective window starts then
    print("TAA Shift Validation, static long-run sharpe")
    print("=" * 96)

    print("\nFetching monthly returns for all asset tickers...")
    monthly = _get_monthly_prices(ASSET_TICKERS, "2000-01-01", "2024-12-31")
    if monthly.empty:
        print("ERROR: no monthly returns fetched")
        return
    monthly["savings"] = SAVINGS_MONTHLY_RATE
    print(f"  Months: {len(monthly)}, Asset columns: {list(monthly.columns)}")
    print(
        f"  Effective date range: {monthly.index[0].date()} -> {monthly.index[-1].date()}"
    )

    # the base sharpe doesn't depend on regime, compute once per profile
    saa_sharpes: dict = {}
    print("\nSAA baseline Sharpes (per profile):")
    for profile in PROFILES:
        saa = SAA_TEMPLATES[profile]
        m = static_sharpe(saa, monthly)
        saa_sharpes[profile] = m["sharpeRatio"]
        print(
            f"  {profile:>12}: Sharpe={m['sharpeRatio']:>5.2f} "
            f"TotRet={m['totalReturn']:>7.1f}%  MaxDD={m['maxDrawdown']:>7.1f}%"
        )

    # sweep every regime/profile combo
    print("\nRunning 18 TAA backtests...")
    results: list[dict] = []
    for regime in REGIMES:
        for profile in PROFILES:
            taa_alloc = compute_allocation(profile, regime)
            taa_metrics = static_sharpe(taa_alloc, monthly)
            saa_sharpe = saa_sharpes[profile]
            taa_sharpe = taa_metrics["sharpeRatio"]
            delta = taa_sharpe - saa_sharpe
            verdict, inconsistent = classify(delta, EXPECTED_DIRECTION[regime])
            results.append({
                "regime": regime,
                "profile": profile,
                "saa_sharpe": saa_sharpe,
                "taa_sharpe": taa_sharpe,
                "delta": delta,
                "verdict": verdict,
                "inconsistent": inconsistent,
                "tot_return_taa": taa_metrics["totalReturn"],
                "max_dd_taa": taa_metrics["maxDrawdown"],
            })

    # final table
    print("\n" + "=" * 96)
    print("RESULTS")
    print("=" * 96)
    header = (
        f"{'Regime':>16} | {'Profile':>12} | {'Expect':>6} | "
        f"{'SAA Sharpe':>10} | {'TAA Sharpe':>10} | {'Delta':>7} | Verdict"
    )
    print(header)
    print("-" * len(header))
    for r in results:
        marker = "*" if r["inconsistent"] else " "
        print(
            f"{r['regime']:>16} | {r['profile']:>12} | "
            f"{EXPECTED_DIRECTION[r['regime']]:>6} | "
            f"{r['saa_sharpe']:>10.2f} | {r['taa_sharpe']:>10.2f} | "
            f"{r['delta']:>+7.3f} |{marker}{r['verdict']}"
        )

    # summary stats and any flagged cells
    inconsistent = [r for r in results if r["inconsistent"]]
    helpful = [r for r in results if r["delta"] > NOISE_THRESHOLD]
    hurtful = [r for r in results if r["delta"] < -NOISE_THRESHOLD]
    neutral = [r for r in results if abs(r["delta"]) <= NOISE_THRESHOLD]

    print("\n" + "=" * 96)
    print("SUMMARY")
    print("=" * 96)
    print(f"  Total cells:                 {len(results)}")
    print(f"  TAA helps  ( delta > +0.05): {len(helpful)}")
    print(f"  TAA hurts  ( delta < -0.05): {len(hurtful)}  (defensive cost, usually expected)")
    print(f"  Neutral    (|delta| <= 0.05): {len(neutral)}")
    print(f"  Direction-inconsistent (*):  {len(inconsistent)}")

    if inconsistent:
        print("\nDirection-inconsistent cells (need attention):")
        for r in inconsistent:
            print(
                f"  {r['regime']:>16} / {r['profile']:>12}: "
                f"delta {r['delta']:+.3f}  ({r['verdict']})"
            )
    else:
        print("\nNo direction-inconsistent cells. All TAA shifts behave as intended.")

    print("\n" + "=" * 96)


if __name__ == "__main__":
    main()
