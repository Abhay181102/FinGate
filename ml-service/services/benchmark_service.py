"""backtest the model strategy against a handful of common baselines."""

import os
from datetime import datetime
from typing import Optional

import numpy as np
import pandas as pd

from services.allocation_engine import compute_allocation
from services.regime_detection import fetch_prices, detect_regime_for_date, MACRO_TICKERS
from shared.constants import (
    ASSET_CLASSES,
    ASSET_TICKERS,
    REGIME_LABELS,
    SAVINGS_ANNUAL_RATE,
)

SAVINGS_MONTHLY_RATE = (1 + SAVINGS_ANNUAL_RATE) ** (1 / 12) - 1


def _get_monthly_prices(
    tickers: dict, start_date: str, end_date: str
) -> pd.DataFrame:
    """fetch prices and resample to monthly close."""
    monthly_returns = {}

    for asset_class, ticker in tickers.items():
        if ticker is None:
            continue
        prices = fetch_prices(ticker, start_date, end_date)
        if len(prices) == 0:
            continue

        monthly = prices["Close"].resample("ME").last().dropna()
        monthly_returns[asset_class] = monthly.pct_change().dropna()

    if not monthly_returns:
        return pd.DataFrame()

    return pd.DataFrame(monthly_returns).dropna()


def _compute_portfolio_value(
    monthly_returns: pd.DataFrame,
    allocation: dict,
    initial_value: float = 1000,
) -> pd.Series:
    """portfolio value over time for a fixed weight allocation."""
    weights = pd.Series({
        k: v / 100 for k, v in allocation.items()
        if k in monthly_returns.columns
    })

    if "savings" in allocation and "savings" not in monthly_returns.columns:
        monthly_returns = monthly_returns.copy()
        monthly_returns["savings"] = SAVINGS_MONTHLY_RATE

    available = [c for c in weights.index if c in monthly_returns.columns]
    if not available:
        return pd.Series(dtype=float)

    w = weights[available]
    w = w / w.sum()

    portfolio_returns = (monthly_returns[available] * w).sum(axis=1)
    portfolio_value = initial_value * (1 + portfolio_returns).cumprod()
    return portfolio_value


def _compute_metrics(values: pd.Series) -> dict:
    """return, vol, sharpe and max drawdown from a value series."""
    if len(values) < 2:
        return {
            "totalReturn": 0, "annualisedReturn": 0,
            "volatility": 0, "sharpeRatio": 0, "maxDrawdown": 0,
        }

    total_return = (values.iloc[-1] / values.iloc[0] - 1) * 100
    n_years = len(values) / 12
    if n_years > 0 and values.iloc[0] > 0:
        cagr = ((values.iloc[-1] / values.iloc[0]) ** (1 / n_years) - 1) * 100
    else:
        cagr = 0

    monthly_returns = values.pct_change().dropna()
    vol = float(monthly_returns.std() * np.sqrt(12) * 100) if len(monthly_returns) > 1 else 0

    risk_free_monthly = SAVINGS_MONTHLY_RATE
    excess_returns = monthly_returns - risk_free_monthly
    sharpe = float(excess_returns.mean() / excess_returns.std() * np.sqrt(12)) if excess_returns.std() > 0 else 0

    peak = values.cummax()
    drawdown = (values - peak) / peak
    max_dd = float(drawdown.min() * 100)

    return {
        "totalReturn": round(total_return, 2),
        "annualisedReturn": round(cagr, 2),
        "volatility": round(vol, 2),
        "sharpeRatio": round(sharpe, 2),
        "maxDrawdown": round(max_dd, 2),
    }


def calculate_benchmark_comparison(
    risk_profile: str,
    ai_allocation: dict,
    start_date: str,
    end_date: str,
    hmm_model=None,
    state_map: dict = None,
    hmm_scaler=None,
) -> dict:
    """run the model and all the baselines and return per-strategy metrics."""
    monthly_returns = _get_monthly_prices(ASSET_TICKERS, start_date, end_date)
    if len(monthly_returns) == 0:
        return {"error": "No market data available for the selected period"}

    monthly_returns["savings"] = SAVINGS_MONTHLY_RATE

    initial = 1000

    # use the regime-aware version if we have an hmm, otherwise hold static
    if hmm_model is not None:
        ai_gross, ai_net = _compute_ai_dynamic(
            monthly_returns, risk_profile,
            hmm_model, state_map, initial,
            start_date, end_date,
            hmm_scaler=hmm_scaler,
        )
    else:
        ai_gross = _compute_portfolio_value(monthly_returns, ai_allocation, initial)
        ai_net = ai_gross

    sixty_forty = {k: 0 for k in ASSET_CLASSES}
    sixty_forty["stocks"] = 60
    sixty_forty["bonds"] = 40
    sixty_forty_values = _compute_portfolio_value(monthly_returns, sixty_forty, initial)

    equal_alloc = {k: 100 / len(ASSET_CLASSES) for k in ASSET_CLASSES}
    equal_values = _compute_portfolio_value(monthly_returns, equal_alloc, initial)

    risk_parity_values = _compute_risk_parity(
        monthly_returns, initial, start_date, end_date
    )

    ls80 = {k: 0 for k in ASSET_CLASSES}
    ls80["stocks"] = 80
    ls80["bonds"] = 20
    ls80_values = _compute_portfolio_value(monthly_returns, ls80, initial)

    ls40 = {k: 0 for k in ASSET_CLASSES}
    ls40["stocks"] = 40
    ls40["bonds"] = 60
    ls40_values = _compute_portfolio_value(monthly_returns, ls40, initial)

    all_strategies = {
        "AI Dynamic": ai_gross,
        "AI Dynamic (Net)": ai_net,
        "60/40 Portfolio": sixty_forty_values,
        "Equal Weight (1/N)": equal_values,
        "Risk Parity": risk_parity_values,
        "Vanguard LifeStrategy 80": ls80_values,
        "Vanguard LifeStrategy 40": ls40_values,
    }

    results = {}
    monthly_values = {}
    for name, values in all_strategies.items():
        if len(values) > 0:
            metrics = _compute_metrics(values)
            results[name] = metrics
            monthly_values[name] = [
                {"date": str(d.date()), "value": round(float(v), 2)}
                for d, v in values.items()
            ]

    regime_timeline = _build_regime_timeline(
        start_date, end_date, hmm_model, state_map, hmm_scaler=hmm_scaler
    )

    winners = _compute_winners(results)

    return {
        "strategies": results,
        "monthly_values": monthly_values,
        "regime_timeline": regime_timeline,
        "winners": winners,
    }


RISK_PARITY_LOOKBACK = 12
RISK_PARITY_TX_COST = 0.001
RISK_PARITY_VOL_FLOOR = 1e-4


def _compute_risk_parity(
    monthly_returns: pd.DataFrame,
    initial: float,
    start_date: str,
    end_date: str,
) -> pd.Series:
    """risk parity, weight each asset by 1 / trailing volatility."""
    if len(monthly_returns) == 0:
        return pd.Series(dtype=float)

    mr = monthly_returns.copy()
    shy_prices = fetch_prices("SHY", start_date, end_date)
    if len(shy_prices) > 0:
        shy_monthly = shy_prices["Close"].resample("ME").last().dropna()
        shy_returns = shy_monthly.pct_change().dropna()
        aligned = shy_returns.reindex(mr.index).fillna(SAVINGS_MONTHLY_RATE)
        mr["savings"] = aligned

    assets = list(mr.columns)
    n_months = len(mr)
    values: list[float] = []
    current_value = initial
    prev_weights: Optional[pd.Series] = None

    for i, date_idx in enumerate(mr.index):
        if i >= RISK_PARITY_LOOKBACK:
            window = mr.iloc[i - RISK_PARITY_LOOKBACK:i]
            vols = window.std()
        else:
            # not enough history yet, start equal weight
            vols = pd.Series({a: 1.0 for a in assets})

        inv_vols = 1.0 / vols.clip(lower=RISK_PARITY_VOL_FLOOR)
        weights = inv_vols / inv_vols.sum()

        tx_cost = 0.0
        if prev_weights is not None:
            turnover = (weights - prev_weights).abs().sum()
            tx_cost = turnover * RISK_PARITY_TX_COST
        prev_weights = weights

        month_return = float((mr.loc[date_idx] * weights).sum())
        current_value *= (1 + month_return - tx_cost)
        values.append(current_value)

    return pd.Series(values, index=mr.index)


def _fetch_macro_for_backtest(start_date: str, end_date: str) -> dict:
    """grab spy + macro data, plus extra warmup for the moving averages."""
    from datetime import datetime, timedelta

    try:
        start_dt = datetime.strptime(start_date, "%Y-%m-%d")
    except ValueError:
        start_dt = datetime.strptime(start_date[:10], "%Y-%m-%d")
    lookback_start = (start_dt - timedelta(days=500)).strftime("%Y-%m-%d")

    spy_prices = fetch_prices("SPY", lookback_start, end_date)
    macro = {"spy_df": spy_prices}
    ticker_map = {"^VIX": "vix_df", "^TNX": "tnx_df", "^IRX": "irx_df", "RSP": "rsp_df"}
    for ticker, key in ticker_map.items():
        macro[key] = fetch_prices(ticker, lookback_start, end_date)
    return spy_prices, macro


TRANSACTION_COST_PCT = 0.001
REGIME_CONFIRMATION_MONTHS = 2  # need this many same detections before switching


def _compute_ai_dynamic(
    monthly_returns: pd.DataFrame,
    risk_profile: str,
    hmm_model,
    state_map: dict,
    initial: float,
    start_date: str,
    end_date: str,
    hmm_scaler=None,
) -> tuple:
    """rebalance monthly based on the detected regime, returns gross and net."""
    spy_prices, macro_data = _fetch_macro_for_backtest(start_date, end_date)

    gross_value = initial
    net_value = initial
    gross_values = []
    net_values = []
    prev_weights = None

    confirmed_regime = "Neutral"
    detection_history = []

    for i, date_idx in enumerate(monthly_returns.index):
        if len(spy_prices) > 260:
            detected = detect_regime_for_date(
                spy_prices, str(date_idx.date()), hmm_model, state_map,
                macro_data=macro_data, scaler=hmm_scaler,
            )
        else:
            detected = "Neutral"
        detection_history.append(detected)

        if (
            detected != confirmed_regime
            and len(detection_history) >= REGIME_CONFIRMATION_MONTHS
            and all(r == detected for r in detection_history[-REGIME_CONFIRMATION_MONTHS:])
        ):
            confirmed_regime = detected

        regime_label = confirmed_regime

        allocation = compute_allocation(risk_profile, regime_label)

        weights = {}
        for cls in ASSET_CLASSES:
            if cls in monthly_returns.columns:
                weights[cls] = allocation.get(cls, 0) / 100

        if weights:
            total_w = sum(weights.values())
            if total_w > 0:
                weights = {k: v / total_w for k, v in weights.items()}

            turnover = 0
            if prev_weights is not None:
                for cls in weights:
                    turnover += abs(weights.get(cls, 0) - prev_weights.get(cls, 0))
            prev_weights = dict(weights)

            tx_cost = turnover * TRANSACTION_COST_PCT

            month_return = sum(
                monthly_returns.loc[date_idx, cls] * w
                for cls, w in weights.items()
                if cls in monthly_returns.columns
            )

            gross_value *= (1 + month_return)
            net_value *= (1 + month_return - tx_cost)

        gross_values.append(gross_value)
        net_values.append(net_value)

    return (
        pd.Series(gross_values, index=monthly_returns.index),
        pd.Series(net_values, index=monthly_returns.index),
    )


def _build_regime_timeline(
    start_date: str, end_date: str,
    hmm_model=None, state_map: dict = None,
    hmm_scaler=None,
) -> list:
    """list of (date, regime) pairs for the chart background bands."""
    if hmm_model is None or state_map is None:
        return []

    spy_prices, macro_data = _fetch_macro_for_backtest(start_date, end_date)
    if len(spy_prices) < 260:
        return []

    date_range = pd.date_range(start=start_date, end=end_date, freq="MS")

    timeline = []
    for d in date_range:
        regime = detect_regime_for_date(
            spy_prices, str(d.date()), hmm_model, state_map,
            macro_data=macro_data, scaler=hmm_scaler,
        )
        timeline.append({"date": str(d.date()), "regime": regime})

    return timeline


def _compute_winners(strategies: dict) -> dict:
    """find the best strategy for each metric."""
    if not strategies:
        return {}

    best_return = max(strategies.items(), key=lambda x: x[1].get("totalReturn", -999))
    best_sharpe = max(strategies.items(), key=lambda x: x[1].get("sharpeRatio", -999))
    lowest_drawdown = max(strategies.items(), key=lambda x: x[1].get("maxDrawdown", -999))

    return {
        "bestReturn": {"strategy": best_return[0], "value": best_return[1]["totalReturn"]},
        "bestSharpe": {"strategy": best_sharpe[0], "value": best_sharpe[1]["sharpeRatio"]},
        "lowestDrawdown": {"strategy": lowest_drawdown[0], "value": lowest_drawdown[1]["maxDrawdown"]},
    }
