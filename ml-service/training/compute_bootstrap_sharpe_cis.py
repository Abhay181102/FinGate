"""bootstrap CIs for the difference in sharpe ratios, model vs each baseline."""

from __future__ import annotations

import json
import os
from datetime import datetime
from typing import Optional

import numpy as np


# paths and parameters
REPO_ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
INPUT_JSON = os.path.join(REPO_ROOT, "reports", "e2e_backtest_results.json")
OUTPUT_JSON = os.path.join(REPO_ROOT, "reports", "bootstrap_sharpe_cis_results.json")
OUTPUT_MD = os.path.join(REPO_ROOT, "reports", "bootstrap_sharpe_cis.md")

N_BOOTSTRAP = 10_000
RANDOM_SEED = 42
CI_LOW = 2.5
CI_HIGH = 97.5
NOMINAL_ALPHA = 0.05
MONTHS_PER_YEAR = 12

# strategies we compare the model against, the model itself isn't a baseline
AI_STRATEGY = "AI Dynamic"
BASELINES = [
    "60/40 Portfolio",
    "Equal Weight (1/N)",
    "Risk Parity",
    "Vanguard LifeStrategy 80",
    "Vanguard LifeStrategy 40",
]

# nice ordering for the markdown output
PERIOD_ORDER = ["2008_crisis", "covid_2020", "bear_2022", "recent_5yr"]
PERIOD_LABELS = {
    "2008_crisis": "2008 Crisis (Oct 2007 to Mar 2009)",
    "covid_2020":  "COVID crash + recovery (Feb 2020 to Dec 2020)",
    "bear_2022":   "2022 inflation bear (Jan 2022 to Oct 2022)",
    "recent_5yr":  "Recent 5-year window (Jan 2020 to Dec 2024)",
}
PROFILE_ORDER = ["Conservative", "Moderate", "Aggressive"]


# bootstrap helpers

def annualised_sharpe(monthly_returns: np.ndarray) -> float:
    """raw annualised sharpe from a list of monthly returns, no risk-free subtraction."""
    if len(monthly_returns) < 2:
        return 0.0
    std = float(np.std(monthly_returns, ddof=1))
    if std <= 0:
        return 0.0
    mean = float(np.mean(monthly_returns))
    return mean / std * np.sqrt(MONTHS_PER_YEAR)


def paired_bootstrap_sharpe_diff(
    ai_returns: np.ndarray,
    baseline_returns: np.ndarray,
    n_bootstrap: int = N_BOOTSTRAP,
    random_seed: int = RANDOM_SEED,
) -> dict:
    """paired bootstrap on the sharpe difference, sample months with replacement.

    Returns a dict with:
        observed_diff     : Sharpe(AI) - Sharpe(baseline) on the original data
        ci_low, ci_high   : 2.5 / 97.5 percentiles of resampled differences
        p_value           : two-sided bootstrap p-value against H0: diff = 0
        standard_error    : std of the resampled differences
        n_months          : number of months in the paired series
        n_bootstrap       : bootstrap sample count used
        random_seed       : seed used (reported for reproducibility)
    """
    ai = np.asarray(ai_returns, dtype=float)
    bl = np.asarray(baseline_returns, dtype=float)
    if ai.shape != bl.shape:
        raise ValueError(
            f"AI and baseline return arrays must be aligned month-by-month; "
            f"got shapes {ai.shape} vs {bl.shape}"
        )
    n = len(ai)
    if n < 2:
        # Nothing meaningful to bootstrap.
        return {
            "observed_diff": 0.0,
            "ci_low": 0.0,
            "ci_high": 0.0,
            "p_value": 1.0,
            "standard_error": 0.0,
            "n_months": int(n),
            "n_bootstrap": 0,
            "random_seed": int(random_seed),
        }

    observed = annualised_sharpe(ai) - annualised_sharpe(bl)

    rng = np.random.default_rng(random_seed)
    diffs = np.empty(n_bootstrap, dtype=float)
    # draw all indices in one go, the array is small enough
    idx = rng.integers(0, n, size=(n_bootstrap, n))
    for b in range(n_bootstrap):
        sample_ai = ai[idx[b]]
        sample_bl = bl[idx[b]]
        diffs[b] = annualised_sharpe(sample_ai) - annualised_sharpe(sample_bl)

    ci_low = float(np.percentile(diffs, CI_LOW))
    ci_high = float(np.percentile(diffs, CI_HIGH))
    standard_error = float(np.std(diffs, ddof=1))

    # Two-sided bootstrap p-value: 2 * min(P(diff<=0), P(diff>=0)).
    # Uses the empirical distribution of bootstrap differences; this is the
    # percentile-based p-value, appropriate when the bootstrap CI is
    # symmetric-ish (no bias correction).
    p_le = float(np.mean(diffs <= 0.0))
    p_ge = float(np.mean(diffs >= 0.0))
    p_value = float(min(1.0, 2.0 * min(p_le, p_ge)))

    return {
        "observed_diff": float(observed),
        "ci_low": ci_low,
        "ci_high": ci_high,
        "p_value": p_value,
        "standard_error": standard_error,
        "n_months": int(n),
        "n_bootstrap": int(n_bootstrap),
        "random_seed": int(random_seed),
    }


# load monthly returns from the persisted backtest json

def _monthly_returns_from_values(values: list[dict]) -> Optional[np.ndarray]:
    """turn the saved monthly value list into a return array."""
    if not values:
        return None
    vals = np.array([float(v["value"]) for v in values if v.get("value") is not None])
    if len(vals) < 2:
        return None
    return np.diff(vals) / vals[:-1]


def load_runs(input_path: str = INPUT_JSON) -> list[dict]:
    with open(input_path, "r") as f:
        data = json.load(f)
    return data.get("runs", [])


# verdict helpers

def _nominal_verdict(result: dict) -> str:
    ci_low = result["ci_low"]
    ci_high = result["ci_high"]
    p = result["p_value"]
    if ci_low > 0.0 and p < NOMINAL_ALPHA:
        return "significantly outperforms"
    if ci_high < 0.0 and p < NOMINAL_ALPHA:
        return "significantly underperforms"
    return "not distinguishable"


def _bonferroni_verdict(result: dict, n_tests: int) -> str:
    if n_tests <= 0:
        return "not distinguishable"
    threshold = NOMINAL_ALPHA / n_tests
    p = result["p_value"]
    ci_low = result["ci_low"]
    ci_high = result["ci_high"]
    if ci_low > 0.0 and p < threshold:
        return "significantly outperforms"
    if ci_high < 0.0 and p < threshold:
        return "significantly underperforms"
    return "not distinguishable"


# main driver

def run() -> dict:
    runs = load_runs()
    if not runs:
        raise SystemExit(f"No runs found in {INPUT_JSON}")

    # only keep runs that carry the monthly value series
    usable_runs = []
    for r in runs:
        strats = r.get("strategies", {})
        ai = strats.get(AI_STRATEGY, {})
        if ai.get("monthly_values"):
            usable_runs.append(r)
    if not usable_runs:
        raise SystemExit(
            "No runs carry monthly_values. Re-run training.run_e2e_backtest first."
        )

    # do every pairing so we know how many tests we ran
    rows: list[dict] = []
    for r in usable_runs:
        period = r.get("period")
        profile = r.get("profile")
        strategies = r.get("strategies", {})
        ai_series = strategies.get(AI_STRATEGY, {}).get("monthly_values", [])
        ai_returns = _monthly_returns_from_values(ai_series)
        if ai_returns is None:
            continue
        for baseline in BASELINES:
            bl_series = strategies.get(baseline, {}).get("monthly_values", [])
            bl_returns = _monthly_returns_from_values(bl_series)
            if bl_returns is None:
                continue
            min_len = min(len(ai_returns), len(bl_returns))
            if min_len < 2:
                continue
            # clip from the tail just in case the lengths differ slightly
            ai_trim = ai_returns[-min_len:]
            bl_trim = bl_returns[-min_len:]
            boot = paired_bootstrap_sharpe_diff(ai_trim, bl_trim)
            ai_sharpe = annualised_sharpe(ai_trim)
            bl_sharpe = annualised_sharpe(bl_trim)
            rows.append({
                "period": period,
                "period_label": PERIOD_LABELS.get(period, period),
                "profile": profile,
                "baseline": baseline,
                "n_months": boot["n_months"],
                "ai_sharpe": round(ai_sharpe, 3),
                "baseline_sharpe": round(bl_sharpe, 3),
                "observed_diff": round(boot["observed_diff"], 3),
                "ci_low": round(boot["ci_low"], 3),
                "ci_high": round(boot["ci_high"], 3),
                "p_value": round(boot["p_value"], 4),
                "standard_error": round(boot["standard_error"], 3),
            })

    n_tests = len(rows)
    for row in rows:
        row["nominal_verdict"] = _nominal_verdict(row)
        row["bonferroni_verdict"] = _bonferroni_verdict(row, n_tests)
        row["bonferroni_threshold"] = round(NOMINAL_ALPHA / max(1, n_tests), 5)

    # count nominal and bonferroni wins per baseline
    summary: dict = {}
    for baseline in BASELINES:
        b_rows = [r for r in rows if r["baseline"] == baseline]
        nominal_wins = sum(
            1 for r in b_rows if r["nominal_verdict"] == "significantly outperforms"
        )
        nominal_losses = sum(
            1 for r in b_rows if r["nominal_verdict"] == "significantly underperforms"
        )
        bonf_wins = sum(
            1 for r in b_rows if r["bonferroni_verdict"] == "significantly outperforms"
        )
        bonf_losses = sum(
            1 for r in b_rows if r["bonferroni_verdict"] == "significantly underperforms"
        )
        summary[baseline] = {
            "n_comparisons": len(b_rows),
            "nominal_significant_wins": nominal_wins,
            "nominal_significant_losses": nominal_losses,
            "bonferroni_significant_wins": bonf_wins,
            "bonferroni_significant_losses": bonf_losses,
        }

    out = {
        "generated": datetime.now().isoformat(timespec="seconds"),
        "random_seed": RANDOM_SEED,
        "n_bootstrap": N_BOOTSTRAP,
        "n_tests_total": n_tests,
        "bonferroni_threshold": round(NOMINAL_ALPHA / max(1, n_tests), 5),
        "nominal_alpha": NOMINAL_ALPHA,
        "baselines": BASELINES,
        "summary_by_baseline": summary,
        "rows": rows,
    }

    with open(OUTPUT_JSON, "w") as f:
        json.dump(out, f, indent=2)

    md = _build_markdown(out)
    with open(OUTPUT_MD, "w", encoding="utf-8") as f:
        f.write(md)

    # short console summary
    print(f"\nBootstrap Sharpe CIs complete.")
    print(f"  n_tests: {n_tests}, n_bootstrap: {N_BOOTSTRAP}, seed: {RANDOM_SEED}")
    print(f"  Bonferroni threshold: {out['bonferroni_threshold']}")
    print("\n  Summary by baseline:")
    print(f"  {'baseline':<40} {'comps':>5} {'nom.win':>8} {'nom.loss':>9} "
          f"{'bonf.win':>9} {'bonf.loss':>10}")
    for b, s in summary.items():
        print(f"  {b:<40} {s['n_comparisons']:>5} "
              f"{s['nominal_significant_wins']:>8} "
              f"{s['nominal_significant_losses']:>9} "
              f"{s['bonferroni_significant_wins']:>9} "
              f"{s['bonferroni_significant_losses']:>10}")
    print(f"\nWrote {OUTPUT_JSON}")
    print(f"Wrote {OUTPUT_MD}")

    return out


# markdown renderer

def _build_markdown(out: dict) -> str:
    lines: list[str] = []
    lines.append("# Bootstrap confidence intervals - Sharpe ratio differences")
    lines.append("")
    lines.append(f"- **Generated:** {out['generated']}")
    lines.append(f"- **Bootstrap resamples:** {out['n_bootstrap']:,} per comparison")
    lines.append(f"- **Random seed:** {out['random_seed']} (reproducible)")
    lines.append(f"- **Resampling scheme:** paired by month index (preserves cross-strategy within-month correlation)")
    lines.append(f"- **CI:** percentile (2.5% / 97.5%); two-sided bootstrap p-value")
    lines.append(f"- **Nominal alpha:** {out['nominal_alpha']} (per-comparison)")
    lines.append(f"- **Bonferroni-adjusted alpha:** {out['bonferroni_threshold']} "
                 f"(= {out['nominal_alpha']} / {out['n_tests_total']} tests)")
    lines.append("")

    # Headline summary
    lines.append("## Headline - AI Dynamic vs each baseline")
    lines.append("")
    lines.append("| Baseline | n comparisons | Nominal wins | Nominal losses | Bonferroni wins | Bonferroni losses |")
    lines.append("|---|---|---|---|---|---|")
    for b in BASELINES:
        s = out["summary_by_baseline"][b]
        lines.append(
            f"| {b} | {s['n_comparisons']} | {s['nominal_significant_wins']} | "
            f"{s['nominal_significant_losses']} | "
            f"{s['bonferroni_significant_wins']} | "
            f"{s['bonferroni_significant_losses']} |"
        )
    lines.append("")
    lines.append(
        "\"Wins\" = AI Dynamic's Sharpe is *higher* than the baseline's by "
        "a margin that is statistically significant at the stated alpha; "
        "\"losses\" = the reverse (baseline significantly beats AI Dynamic). "
        "The Bonferroni column is the claim the dissertation should cite "
        "- the nominal column is informative but inflated by the 48-test "
        "multiple-comparison problem."
    )
    lines.append("")

    # Per-period tables
    rows_by_period: dict[str, list[dict]] = {}
    for r in out["rows"]:
        rows_by_period.setdefault(r["period"], []).append(r)

    for period in PERIOD_ORDER:
        if period not in rows_by_period:
            continue
        lines.append(f"## {PERIOD_LABELS.get(period, period)}")
        lines.append("")
        for profile in PROFILE_ORDER:
            rows = [r for r in rows_by_period[period] if r["profile"] == profile]
            if not rows:
                continue
            lines.append(f"### {profile}")
            lines.append("")
            lines.append(
                "| Baseline | n months | AI Sharpe | Baseline Sharpe | Diff | 95% CI | p | SE | Nominal verdict | Bonferroni verdict |"
            )
            lines.append("|---|---|---|---|---|---|---|---|---|---|")
            for r in rows:
                ci = f"[{r['ci_low']:+.3f}, {r['ci_high']:+.3f}]"
                lines.append(
                    f"| {r['baseline']} | {r['n_months']} | "
                    f"{r['ai_sharpe']:+.3f} | {r['baseline_sharpe']:+.3f} | "
                    f"{r['observed_diff']:+.3f} | {ci} | "
                    f"{r['p_value']:.4f} | {r['standard_error']:.3f} | "
                    f"{r['nominal_verdict']} | **{r['bonferroni_verdict']}** |"
                )
            lines.append("")

    # Statistical caveats
    lines.append("## Statistical caveats")
    lines.append("")
    lines.append(
        "- **Small-sample bootstrap is imperfect.** Several backtests have "
        "fewer than 20 monthly observations (2008 Crisis ≈ 18 months; COVID "
        "≈ 11 months; 2022 Bear ≈ 10 months). Bootstrap CIs on short series "
        "under-cover the true interval slightly because the resample "
        "distribution has fewer distinct values to draw from. The Recent "
        "5-year window (~60 months) is the most reliable."
    )
    lines.append(
        "- **Bootstrap vs Jobson-Korkie-Memmel.** The closed-form "
        "Jobson-Korkie-Memmel test is a parametric alternative for Sharpe "
        "ratio comparison that assumes (log-)normal returns. Bootstrap is "
        "chosen here because portfolio returns are known to have fat tails "
        "and skew - but the bootstrap has its own limitation, namely that "
        "with small n the resample distribution is discrete and the "
        "percentile CI is not always well-calibrated. Neither is perfect."
    )
    lines.append(
        "- **Multiple-comparison problem.** Forty-eight tests at nominal "
        f"alpha 0.05 would be expected to produce {round(0.05 * 48)} "
        "false positives by chance alone. The Bonferroni adjustment is "
        "conservative (it controls the family-wise error rate, assuming "
        "independent tests - which these 48 are NOT, since the same "
        "monthly period drives multiple baselines). A less conservative "
        "Benjamini-Hochberg FDR correction is a reasonable alternative "
        "for dissertation-level analysis but is not implemented here."
    )
    lines.append(
        "- **Paired resampling preserves common market shocks.** When a "
        "given month had a −15% market return, both AI Dynamic and every "
        "baseline were hit; we draw that month's index once and read both "
        "returns, so the bootstrap difference respects the correlation "
        "structure. Alternative schemes (independent resampling, block "
        "bootstrap for serial correlation) would give different CIs and "
        "are noted as future work."
    )
    lines.append(
        "- **No risk-free subtraction.** This script matches "
        "`services/benchmark_service._compute_metrics` which reports raw "
        "mean-over-stdev (scaled to annual). If the dissertation cites "
        "excess Sharpe instead, the same bootstrap machinery can be "
        "re-run on excess returns - the inference pattern is unchanged."
    )
    lines.append("")
    lines.append(
        "**Headline claim for the dissertation:** use the Bonferroni-"
        "adjusted verdict column. The nominal verdict is informative - it "
        "tells you where the signal might be - but only the Bonferroni "
        "verdict is defensible under multiple-comparison scrutiny at a "
        "viva."
    )
    lines.append("")
    return "\n".join(lines)


if __name__ == "__main__":
    run()
