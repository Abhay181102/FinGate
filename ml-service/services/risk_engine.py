"""score risk from two angles, then combine them into one profile."""

from typing import Optional

from services.grable_lytton import score_subjective


# weights for the objective score, sums to 100
OBJECTIVE_WEIGHTS = {
    "age": 20,
    "time_horizon": 35,
    "debt": 20,
    "savings": 15,
    "knowledge": 10,
}


def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def score_objective(features: dict) -> dict:
    """0-100 capacity score from age, horizon, debt, savings, and knowledge."""
    age = float(features.get("age", 40))
    horizon = float(features.get("timeHorizonYears", 10))
    dti = float(features.get("debtToIncomeRatio", 0) or 0)
    sti = float(features.get("savingsToIncomeRatio", 0) or 0)
    knowledge = float(features.get("investmentKnowledgeScore", 3) or 3)

    age_ratio = _clamp((65 - age) / 30)            # full below 35, none at 65+
    horizon_ratio = _clamp((horizon - 2) / 18)     # full at 20 years
    debt_ratio = _clamp((0.5 - dti) / 0.5)         # full at no debt, none at 50% DTI
    savings_ratio = _clamp(sti / 1.0)              # full at 1 year of income saved
    knowledge_ratio = _clamp((knowledge - 1) / 4)  # 1 to 5 maps to 0 to 1

    components = {
        "age": round(age_ratio * OBJECTIVE_WEIGHTS["age"], 1),
        "time_horizon": round(horizon_ratio * OBJECTIVE_WEIGHTS["time_horizon"], 1),
        "debt": round(debt_ratio * OBJECTIVE_WEIGHTS["debt"], 1),
        "savings": round(savings_ratio * OBJECTIVE_WEIGHTS["savings"], 1),
        "knowledge": round(knowledge_ratio * OBJECTIVE_WEIGHTS["knowledge"], 1),
    }
    total = round(sum(components.values()), 1)

    return {"score": total, "components": components}


# spread above this triggers a penalty
INCONSISTENCY_THRESHOLD = 30.0

# blend leans towards the lower of the two scores
CONSERVATIVE_WEIGHT = 0.6
AGGRESSIVE_WEIGHT = 1.0 - CONSERVATIVE_WEIGHT

PENALTY_PER_EXCESS_POINT = 0.3
MAX_PENALTY = 10.0


def combine_scores(subjective: Optional[float], objective: float) -> dict:
    """blend the two scores, lean conservative, penalise big disagreements."""
    if subjective is None:
        return {
            "combined": round(objective, 1),
            "method": "objective-only",
            "penalty": 0.0,
            "spread": 0.0,
        }

    lower = min(subjective, objective)
    higher = max(subjective, objective)
    spread = higher - lower

    # apply the penalty at full precision, only round at the end
    base = CONSERVATIVE_WEIGHT * lower + AGGRESSIVE_WEIGHT * higher
    penalty = 0.0
    if spread > INCONSISTENCY_THRESHOLD:
        excess = spread - INCONSISTENCY_THRESHOLD
        penalty = min(MAX_PENALTY, excess * PENALTY_PER_EXCESS_POINT)
    combined_raw = _clamp(base - penalty, 0.0, 100.0)
    return {
        "combined": round(combined_raw, 1),
        "method": "dual-score",
        "penalty": round(penalty, 2),
        "spread": round(spread, 1),
    }


# cutoffs for the three profile bands
PROFILE_THRESHOLDS = {
    "conservative_upper": 40.0,
    "moderate_upper": 60.0,
}


def score_to_profile(score: float) -> str:
    if score < PROFILE_THRESHOLDS["conservative_upper"]:
        return "Conservative"
    if score < PROFILE_THRESHOLDS["moderate_upper"]:
        return "Moderate"
    return "Aggressive"


def _validate_features(features: dict) -> None:
    """reject silly numbers before they reach the scoring."""
    age = features.get("age")
    if age is None or float(age) <= 0:
        raise ValueError(f"age must be > 0 (got {age!r})")

    income = features.get("incomeMonthly")
    if income is not None and float(income) <= 0:
        raise ValueError(f"incomeMonthly must be > 0 (got {income!r})")

    expenses = features.get("fixedExpensesMonthly")
    if expenses is not None and float(expenses) < 0:
        raise ValueError(f"fixedExpensesMonthly must be >= 0 (got {expenses!r})")


def predict(features: dict, grable_answers: Optional[dict] = None) -> dict:
    """run the full risk profile pipeline and return the result + breakdown."""
    _validate_features(features)

    objective = score_objective(features)

    subjective_score: Optional[float] = None
    subjective_result = None
    grable_level: Optional[str] = None

    if grable_answers:
        subjective_result = score_subjective(grable_answers)
        if subjective_result["answered"] == 0:
            raise ValueError(
                "grable_answers provided but no valid question ids recognised "
                "(expected q1..q13). Either omit the questionnaire entirely "
                "or supply at least one valid answer."
            )
        subjective_score = subjective_result["normalized_score"]
        grable_level = subjective_result["level"]

    combined = combine_scores(subjective_score, objective["score"])
    profile = score_to_profile(combined["combined"])

    return {
        "riskProfile": profile,
        "profileScore": combined["combined"],
        "subjectiveScore": subjective_score,
        "objectiveScore": objective["score"],
        "scoringMethod": combined["method"],
        "consistencyPenalty": combined["penalty"],
        "grableLevel": grable_level,
        "breakdown": {
            "objectiveComponents": objective["components"],
            "subjectiveRaw": subjective_result["raw_score"] if subjective_result else None,
            "subjectivePerQuestion": subjective_result["per_question"] if subjective_result else None,
            "subjectiveAnswered": subjective_result["answered"] if subjective_result else 0,
            "spread": combined["spread"],
        },
    }
