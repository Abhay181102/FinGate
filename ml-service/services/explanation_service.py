"""build a plain-english explanation of the allocation from a few templates."""

from shared.constants import REGIME_LABELS


def generate_explanation(
    regime: str,
    risk_profile: str,
    allocation: dict,
    financial_context: dict,
) -> str:
    """stitch together regime, profile and context into a paragraph."""
    parts = []

    regime_explanations = {
        "Bull": (
            "The market is currently in a **Bull** regime, characterised by rising "
            "prices and positive momentum. This is typically a favourable environment "
            "for growth-oriented assets."
        ),
        "Bear": (
            "The market is currently in a **Bear** regime, with declining prices and "
            "negative momentum. In this environment, the AI shifts towards defensive "
            "assets to protect your capital."
        ),
        "High Volatility": (
            "The market is experiencing **High Volatility**, with large price swings "
            "and uncertainty. The AI prioritises capital preservation, favouring bonds, "
            "commodities, and savings over equities."
        ),
        "Neutral": (
            "The market is in a **Neutral** regime with no strong directional trend. "
            "The AI takes a balanced approach, diversifying across asset classes."
        ),
    }
    parts.append(regime_explanations.get(regime, regime_explanations["Neutral"]))

    risk_explanations = {
        "Conservative": (
            "As a **Conservative** investor, your allocation emphasises capital "
            "preservation with higher weightings in bonds, commodities, and savings. "
            "Cryptocurrency exposure is minimised or eliminated."
        ),
        "Moderate": (
            "As a **Moderate** investor, your allocation balances growth potential "
            "with stability. You have meaningful equity exposure alongside bonds and "
            "commodities for diversification."
        ),
        "Aggressive": (
            "As an **Aggressive** investor, your allocation maximises growth potential "
            "with higher weightings in stocks, ETFs, and cryptocurrency. Bond and "
            "savings allocations are reduced but still present for diversification."
        ),
    }
    parts.append(risk_explanations.get(risk_profile, risk_explanations["Moderate"]))

    sorted_alloc = sorted(allocation.items(), key=lambda x: x[1], reverse=True)
    top_3 = sorted_alloc[:3]
    alloc_text = ", ".join([f"**{a[0]}** ({a[1]:.1f}%)" for a in top_3])
    parts.append(f"Your top allocations are: {alloc_text}.")

    debt_ratio = financial_context.get("debtToIncomeRatio", 0)
    ef_ratio = financial_context.get("emergencyFundRatio", 1)
    expense_ratio = financial_context.get("expenseToIncomeRatio", 0.5)

    adjustments = []
    if debt_ratio > 0.5:
        adjustments.append(
            "Your higher debt-to-income ratio has led to a more conservative tilt, "
            "with increased savings and bond allocations to ensure debt manageability."
        )
    elif debt_ratio > 0.25:
        adjustments.append(
            "Your moderate debt level has been factored in with a slight increase "
            "in safer assets."
        )

    if ef_ratio < 0.5:
        adjustments.append(
            "Since your emergency fund is below the recommended level, the allocation "
            "includes a higher savings component to help build this safety net."
        )

    if expense_ratio > 0.7:
        adjustments.append(
            "Your higher expense-to-income ratio means less room for risk, so the "
            "allocation leans towards more stable, liquid assets."
        )

    if adjustments:
        parts.append("**Adjustments based on your financial situation:** " + " ".join(adjustments))

    return "\n\n".join(parts)
