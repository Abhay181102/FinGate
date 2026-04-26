"""portfolio risk metrics, stress tests and diversification checks."""

import numpy as np
import pandas as pd
from typing import Optional

from services.regime_detection import fetch_prices
from shared.constants import ASSET_CLASSES, ASSET_TICKERS, SAVINGS_ANNUAL_RATE

SAVINGS_MONTHLY_RATE = (1 + SAVINGS_ANNUAL_RATE) ** (1 / 12) - 1

STRESS_PERIODS = {
    "2008_gfc": {"label": "2008 Financial Crisis", "start": "2007-10-01", "end": "2009-03-31"},
    "covid_2020": {"label": "COVID-19 Crash", "start": "2020-01-01", "end": "2020-04-30"},
    "bear_2022": {"label": "2022 Bear Market", "start": "2022-01-01", "end": "2022-10-31"},
}


def _fetch_daily_returns(start: str, end: str) -> pd.DataFrame:
    """daily returns for the asset class proxies, skipping anything that fails."""
    returns = {}
    for asset_class, ticker in ASSET_TICKERS.items():
        if ticker is None:
            continue
        try:
            prices = fetch_prices(ticker, start, end)
            if len(prices) > 1:
                returns[asset_class] = prices["Close"].pct_change().dropna()
        except Exception:
            continue

    if not returns:
        return pd.DataFrame()

    df = pd.DataFrame(returns)
    df = df.ffill().dropna()
    return df


def compute_portfolio_risk(allocation: dict) -> dict:
    """risk metrics for the allocation using the last 2 years."""
    from datetime import date, timedelta
    end = date.today().strftime("%Y-%m-%d")
    start = (date.today() - timedelta(days=730)).strftime("%Y-%m-%d")

    daily_returns = _fetch_daily_returns(start, end)
    if len(daily_returns) < 30:
        return _empty_risk_metrics()

    weights = {}
    for cls in ASSET_CLASSES:
        if cls in daily_returns.columns:
            weights[cls] = allocation.get(cls, 0) / 100

    savings_pct = allocation.get("savings", 0)
    if savings_pct > 0:
        daily_savings_rate = (1 + SAVINGS_ANNUAL_RATE) ** (1 / 252) - 1
        daily_returns["savings"] = daily_savings_rate
        weights["savings"] = savings_pct / 100

    available = [c for c in weights if c in daily_returns.columns and weights[c] > 0]
    if not available:
        return _empty_risk_metrics()

    w = np.array([weights[c] for c in available])
    w = w / w.sum()

    ret_matrix = daily_returns[available].values
    portfolio_daily = ret_matrix @ w

    var_95 = float(np.percentile(portfolio_daily, 5)) * 100  # 5th percentile

    ann_vol = float(np.std(portfolio_daily) * np.sqrt(252)) * 100
    ann_return = float(np.mean(portfolio_daily) * 252) * 100

    risk_free_daily = (1 + SAVINGS_ANNUAL_RATE) ** (1 / 252) - 1
    excess = portfolio_daily - risk_free_daily
    sharpe = float(np.mean(excess) / np.std(excess) * np.sqrt(252)) if np.std(excess) > 0 else 0

    cumulative = (1 + pd.Series(portfolio_daily)).cumprod()
    peak = cumulative.cummax()
    drawdown = (cumulative - peak) / peak
    max_dd = float(drawdown.min()) * 100

    # skip savings, it's a flat rate so the correlation is undefined
    corr_cols = [c for c in available if c != "savings"]
    corr_matrix = daily_returns[corr_cols].corr() if len(corr_cols) > 1 else pd.DataFrame()
    correlation = {}
    for i, c1 in enumerate(corr_cols):
        for j, c2 in enumerate(corr_cols):
            if i < j:
                val = corr_matrix.loc[c1, c2]
                if not np.isnan(val):
                    correlation[f"{c1}_vs_{c2}"] = round(float(val), 3)

    if len(corr_cols) > 1:
        corr_w = np.array([weights[c] for c in corr_cols])
        corr_w = corr_w / corr_w.sum() if corr_w.sum() > 0 else corr_w
        div_score = _compute_diversification_score(corr_w, corr_matrix.values)
    else:
        div_score = 0.0

    warnings = []
    if var_95 < -2.5:
        warnings.append(f"High daily VaR ({var_95:.1f}%) - potential for significant daily losses")
    if ann_vol > 25:
        warnings.append(f"High volatility ({ann_vol:.1f}%) - portfolio swings are wide")
    if max_dd < -30:
        warnings.append(f"Severe historical drawdown ({max_dd:.1f}%) - large peak-to-trough loss")
    if div_score < 40:
        warnings.append("Low diversification - consider spreading across more asset classes")

    return {
        "var_95_daily": round(var_95, 2),
        "annualised_volatility": round(ann_vol, 2),
        "annualised_return": round(ann_return, 2),
        "sharpe_ratio": round(sharpe, 2),
        "max_drawdown": round(max_dd, 2),
        "diversification_score": round(div_score, 1),
        "correlation": correlation,
        "warnings": warnings,
    }


def _compute_diversification_score(weights: np.ndarray, corr_matrix: np.ndarray) -> float:
    """0-100 score combining effective number of assets and average correlation."""
    n = len(weights)
    if n <= 1:
        return 0.0

    hhi = np.sum(weights ** 2)
    eff_n = 1 / hhi if hhi > 0 else 1

    mask = ~np.eye(n, dtype=bool)
    avg_corr = np.mean(corr_matrix[mask]) if n > 1 else 0

    # split 60 points for spread and 40 for low correlation
    eff_n_score = min((eff_n - 1) / 5 * 60, 60)
    corr_score = max((1 - avg_corr) * 40, 0)

    return min(eff_n_score + corr_score, 100)


def run_stress_tests(allocation: dict) -> dict:
    """run the allocation through past crisis periods and report the loss."""
    results = {}

    for key, period in STRESS_PERIODS.items():
        daily_returns = _fetch_daily_returns(period["start"], period["end"])
        if len(daily_returns) < 10:
            results[key] = {
                "label": period["label"],
                "return_pct": 0,
                "description": "Insufficient data",
            }
            continue

        weights = {}
        for cls in ASSET_CLASSES:
            if cls in daily_returns.columns:
                weights[cls] = allocation.get(cls, 0) / 100

        savings_pct = allocation.get("savings", 0)
        if savings_pct > 0:
            daily_savings_rate = (1 + SAVINGS_ANNUAL_RATE) ** (1 / 252) - 1
            daily_returns["savings"] = daily_savings_rate
            weights["savings"] = savings_pct / 100

        available = [c for c in weights if c in daily_returns.columns and weights[c] > 0]
        if not available:
            results[key] = {"label": period["label"], "return_pct": 0, "description": "No data"}
            continue

        w = np.array([weights[c] for c in available])
        w = w / w.sum()

        ret_matrix = daily_returns[available].values
        portfolio_daily = ret_matrix @ w
        total_return = float((1 + pd.Series(portfolio_daily)).prod() - 1) * 100

        if total_return < -30:
            desc = "Severe loss - portfolio would have been hit hard"
        elif total_return < -15:
            desc = "Significant loss - defensive tilt helped somewhat"
        elif total_return < -5:
            desc = "Moderate loss - diversification cushioned the impact"
        elif total_return < 0:
            desc = "Minor loss - portfolio held up well"
        else:
            desc = "Positive return - portfolio was resilient"

        results[key] = {
            "label": period["label"],
            "return_pct": round(total_return, 2),
            "description": desc,
        }

    return results


def validate_portfolio(allocation: dict) -> dict:
    """check for hard cap violations and softer warnings."""
    issues = []
    warnings = []

    for cls, pct in allocation.items():
        if pct > 40 and cls != "savings":
            issues.append(f"{cls} at {pct}% is too concentrated (max recommended: 40%)")

    if allocation.get("crypto", 0) > 20:
        issues.append(f"Crypto at {allocation['crypto']}% is very high risk (max recommended: 20%)")

    non_zero = [cls for cls, pct in allocation.items() if pct > 0]
    if len(non_zero) <= 2:
        issues.append("Only investing in 1-2 asset classes - very low diversification")

    # spy and qqq move together so adding them up gives the real equity weight
    equity_pct = float(allocation.get("stocks", 0)) + float(allocation.get("etfs", 0))
    if equity_pct > 60:
        warnings.append(
            f"High equity concentration: stocks + ETFs = {equity_pct:.1f}% "
            f"which represents concentrated US equity exposure"
        )

    return {
        "valid": len(issues) == 0,
        "issues": issues,
        "warnings": warnings,
    }


def _empty_risk_metrics() -> dict:
    """blank metrics for when there's no data."""
    return {
        "var_95_daily": 0,
        "annualised_volatility": 0,
        "annualised_return": 0,
        "sharpe_ratio": 0,
        "max_drawdown": 0,
        "diversification_score": 50,
        "correlation": {},
        "warnings": ["Insufficient market data to compute risk metrics"],
    }
