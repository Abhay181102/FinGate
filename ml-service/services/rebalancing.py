"""check how far each asset has drifted from target and suggest trades."""

from shared.constants import ASSET_CLASSES


DRIFT_THRESHOLD = 5.0  # percentage points


def detect_drift(
    current_allocation: dict,
    target_allocation: dict,
) -> list:
    """list asset classes that have drifted past the threshold."""
    alerts = []
    for cls in ASSET_CLASSES:
        current = current_allocation.get(cls, 0)
        target = target_allocation.get(cls, 0)
        drift = current - target

        if abs(drift) >= DRIFT_THRESHOLD:
            alerts.append({
                "asset_class": cls,
                "current_pct": round(current, 1),
                "target_pct": round(target, 1),
                "drift_pct": round(drift, 1),
                "direction": "overweight" if drift > 0 else "underweight",
            })

    alerts.sort(key=lambda x: abs(x["drift_pct"]), reverse=True)
    return alerts


def compute_rebalance_trades(
    current_allocation: dict,
    target_allocation: dict,
    portfolio_value: float,
) -> list:
    """work out the buy/sell trades to get back to target."""
    trades = []
    for cls in ASSET_CLASSES:
        current = current_allocation.get(cls, 0)
        target = target_allocation.get(cls, 0)
        diff = target - current

        if abs(diff) < 0.5:
            continue

        amount = abs(diff) / 100 * portfolio_value
        trades.append({
            "asset_class": cls,
            "action": "buy" if diff > 0 else "sell",
            "amount_gbp": round(amount, 2),
            "from_pct": round(current, 1),
            "to_pct": round(target, 1),
            "change_pct": round(diff, 1),
        })

    # sells first so the cash is there for the buys
    trades.sort(key=lambda x: (0 if x["action"] == "sell" else 1, -abs(x["change_pct"])))
    return trades


def estimate_rebalance_cost(trades: list, cost_per_trade_pct: float = 0.1) -> float:
    """rough cost in pounds for a set of trades."""
    total_traded = sum(t["amount_gbp"] for t in trades)
    return round(total_traded * cost_per_trade_pct / 100, 2)
