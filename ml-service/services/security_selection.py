"""filter, score and size the tickers we'll actually pick for each asset class."""

from services.factor_scoring import (
    apply_co_filter,
    apply_position_sizing,
    score_securities,
)
from shared.constants import (
    REGIME_SELECTION_RULES,
    RISK_SECURITY_FILTERS,
    SECURITY_UNIVERSE,
)


def get_filtered_tickers(
    asset_class: str, risk_profile: str, regime: str
) -> list:
    """tickers allowed for this combo of asset class, profile and regime."""
    filters = RISK_SECURITY_FILTERS.get(risk_profile, RISK_SECURITY_FILTERS["Moderate"])

    if asset_class == "stocks":
        allowed_styles = filters.get("stock_styles", ["quality"])
        all_stocks = SECURITY_UNIVERSE.get("stocks", {})
        tickers = []
        for style in allowed_styles:
            tickers.extend(all_stocks.get(style, []))
    elif asset_class == "etfs":
        tickers = filters.get("etfs", [])
    elif asset_class == "crypto":
        tickers = filters.get("crypto", [])
    elif asset_class == "commodities":
        tickers = filters.get("commodities", [])
    elif asset_class == "bonds":
        tickers = list(SECURITY_UNIVERSE.get("bonds", []))
    else:
        tickers = []

    return tickers


def screen_securities(
    asset_class: str,
    regime: str,
    risk_profile: str,
    amount_gbp: float,
    asset_class_pct_of_portfolio: float = 100.0,
) -> list:
    """score, rank and size the picks for one asset class."""
    tickers = get_filtered_tickers(asset_class, risk_profile, regime)
    if not tickers:
        return []

    # crypto and commodities only have 5 tickers so the ranking is noisy
    scored = score_securities(tickers, regime, asset_class=asset_class)
    if not scored:
        return []

    # cost matters for etfs and bonds, not for stocks or crypto
    scored = apply_co_filter(scored, asset_class)

    regime_rules = REGIME_SELECTION_RULES.get(regime, REGIME_SELECTION_RULES["Neutral"])
    top_n = regime_rules["top_n"]

    sized = apply_position_sizing(
        scored, amount_gbp, top_n,
        asset_class_pct_of_portfolio=asset_class_pct_of_portfolio,
    )

    result = []
    for sec in sized:
        sec["reason"] = _generate_reason(sec, regime, risk_profile)
        # turn the 0-100 score into a 0-1 confidence for the ui
        sec["confidence"] = round(sec["composite_score"] / 100, 4)
        result.append(sec)

    return result


def _generate_reason(sec: dict, regime: str, risk_profile: str) -> str:
    """short sentence explaining why this ticker was picked."""
    factors = sec.get("factors", {})
    ticker = sec["ticker"]
    score = sec["composite_score"]
    raw = sec.get("raw_metrics", {})

    parts = []

    if score >= 75:
        parts.append(f"Top-ranked ({score}/100)")
    elif score >= 50:
        parts.append(f"Strong score ({score}/100)")
    else:
        parts.append(f"Selected ({score}/100)")

    best_factor = max(factors, key=factors.get)
    best_value = factors[best_factor]
    factor_labels = {
        "momentum": "strong momentum",
        "quality": "high quality metrics",
        "regime_fit": f"good {regime.lower()} regime fit",
    }
    if best_value >= 70:
        parts.append(factor_labels.get(best_factor, best_factor))

    if regime == "Bear":
        vol = raw.get("volatility", 0)
        if vol < 15:
            parts.append("low volatility defensive pick")
    elif regime == "Bull":
        mom = raw.get("momentum_3m", 0)
        if mom > 5:
            parts.append(f"riding +{mom:.1f}% 3-month trend")
    elif regime == "High Volatility":
        dd = raw.get("max_drawdown", 0)
        if dd > -10:
            parts.append("minimal drawdown in volatile market")
    elif regime == "Recovery":
        vol = raw.get("volatility", 0)
        mom_3m = raw.get("momentum_3m", 0)
        if vol < 25 and mom_3m > 0:
            parts.append(f"recovery candidate - low vol + +{mom_3m:.1f}% 3m trend")
        elif mom_3m > 0:
            parts.append(f"positive {mom_3m:.1f}% 3m trend post-selloff")

    return ". ".join(parts) + "."
