"""score and size individual tickers with a 3 factor model."""

import logging
from typing import Optional

import numpy as np
import pandas as pd

from services.regime_detection import fetch_prices
from shared.constants import REGIME_SELECTION_RULES

logger = logging.getLogger(__name__)

# below this many tickers per class the ranking is too noisy to trust
MIN_RELIABLE_UNIVERSE_SIZE = 8

FACTOR_WEIGHTS = {
    "momentum": 0.50,
    "quality": 0.35,
    "regime_fit": 0.15,
}

# per-position caps
MAX_POSITION_PCT_OF_CLASS = 50.0
MAX_POSITION_PCT_OF_TOTAL = 10.0

# expense ratio + spread for the etfs we know about
ETF_COST_DATA = {
    # broad market / growth
    "QQQ":  {"expense_ratio": 0.20, "bid_ask_spread": 0.02},
    "SPY":  {"expense_ratio": 0.09, "bid_ask_spread": 0.02},
    "VTI":  {"expense_ratio": 0.03, "bid_ask_spread": 0.02},
    "VUG":  {"expense_ratio": 0.04, "bid_ask_spread": 0.03},
    "XLK":  {"expense_ratio": 0.09, "bid_ask_spread": 0.03},
    "ARKK": {"expense_ratio": 0.75, "bid_ask_spread": 0.05},
    "SMH":  {"expense_ratio": 0.35, "bid_ask_spread": 0.05},
    "SCHD": {"expense_ratio": 0.06, "bid_ask_spread": 0.03},
    "VYM":  {"expense_ratio": 0.06, "bid_ask_spread": 0.03},
    "IXUS": {"expense_ratio": 0.07, "bid_ask_spread": 0.03},
    "VNQ":  {"expense_ratio": 0.12, "bid_ask_spread": 0.03},
    # bonds
    "AGG":  {"expense_ratio": 0.03, "bid_ask_spread": 0.02},
    "BND":  {"expense_ratio": 0.03, "bid_ask_spread": 0.02},
    "SHY":  {"expense_ratio": 0.15, "bid_ask_spread": 0.03},
    "TLT":  {"expense_ratio": 0.15, "bid_ask_spread": 0.03},
    "GOVT": {"expense_ratio": 0.05, "bid_ask_spread": 0.03},
    "LQD":  {"expense_ratio": 0.14, "bid_ask_spread": 0.03},
    "HYG":  {"expense_ratio": 0.48, "bid_ask_spread": 0.04},
    "TIPS": {"expense_ratio": 0.19, "bid_ask_spread": 0.03},
    "VCSH": {"expense_ratio": 0.04, "bid_ask_spread": 0.03},
    "SCHR": {"expense_ratio": 0.03, "bid_ask_spread": 0.03},
    # commodities
    "GLD":  {"expense_ratio": 0.40, "bid_ask_spread": 0.03},
    "SLV":  {"expense_ratio": 0.50, "bid_ask_spread": 0.04},
}

DEFAULT_BID_ASK_SPREAD = 0.05
DEFAULT_EXPENSE_RATIO = 0.30

CO_BONUS_BELOW_MEDIAN = 20.0
CO_PENALTY_ABOVE_MEDIAN = 10.0

# cost only matters where there's no real skill, so etfs and bonds
CO_FILTER_ASSET_CLASSES = ("etfs", "bonds")

# what to favour in each regime
REGIME_FACTOR_PREFERENCES = {
    "Bull": {
        "prefer_high_momentum": True,
        "prefer_low_volatility": False,
        "prefer_high_volume_trend": True,
    },
    "Bear": {
        "prefer_high_momentum": False,
        "prefer_low_volatility": True,
        "prefer_high_volume_trend": False,
    },
    "High Volatility": {
        "prefer_high_momentum": False,
        "prefer_low_volatility": True,
        "prefer_high_volume_trend": False,
    },
    "Neutral": {
        "prefer_high_momentum": True,
        "prefer_low_volatility": True,
        "prefer_high_volume_trend": True,
    },
    "Recovery": {
        # trend up but vol still high, lean towards quality names
        "prefer_high_momentum": True,
        "prefer_low_volatility": True,
        "prefer_high_volume_trend": True,
    },
}


def compute_momentum_12_1(monthly_prices: pd.Series) -> float:
    """12 month return, skip the last month so short-term noise doesn't dominate."""
    m = monthly_prices.dropna()
    if len(m) >= 13:
        return float(m.iloc[-2] / m.iloc[-13] - 1)
    if len(m) >= 7:
        return float(m.iloc[-2] / m.iloc[-7] - 1)
    return 0.0


def _fetch_ticker_metrics(ticker: str) -> Optional[dict]:
    """grab price data and compute the raw factor inputs for one ticker."""
    from datetime import date, timedelta

    end = date.today().strftime("%Y-%m-%d")
    start = (date.today() - timedelta(days=400)).strftime("%Y-%m-%d")

    prices = fetch_prices(ticker, start, end)
    if len(prices) < 60:
        return None

    close = prices["Close"]
    volume = prices.get("Volume", pd.Series(dtype=float))

    monthly = close.resample("ME").last().dropna()
    if len(monthly) < 6:
        return None

    momentum_12_1 = compute_momentum_12_1(monthly)

    # extra return windows for the ui only, not used in scoring
    mom_1m = float(monthly.pct_change(1).iloc[-1]) if len(monthly) >= 2 else 0
    mom_3m = float(monthly.pct_change(3).iloc[-1]) if len(monthly) >= 4 else 0
    mom_6m = float(monthly.pct_change(6).iloc[-1]) if len(monthly) >= 7 else 0
    mom_12m = float(monthly.pct_change(12).iloc[-1]) if len(monthly) >= 13 else mom_6m

    daily_returns = close.pct_change().dropna()
    volatility = float(daily_returns.std() * np.sqrt(252)) if len(daily_returns) > 20 else 0.3

    peak = close.cummax()
    drawdown = ((close - peak) / peak)
    max_drawdown = float(drawdown.min()) if len(drawdown) > 0 else -0.5

    if len(volume) > 60:
        monthly_vol = volume.resample("ME").mean().dropna()
        if len(monthly_vol) > 3 and monthly_vol.mean() > 0:
            volume_cv = float(monthly_vol.std() / monthly_vol.mean())
        else:
            volume_cv = 1.0
    else:
        volume_cv = 1.0

    monthly_returns = monthly.pct_change().dropna()
    recent = monthly_returns.iloc[-6:] if len(monthly_returns) >= 6 else monthly_returns
    trend_consistency = float((recent > 0).mean()) if len(recent) > 0 else 0.5

    if len(volume) > 60:
        monthly_volume = volume.resample("ME").mean().dropna()
        if len(monthly_volume) >= 12:
            vol_3m = monthly_volume.iloc[-3:].mean()
            vol_12m = monthly_volume.iloc[-12:].mean()
            volume_trend = float(vol_3m / vol_12m) if vol_12m > 0 else 1.0
        else:
            volume_trend = 1.0
    else:
        volume_trend = 1.0

    return {
        "ticker": ticker,
        "momentum_12_1": momentum_12_1,
        "momentum_1m": mom_1m,
        "momentum_3m": mom_3m,
        "momentum_6m": mom_6m,
        "momentum_12m": mom_12m,
        "volatility": volatility,
        "max_drawdown": max_drawdown,
        "volume_cv": volume_cv,
        "trend_consistency": trend_consistency,
        "volume_trend": volume_trend,
    }


def compute_cost_of_ownership(ticker: str) -> dict:
    """rough cost = half the spread + expense ratio."""
    data = ETF_COST_DATA.get(ticker)
    if data:
        expense = float(data["expense_ratio"])
        spread = float(data["bid_ask_spread"])
        is_estimate = False
    else:
        expense = DEFAULT_EXPENSE_RATIO
        spread = DEFAULT_BID_ASK_SPREAD
        is_estimate = True

    co = round(0.5 * spread + expense, 3)
    return {
        "ticker": ticker,
        "expense_ratio": expense,
        "bid_ask_spread": spread,
        "cost_of_ownership": co,
        "is_estimate": is_estimate,
    }


def apply_co_filter(scored_securities: list, asset_class: str) -> list:
    """bump cheap etfs/bonds up the ranking and push expensive ones down."""
    if asset_class not in CO_FILTER_ASSET_CLASSES:
        return scored_securities
    if len(scored_securities) < 2:
        return scored_securities

    cos = [compute_cost_of_ownership(s["ticker"]) for s in scored_securities]
    co_values = sorted(c["cost_of_ownership"] for c in cos)
    median_co = co_values[len(co_values) // 2]

    for s, c in zip(scored_securities, cos):
        s["cost_of_ownership"] = c["cost_of_ownership"]
        s["expense_ratio"] = c["expense_ratio"]
        if c["cost_of_ownership"] < median_co:
            adjustment = CO_BONUS_BELOW_MEDIAN
            s["co_adjustment"] = f"+{int(CO_BONUS_BELOW_MEDIAN)} (low cost)"
        elif c["cost_of_ownership"] > median_co:
            adjustment = -CO_PENALTY_ABOVE_MEDIAN
            s["co_adjustment"] = f"-{int(CO_PENALTY_ABOVE_MEDIAN)} (high cost)"
        else:
            adjustment = 0.0
            s["co_adjustment"] = "neutral"
        s["composite_score"] = round(max(0.0, min(100.0, s["composite_score"] + adjustment)), 1)

    scored_securities.sort(key=lambda x: x["composite_score"], reverse=True)
    return scored_securities


def _normalise_score(values: list, higher_is_better: bool = True) -> list:
    """rescale a list of numbers to 0-100 within the group."""
    if not values:
        return []
    arr = np.array(values, dtype=float)
    vmin, vmax = arr.min(), arr.max()
    if vmax == vmin:
        return [50.0] * len(values)
    normalised = (arr - vmin) / (vmax - vmin) * 100
    if not higher_is_better:
        normalised = 100 - normalised
    return normalised.tolist()


def score_securities(
    tickers: list,
    regime: str,
    asset_class: Optional[str] = None,
) -> list:
    """rank tickers within an asset class using the 3 factor model."""
    metrics = []
    for ticker in tickers:
        m = _fetch_ticker_metrics(ticker)
        if m is not None:
            metrics.append(m)

    if not metrics:
        return []

    # tiny universes give noisy ranks, return them but flag as unreliable
    universe_size = len(metrics)
    universe_reliable = (
        asset_class is None
        or universe_size >= MIN_RELIABLE_UNIVERSE_SIZE
    )
    if asset_class is not None and not universe_reliable:
        logger.warning(
            "[factor_scoring] Peer-relative ranking on '%s' with n=%d (<%d). "
            "Composite scores are still returned but per-class IC is "
            "statistically unreliable - treat top-N picks as best-effort.",
            asset_class, universe_size, MIN_RELIABLE_UNIVERSE_SIZE,
        )
    elif asset_class is not None:
        logger.info(
            "[factor_scoring] Peer-relative ranking on '%s' with n=%d tickers "
            "(reliable, n>=%d).",
            asset_class, universe_size, MIN_RELIABLE_UNIVERSE_SIZE,
        )

    regime_prefs = REGIME_FACTOR_PREFERENCES.get(regime, REGIME_FACTOR_PREFERENCES["Neutral"])

    # in bear or high vol regimes, low momentum is preferred (flip the sign)
    raw_momentum = [m["momentum_12_1"] for m in metrics]
    momentum_higher_better = regime_prefs["prefer_high_momentum"]
    momentum_scores = _normalise_score(raw_momentum, higher_is_better=momentum_higher_better)

    # quality combines volume stability, trend and small drawdowns
    raw_quality = []
    for m in metrics:
        vol_stability = max(0, 1 - m["volume_cv"])
        trend = m["trend_consistency"]
        dd_resilience = 1 + m["max_drawdown"]  # 0 to 1
        quality = 0.35 * vol_stability + 0.35 * trend + 0.30 * dd_resilience
        raw_quality.append(quality)

    quality_scores = _normalise_score(raw_quality, higher_is_better=True)

    # regime fit, start at 50 and add bonuses based on regime
    raw_regime_fit = []
    for m in metrics:
        fit = 50.0

        if regime == "Bull":
            if m["momentum_12_1"] > 0:
                fit += 25
            if m["volume_trend"] > 1.0:
                fit += 25

        elif regime == "Bear":
            if m["volatility"] < 0.20:
                fit += 25
            if m["max_drawdown"] > -0.15:
                fit += 25

        elif regime == "High Volatility":
            if m["volatility"] < 0.15:
                fit += 30
            if m["max_drawdown"] > -0.10:
                fit += 20

        elif regime == "Neutral":
            if m["trend_consistency"] > 0.5:
                fit += 15
            if m["volatility"] < 0.25:
                fit += 15
            if m["momentum_12_1"] > 0:
                fit += 10
            if m["volume_trend"] > 0.9:
                fit += 10

        elif regime == "Recovery":
            if m["volatility"] < 0.25:
                fit += 25
            if m["max_drawdown"] > -0.20:
                fit += 15
            if m["momentum_12_1"] > 0:
                fit += 5
            if m["trend_consistency"] > 0.5:
                fit += 5

        raw_regime_fit.append(min(fit, 100.0))

    regime_fit_scores = _normalise_score(raw_regime_fit, higher_is_better=True)

    results = []
    for i, m in enumerate(metrics):
        composite = (
            FACTOR_WEIGHTS["momentum"] * momentum_scores[i]
            + FACTOR_WEIGHTS["quality"] * quality_scores[i]
            + FACTOR_WEIGHTS["regime_fit"] * regime_fit_scores[i]
        )

        results.append({
            "ticker": m["ticker"],
            "composite_score": round(composite, 1),
            "factors": {
                "momentum": round(momentum_scores[i], 1),
                "quality": round(quality_scores[i], 1),
                "regime_fit": round(regime_fit_scores[i], 1),
            },
            "raw_metrics": {
                "momentum_12_1": round(m["momentum_12_1"] * 100, 2),
                "momentum_1m": round(m["momentum_1m"] * 100, 2),
                "momentum_3m": round(m["momentum_3m"] * 100, 2),
                "momentum_6m": round(m["momentum_6m"] * 100, 2),
                "volatility": round(m["volatility"] * 100, 2),
                "max_drawdown": round(m["max_drawdown"] * 100, 2),
                "trend_consistency": round(m["trend_consistency"] * 100, 1),
            },
            "asset_class": asset_class,
            "universe_size": universe_size,
            "universe_reliable": universe_reliable,
            "_volatility": m["volatility"],
        })

    results.sort(key=lambda x: x["composite_score"], reverse=True)
    return results


def apply_position_sizing(
    scored_securities: list,
    amount_gbp: float,
    top_n: int,
    asset_class_pct_of_portfolio: float = 100.0,
) -> list:
    """size each pick by 1/vol, respecting the per-position caps."""
    selected = scored_securities[:top_n]
    if not selected:
        return []

    inv_vols = []
    for s in selected:
        vol = s.get("_volatility", 0.3)
        inv_vols.append(1.0 / max(vol, 0.01))

    total_inv_vol = sum(inv_vols)
    if total_inv_vol == 0:
        weights = [1.0 / len(selected)] * len(selected)
    else:
        weights = [iv / total_inv_vol for iv in inv_vols]

    # work out the tighter of the two caps for this case
    intra_class_cap = MAX_POSITION_PCT_OF_CLASS / 100
    floor = 1.0 / len(selected)

    if asset_class_pct_of_portfolio > 0:
        portfolio_cap_in_class_terms = (
            MAX_POSITION_PCT_OF_TOTAL / asset_class_pct_of_portfolio
        )
        candidate = min(intra_class_cap, portfolio_cap_in_class_terms)
        effective_cap = candidate if candidate >= floor else intra_class_cap
    else:
        effective_cap = intra_class_cap

    weights = _apply_position_limits(weights, effective_cap)

    result = []
    for i, s in enumerate(selected):
        pct = round(weights[i] * 100, 1)
        amount = round(amount_gbp * weights[i], 2)

        item = {
            "ticker": s["ticker"],
            "composite_score": s["composite_score"],
            "factors": s["factors"],
            "amount_gbp": amount,
            "percentage": pct,
            "raw_metrics": s["raw_metrics"],
            "asset_class": s.get("asset_class"),
            "universe_size": s.get("universe_size"),
            "universe_reliable": s.get("universe_reliable"),
        }
        if "cost_of_ownership" in s:
            item["cost_of_ownership"] = s["cost_of_ownership"]
            item["expense_ratio"] = s.get("expense_ratio")
            item["co_adjustment"] = s.get("co_adjustment")
        result.append(item)

    return result


def _apply_position_limits(weights: list, max_weight: float) -> list:
    """clip weights at the cap and spread the excess across the others."""
    weights = list(weights)
    for _ in range(10):
        excess = 0
        uncapped_count = 0
        for i, w in enumerate(weights):
            if w > max_weight:
                excess += w - max_weight
                weights[i] = max_weight
            else:
                uncapped_count += 1

        if excess == 0 or uncapped_count == 0:
            break

        per_uncapped = excess / uncapped_count
        for i in range(len(weights)):
            if weights[i] < max_weight:
                weights[i] += per_uncapped

    total = sum(weights)
    if total > 0:
        weights = [w / total for w in weights]

    return weights
