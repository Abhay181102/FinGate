"""rule-based allocation engine, base weights plus regime tilts."""

from shared.constants import ASSET_CLASSES

# hard caps applied after blending
MAX_NON_SAVINGS_PCT = 40.0
MAX_CRYPTO_PCT = 20.0
MIN_NON_ZERO_CLASSES = 3

# base allocation per risk profile
SAA_TEMPLATES = {
    "Conservative": {
        "stocks": 10.0,
        "etfs": 10.0,
        "bonds": 35.0,
        "commodities": 15.0,
        "crypto": 0.0,
        "savings": 30.0,
    },
    "Moderate": {
        "stocks": 20.0,
        "etfs": 20.0,
        "bonds": 25.0,
        "commodities": 10.0,
        "crypto": 5.0,
        "savings": 20.0,
    },
    "Aggressive": {
        "stocks": 30.0,
        "etfs": 25.0,
        "bonds": 10.0,
        "commodities": 7.0,
        "crypto": 13.0,
        "savings": 15.0,
    },
}

# tilts on top of the base, by regime then profile
TAA_SHIFTS = {
    "Bull": {
        "Conservative": {
            "stocks": +3.0, "etfs": +3.0, "bonds": -3.0,
            "commodities": -2.0, "crypto": 0.0, "savings": -1.0,
        },
        "Moderate": {
            "stocks": +5.0, "etfs": +5.0, "bonds": -5.0,
            "commodities": -3.0, "crypto": +2.0, "savings": -4.0,
        },
        "Aggressive": {
            "stocks": +5.0, "etfs": +5.0, "bonds": -5.0,
            "commodities": -3.0, "crypto": +3.0, "savings": -5.0,
        },
    },
    "Bear": {
        "Conservative": {
            "stocks": -5.0, "etfs": -5.0, "bonds": +5.0,
            "commodities": +3.0, "crypto": 0.0, "savings": +2.0,
        },
        "Moderate": {
            "stocks": -8.0, "etfs": -7.0, "bonds": +7.0,
            "commodities": +5.0, "crypto": -3.0, "savings": +6.0,
        },
        "Aggressive": {
            "stocks": -10.0, "etfs": -8.0, "bonds": +8.0,
            "commodities": +5.0, "crypto": -5.0, "savings": +10.0,
        },
    },
    "High Volatility": {
        "Conservative": {
            "stocks": -5.0, "etfs": -5.0, "bonds": +3.0,
            "commodities": +5.0, "crypto": 0.0, "savings": +2.0,
        },
        "Moderate": {
            "stocks": -7.0, "etfs": -6.0, "bonds": +5.0,
            "commodities": +5.0, "crypto": -3.0, "savings": +6.0,
        },
        "Aggressive": {
            "stocks": -8.0, "etfs": -7.0, "bonds": +5.0,
            "commodities": +5.0, "crypto": -5.0, "savings": +10.0,
        },
    },
    "Neutral": {
        # no tilt, just use the base allocation
        "Conservative": {
            "stocks": 0.0, "etfs": 0.0, "bonds": 0.0,
            "commodities": 0.0, "crypto": 0.0, "savings": 0.0,
        },
        "Moderate": {
            "stocks": 0.0, "etfs": 0.0, "bonds": 0.0,
            "commodities": 0.0, "crypto": 0.0, "savings": 0.0,
        },
        "Aggressive": {
            "stocks": 0.0, "etfs": 0.0, "bonds": 0.0,
            "commodities": 0.0, "crypto": 0.0, "savings": 0.0,
        },
    },
    "Recovery": {
        # bouncing back, lean on bonds and gold while easing back into risk
        "Conservative": {
            "stocks": -2.0, "etfs": 0.0, "bonds": +5.0,
            "commodities": +5.0, "crypto": 0.0, "savings": -8.0,
        },
        "Moderate": {
            "stocks": -5.0, "etfs": -5.0, "bonds": +10.0,
            "commodities": +5.0, "crypto": -3.0, "savings": -2.0,
        },
        "Aggressive": {
            "stocks": -10.0, "etfs": -7.0, "bonds": +15.0,
            "commodities": +8.0, "crypto": -8.0, "savings": +2.0,
        },
    },
}


def _enforce_constraints(allocation: dict, risk_profile: str) -> tuple:
    """clip anything over the cap, push the excess into savings."""
    alloc = {k: max(float(v), 0.0) for k, v in allocation.items()}
    adjustments: list = []

    if risk_profile == "Conservative" and alloc.get("crypto", 0.0) > 0.0:
        original = alloc["crypto"]
        alloc["savings"] = alloc.get("savings", 0.0) + original
        alloc["crypto"] = 0.0
        adjustments.append(
            f"Conservative crypto forced to 0% (was {original:.1f}%); "
            f"{original:.1f}pp moved to savings"
        )

    if alloc.get("crypto", 0.0) > MAX_CRYPTO_PCT:
        original = alloc["crypto"]
        excess = original - MAX_CRYPTO_PCT
        alloc["crypto"] = MAX_CRYPTO_PCT
        alloc["savings"] = alloc.get("savings", 0.0) + excess
        adjustments.append(
            f"crypto capped at {MAX_CRYPTO_PCT:.0f}% (was {original:.1f}%); "
            f"{excess:.1f}pp moved to savings"
        )

    for cls in list(alloc.keys()):
        if cls in ("savings", "crypto"):
            continue
        if alloc[cls] > MAX_NON_SAVINGS_PCT:
            original = alloc[cls]
            excess = original - MAX_NON_SAVINGS_PCT
            alloc[cls] = MAX_NON_SAVINGS_PCT
            alloc["savings"] = alloc.get("savings", 0.0) + excess
            adjustments.append(
                f"{cls} capped at {MAX_NON_SAVINGS_PCT:.0f}% (was {original:.1f}%); "
                f"{excess:.1f}pp moved to savings"
            )

    alloc = _normalise(alloc)

    non_zero = [cls for cls, pct in alloc.items() if pct > 0]
    if len(non_zero) < MIN_NON_ZERO_CLASSES:
        adjustments.append(
            f"WARNING: only {len(non_zero)} non-zero asset classes "
            f"(recommended minimum: {MIN_NON_ZERO_CLASSES})"
        )

    return alloc, adjustments


def _normalise(allocation: dict) -> dict:
    """floor at 0, scale to 100%, round, then nudge the largest to fix rounding."""
    alloc = {k: max(v, 0.0) for k, v in allocation.items()}

    total = sum(alloc.values())
    if total <= 0:
        return {k: 0.0 for k in alloc}

    alloc = {k: (v / total) * 100 for k, v in alloc.items()}
    alloc = {k: round(v, 1) for k, v in alloc.items()}

    diff = 100.0 - sum(alloc.values())
    if diff != 0:
        largest = max(alloc, key=alloc.get)
        alloc[largest] = round(alloc[largest] + diff, 1)

    return alloc


def compute_allocation_audited(risk_profile: str, regime: str) -> tuple:
    """build the allocation and return it with a list of any adjustments made."""
    saa = SAA_TEMPLATES.get(risk_profile, SAA_TEMPLATES["Moderate"])
    taa = TAA_SHIFTS.get(regime, TAA_SHIFTS["Neutral"]).get(
        risk_profile, TAA_SHIFTS["Neutral"]["Moderate"]
    )

    raw = {cls: saa.get(cls, 0) + taa.get(cls, 0) for cls in ASSET_CLASSES}

    # conservatives never get crypto
    if risk_profile == "Conservative":
        raw["crypto"] = 0.0

    normalised = _normalise(raw)
    return _enforce_constraints(normalised, risk_profile)


def compute_allocation(risk_profile: str, regime: str) -> dict:
    """convenience wrapper that drops the adjustment list."""
    alloc, _ = compute_allocation_audited(risk_profile, regime)
    return alloc


# cost per unit of trading volume, 10 bps
TRANSACTION_COST_RATE = 0.001


def compute_turnover(prev_alloc: dict, new_alloc: dict) -> dict:
    """how much of the portfolio would change and roughly what it would cost."""
    classes = set(prev_alloc.keys()) | set(new_alloc.keys())
    l1 = sum(abs(float(new_alloc.get(c, 0)) - float(prev_alloc.get(c, 0))) for c in classes)
    turnover_pct = round(l1 / 2, 1)
    estimated_cost_pct = round(l1 * TRANSACTION_COST_RATE, 3)
    return {
        "portfolioTurnoverPct": turnover_pct,
        "estimatedCostPct": estimated_cost_pct,
    }


def get_all_regime_allocations(risk_profile: str) -> dict:
    """allocations for all 5 regimes for one risk profile."""
    regimes = ["Bull", "Bear", "High Volatility", "Neutral", "Recovery"]
    return {regime: compute_allocation(risk_profile, regime) for regime in regimes}


def blend_allocations_audited(risk_profile: str, regime_probs: dict) -> tuple:
    """blend per-regime allocations weighted by the regime probabilities."""
    regime_probs = {
        r: p for r, p in regime_probs.items()
        if r in TAA_SHIFTS and p and p > 0
    }

    total = sum(regime_probs.values())
    if total <= 0:
        return compute_allocation_audited(risk_profile, "Neutral")

    weights = {r: (p / total) for r, p in regime_probs.items()}

    blended: dict = {cls: 0.0 for cls in ASSET_CLASSES}
    for regime, w in weights.items():
        regime_alloc = compute_allocation(risk_profile, regime)
        for cls in ASSET_CLASSES:
            blended[cls] += w * regime_alloc.get(cls, 0.0)

    # blend rounding can put a tiny crypto value back in, zero it again
    if risk_profile == "Conservative":
        blended["crypto"] = 0.0

    normalised = _normalise(blended)
    return _enforce_constraints(normalised, risk_profile)


def blend_allocations(risk_profile: str, regime_probs: dict) -> dict:
    """convenience wrapper that drops the adjustment list."""
    alloc, _ = blend_allocations_audited(risk_profile, regime_probs)
    return alloc
