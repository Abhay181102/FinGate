"""extra ratios used by the risk engine, shared with training."""


def compute_derived_features(data: dict) -> dict:
    """compute debt, savings and expense ratios."""
    annual_income = (data.get("incomeMonthly", 0) or 0) * 12
    if annual_income == 0:
        annual_income = 1

    monthly_income = data.get("incomeMonthly", 0) or 1

    return {
        "debtToIncomeRatio": (data.get("existingDebt", 0) or 0) / annual_income,
        "savingsToIncomeRatio": (data.get("existingSavings", 0) or 0) / annual_income,
        "expenseToIncomeRatio": (data.get("fixedExpensesMonthly", 0) or 0) / monthly_income,
    }
