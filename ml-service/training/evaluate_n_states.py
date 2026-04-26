"""sweep n_states for the hmm using bic and aic, multiple seeds per n."""

import math
import os
import sys
import warnings

import numpy as np
from hmmlearn.hmm import GaussianHMM
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from training.train_hmm import (  # noqa: E402
    N_ITER,
    build_features,
    fetch_raw_data,
)

warnings.filterwarnings("ignore", category=DeprecationWarning)
warnings.filterwarnings("ignore", category=RuntimeWarning)

N_STATES_TO_TEST = [3, 4, 5, 6]

# 5 fixed seeds so the results are reproducible
SEEDS: list[int] = [42, 7, 123, 2024, 9999]


def count_parameters(n_states: int, n_features: int) -> int:
    """count free parameters in a full covariance gaussian hmm."""
    transition = n_states * (n_states - 1)
    initial = n_states - 1
    means = n_states * n_features
    covariances = n_states * n_features * (n_features + 1) // 2
    return transition + initial + means + covariances


def fit_one(features_scaled: np.ndarray, n_states: int, seed: int) -> dict:
    """fit a single hmm and return the log-likelihood."""
    model = GaussianHMM(
        n_components=n_states,
        covariance_type="full",
        n_iter=N_ITER,
        random_state=seed,
        verbose=False,
    )
    model.fit(features_scaled)
    return {
        "seed": seed,
        "log_likelihood": float(model.score(features_scaled)),
        "converged": bool(getattr(model.monitor_, "converged", False)),
    }


def evaluate_with_seeds(
    features_scaled: np.ndarray, n_states: int, seeds: list[int]
) -> dict:
    """fit at multiple seeds and keep the best log-likelihood, then compute BIC/AIC."""
    n_samples, n_features = features_scaled.shape
    seed_results: list[dict] = []

    for seed in seeds:
        print(f"    seed={seed:>5d}...", end=" ", flush=True)
        try:
            r = fit_one(features_scaled, n_states, seed)
            seed_results.append(r)
            converged = "y" if r["converged"] else "n"
            print(f"LL={r['log_likelihood']:>10.0f}  converged={converged}")
        except Exception as e:
            print(f"FAILED: {e}")
            seed_results.append({
                "seed": seed,
                "log_likelihood": float("-inf"),
                "converged": False,
                "error": str(e),
            })

    valid = [r for r in seed_results if math.isfinite(r["log_likelihood"])]
    best = max(valid, key=lambda r: r["log_likelihood"]) if valid else None

    if best is None:
        return {
            "n_states": n_states,
            "log_likelihood": float("nan"),
            "bic": float("inf"),
            "aic": float("inf"),
            "parameters": count_parameters(n_states, n_features),
            "best_seed": None,
            "seeds_tested": len(seeds),
            "seed_results": seed_results,
        }

    k = count_parameters(n_states, n_features)
    bic = -2.0 * best["log_likelihood"] + k * math.log(n_samples)
    aic = -2.0 * best["log_likelihood"] + 2.0 * k
    ll_spread = max(r["log_likelihood"] for r in valid) - min(r["log_likelihood"] for r in valid)

    return {
        "n_states": n_states,
        "log_likelihood": best["log_likelihood"],
        "bic": bic,
        "aic": aic,
        "parameters": k,
        "best_seed": best["seed"],
        "seeds_tested": len(seeds),
        "seed_ll_spread": ll_spread,
        "seed_results": seed_results,
    }


def main() -> None:
    print("=" * 82)
    print("HMM state count sweep, multi-seed BIC/AIC")
    print("=" * 82)

    print("\nFetching training data (SPY + EWU + macro, 2000-2024)...")
    raw = fetch_raw_data("2000-01-01", "2024-12-31")
    features = build_features(raw)
    print(f"Features shape: {features.shape}")

    print("\nScaling features with StandardScaler (identical to train_hmm.py)...")
    scaler = StandardScaler()
    features_scaled = scaler.fit_transform(features)
    print(f"Scaled features: mean={features_scaled.mean():.4f}, std={features_scaled.std():.4f}")

    n_samples, n_features = features_scaled.shape
    print(
        f"\nEvaluating {len(N_STATES_TO_TEST)} configurations x {len(SEEDS)} seeds"
        f" = {len(N_STATES_TO_TEST) * len(SEEDS)} fits total"
    )
    print(f"Samples: {n_samples}, Features: {n_features}")
    print(f"Settings: full covariance, n_iter={N_ITER}, seeds={SEEDS}")

    results: list[dict] = []
    for n in N_STATES_TO_TEST:
        print(f"\n  N={n} ({len(SEEDS)} seeds):")
        r = evaluate_with_seeds(features_scaled, n, SEEDS)
        results.append(r)
        if r["best_seed"] is not None:
            print(
                f"    -> best LL={r['log_likelihood']:.0f} (seed={r['best_seed']}), "
                f"BIC={r['bic']:.0f}, spread across seeds={r.get('seed_ll_spread', 0):.0f}"
            )
        else:
            print(f"    -> all seeds failed")

    # pick the bic and aic winners
    valid = [r for r in results if math.isfinite(r["bic"])]
    bic_winner = min(valid, key=lambda r: r["bic"]) if valid else None
    aic_winner = min(valid, key=lambda r: r["aic"]) if valid else None

    # final table
    print("\n" + "=" * 82)
    print("FINAL RESULTS (best log-likelihood across seeds)")
    print("=" * 82)
    header = (
        f"{'N States':>8} | {'Best LL':>10} | {'BIC':>10} | {'AIC':>10} | "
        f"{'Params':>6} | {'Seeds':>5} | Winner"
    )
    print(header)
    print("-" * len(header))
    for r in results:
        marker = ""
        if bic_winner and r["n_states"] == bic_winner["n_states"]:
            marker = " <-- BIC winner"
        print(
            f"{r['n_states']:>8} | "
            f"{r['log_likelihood']:>10.0f} | "
            f"{r['bic']:>10.0f} | "
            f"{r['aic']:>10.0f} | "
            f"{r['parameters']:>6} | "
            f"{r['seeds_tested']:>5} |"
            f"{marker}"
        )

    # picks the winner
    print("\n" + "=" * 82)
    if bic_winner:
        print(f"RECOMMENDATION: Optimal N based on BIC = {bic_winner['n_states']} states")
        print(
            f"  best log-likelihood {bic_winner['log_likelihood']:.0f} (seed={bic_winner['best_seed']}), "
            f"BIC {bic_winner['bic']:.0f}, AIC {bic_winner['aic']:.0f}, "
            f"{bic_winner['parameters']} parameters"
        )
        if aic_winner and aic_winner["n_states"] != bic_winner["n_states"]:
            print(
                f"  (Note: AIC prefers N={aic_winner['n_states']}; BIC is the stricter "
                f"criterion and preferred for model-selection rigour.)"
            )
    else:
        print("RECOMMENDATION: No valid HMM fit, check data and convergence")
    print("=" * 82)


if __name__ == "__main__":
    main()
