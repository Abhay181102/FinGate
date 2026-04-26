"""tests for the risk profiling engine."""

import math

import pytest

from services.risk_engine import (
    AGGRESSIVE_WEIGHT,
    CONSERVATIVE_WEIGHT,
    INCONSISTENCY_THRESHOLD,
    MAX_PENALTY,
    OBJECTIVE_WEIGHTS,
    PENALTY_PER_EXCESS_POINT,
    PROFILE_THRESHOLDS,
    combine_scores,
    predict,
    score_objective,
    score_to_profile,
)


# demo profiles, kept in sync with the seed file
ALICE_FEATURES = {
    "age": 22,
    "timeHorizonYears": 30,
    "debtToIncomeRatio": 0.0,
    "savingsToIncomeRatio": 800 / (2200 * 12),
    "investmentKnowledgeScore": 4,
    "incomeMonthly": 2200,
    "fixedExpensesMonthly": 1200,
}
ALICE_ANSWERS = {
    "q1": "A", "q2": "D", "q3": "D", "q4": "C", "q5": "C",
    "q6": "C", "q7": "C", "q8": "C", "q9": "B", "q10": "B",
    "q11": "C", "q12": "C", "q13": "C",
}

BOB_FEATURES = {
    "age": 35,
    "timeHorizonYears": 15,
    "debtToIncomeRatio": 3000 / (4500 * 12),
    "savingsToIncomeRatio": 5000 / (4500 * 12),
    "investmentKnowledgeScore": 3,
    "incomeMonthly": 4500,
    "fixedExpensesMonthly": 2500,
}
BOB_ANSWERS = {
    "q1": "B", "q2": "B", "q3": "B", "q4": "B", "q5": "B",
    "q6": "B", "q7": "B", "q8": "B", "q9": "A", "q10": "B",
    "q11": "B", "q12": "B", "q13": "B",
}

CAROL_FEATURES = {
    "age": 50,
    "timeHorizonYears": 10,
    "debtToIncomeRatio": 15000 / (7000 * 12),
    "savingsToIncomeRatio": 12000 / (7000 * 12),
    "investmentKnowledgeScore": 2,
    "incomeMonthly": 7000,
    "fixedExpensesMonthly": 4000,
}
CAROL_ANSWERS = {qid: "A" for qid in [f"q{i}" for i in range(1, 14)]}
CAROL_ANSWERS["q1"] = "D"  # matches the seed file


# demo user profile checks

def test_alice_maps_to_aggressive():
    """alice has a long horizon and high tolerance, should be aggressive."""
    result = predict(ALICE_FEATURES, ALICE_ANSWERS)
    assert result["riskProfile"] == "Aggressive"
    assert result["profileScore"] >= 60.0
    assert result["scoringMethod"] == "dual-score"
    assert result["grableLevel"] == "High tolerance for risk"


def test_bob_maps_to_moderate():
    """bob has middle-of-the-road answers and a small debt, should be moderate."""
    result = predict(BOB_FEATURES, BOB_ANSWERS)
    assert result["riskProfile"] == "Moderate"
    assert 40.0 <= result["profileScore"] < 60.0


def test_carol_maps_to_conservative():
    """carol picks the safest option for everything, should be conservative."""
    result = predict(CAROL_FEATURES, CAROL_ANSWERS)
    assert result["riskProfile"] == "Conservative"
    assert result["profileScore"] < 40.0
    assert result["grableLevel"] == "Low tolerance for risk"


def test_demo_users_produce_distinct_profiles():
    """each demo user should land in a different profile."""
    profiles = {
        predict(ALICE_FEATURES, ALICE_ANSWERS)["riskProfile"],
        predict(BOB_FEATURES, BOB_ANSWERS)["riskProfile"],
        predict(CAROL_FEATURES, CAROL_ANSWERS)["riskProfile"],
    }
    assert profiles == {"Aggressive", "Moderate", "Conservative"}


# profile band cutoffs

@pytest.mark.parametrize(
    "score,expected",
    [
        (0.0, "Conservative"),
        (39.9, "Conservative"),
        (39.99, "Conservative"),
        (40.0, "Moderate"),     # 40 falls into moderate
        (40.1, "Moderate"),
        (50.0, "Moderate"),
        (59.9, "Moderate"),
        (59.99, "Moderate"),
        (60.0, "Aggressive"),    # 60 falls into aggressive
        (60.1, "Aggressive"),
        (100.0, "Aggressive"),
    ],
)
def test_score_to_profile_boundaries(score, expected):
    """check the band edges, 40 is moderate and 60 is aggressive."""
    assert score_to_profile(score) == expected


def test_profile_thresholds_constants():
    """the thresholds shouldn't change without a product decision."""
    assert PROFILE_THRESHOLDS["conservative_upper"] == 40.0
    assert PROFILE_THRESHOLDS["moderate_upper"] == 60.0


def test_combine_scores_hits_lower_boundary():
    """if both scores are 40 the combined is exactly 40 (moderate)."""
    out = combine_scores(subjective=40.0, objective=40.0)
    assert out["combined"] == 40.0
    assert score_to_profile(out["combined"]) == "Moderate"


def test_combine_scores_hits_upper_boundary():
    """if both scores are 60 the combined is exactly 60 (aggressive)."""
    out = combine_scores(subjective=60.0, objective=60.0)
    assert out["combined"] == 60.0
    assert score_to_profile(out["combined"]) == "Aggressive"


# consistency penalty tests

def test_inconsistency_threshold_constant():
    """threshold should be 30 with a max penalty of 10."""
    assert INCONSISTENCY_THRESHOLD == 30.0
    assert MAX_PENALTY == 10.0
    assert PENALTY_PER_EXCESS_POINT == 0.3
    assert math.isclose(CONSERVATIVE_WEIGHT + AGGRESSIVE_WEIGHT, 1.0)
    assert CONSERVATIVE_WEIGHT == 0.6


def test_penalty_zero_when_spread_below_threshold():
    """spread under 30 should mean no penalty."""
    out = combine_scores(subjective=70.0, objective=50.0)
    assert out["spread"] == 20.0
    assert out["penalty"] == 0.0


def test_penalty_zero_when_spread_equals_threshold():
    """spread of exactly 30 should still be no penalty."""
    out = combine_scores(subjective=80.0, objective=50.0)
    assert out["spread"] == 30.0
    assert out["penalty"] == 0.0


def test_penalty_applies_above_threshold():
    """spread of 50 should give a penalty of 6."""
    out = combine_scores(subjective=90.0, objective=40.0)
    assert out["spread"] == 50.0
    assert math.isclose(out["penalty"], 6.0, abs_tol=0.01)


def test_penalty_caps_at_ten_on_maximal_spread():
    """maximum spread should hit the penalty cap."""
    out = combine_scores(subjective=100.0, objective=0.0)
    assert out["spread"] == 100.0
    assert out["penalty"] == MAX_PENALTY


def test_penalty_respects_cap_at_spread_that_would_exceed():
    """big spread should still cap at 10."""
    out = combine_scores(subjective=95.0, objective=25.0)
    assert out["spread"] == 70.0
    assert out["penalty"] == MAX_PENALTY


def test_weighted_blend_favours_lower_score():
    """blend leans toward the lower score."""
    out = combine_scores(subjective=80.0, objective=20.0)
    # spread is 60, excess 30, penalty 9
    # base = 0.6*20 + 0.4*80 = 44, combined = 44 - 9 = 35
    assert out["spread"] == 60.0
    assert math.isclose(out["penalty"], 9.0, abs_tol=0.01)
    assert math.isclose(out["combined"], 35.0, abs_tol=0.1)


# objective-only fallback

def test_predict_with_no_grable_answers_is_objective_only():
    """no questionnaire means we just use the objective score."""
    result = predict(ALICE_FEATURES, grable_answers=None)
    assert result["scoringMethod"] == "objective-only"
    assert result["subjectiveScore"] is None
    assert result["consistencyPenalty"] == 0.0
    assert result["grableLevel"] is None
    assert result["profileScore"] == result["objectiveScore"]


def test_predict_with_empty_grable_answers_is_objective_only():
    """an empty dict should also fall back to objective-only."""
    result = predict(ALICE_FEATURES, grable_answers={})
    assert result["scoringMethod"] == "objective-only"
    assert result["subjectiveScore"] is None


def test_predict_with_partial_grable_prorated():
    """a single answer should still work, scaled up to the full 13."""
    result = predict(ALICE_FEATURES, grable_answers={"q1": "A"})
    assert result["scoringMethod"] == "dual-score"
    assert result["subjectiveScore"] is not None
    # one answer worth 4 scaled up gives the maximum
    assert result["subjectiveScore"] == 100.0
    assert result["breakdown"]["subjectiveAnswered"] == 1


def test_predict_with_all_invalid_question_ids_raises():
    """all unknown question ids should raise rather than silently fall back."""
    with pytest.raises(ValueError, match="no valid question ids"):
        predict(ALICE_FEATURES, grable_answers={"q99": "A", "q100": "B"})


def test_predict_with_invalid_answer_letter_raises():
    """a letter outside A/B/C/D should raise."""
    answers = dict(ALICE_ANSWERS)
    answers["q1"] = "Z"
    with pytest.raises(ValueError, match="Invalid answer"):
        predict(ALICE_FEATURES, grable_answers=answers)


# silly inputs

def test_predict_rejects_non_positive_age():
    """age has to be greater than 0."""
    bad = dict(ALICE_FEATURES)
    bad["age"] = 0
    with pytest.raises(ValueError, match="age must be"):
        predict(bad)


def test_predict_rejects_negative_age():
    bad = dict(ALICE_FEATURES)
    bad["age"] = -5
    with pytest.raises(ValueError, match="age must be"):
        predict(bad)


def test_predict_rejects_non_positive_income_when_given():
    bad = dict(ALICE_FEATURES)
    bad["incomeMonthly"] = 0
    with pytest.raises(ValueError, match="incomeMonthly"):
        predict(bad)


def test_predict_rejects_negative_fixed_expenses():
    bad = dict(ALICE_FEATURES)
    bad["fixedExpensesMonthly"] = -10
    with pytest.raises(ValueError, match="fixedExpensesMonthly"):
        predict(bad)


def test_predict_minimum_adult_age():
    """young, long horizon, no debt, should score high."""
    features = {
        "age": 18, "timeHorizonYears": 40, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 0.5, "investmentKnowledgeScore": 5,
        "incomeMonthly": 2000, "fixedExpensesMonthly": 1000,
    }
    result = predict(features)
    assert result["riskProfile"] == "Aggressive"


def test_predict_near_retirement_age_caps_age_component():
    """over 65 should clamp the age component to 0."""
    features = {
        "age": 75, "timeHorizonYears": 5, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 1.0, "investmentKnowledgeScore": 3,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 1000,
    }
    obj = score_objective(features)
    assert obj["components"]["age"] == 0.0


def test_predict_zero_savings_zero_debt():
    """no savings and no debt should still work."""
    features = {
        "age": 30, "timeHorizonYears": 10, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 0.0, "investmentKnowledgeScore": 3,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 2000,
    }
    result = predict(features)
    obj = score_objective(features)
    assert obj["components"]["debt"] == float(OBJECTIVE_WEIGHTS["debt"])
    assert obj["components"]["savings"] == 0.0
    assert result["riskProfile"] in {"Conservative", "Moderate", "Aggressive"}


def test_predict_high_debt_exceeding_savings():
    """very high dti should zero out the debt component."""
    features = {
        "age": 30, "timeHorizonYears": 10, "debtToIncomeRatio": 0.8,
        "savingsToIncomeRatio": 0.1, "investmentKnowledgeScore": 3,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 2000,
    }
    obj = score_objective(features)
    assert obj["components"]["debt"] == 0.0


def test_predict_very_long_horizon_clamps():
    """very long horizon should clamp at the max."""
    features = {
        "age": 30, "timeHorizonYears": 40, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 0.5, "investmentKnowledgeScore": 3,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 2000,
    }
    obj = score_objective(features)
    assert obj["components"]["time_horizon"] == float(OBJECTIVE_WEIGHTS["time_horizon"])


def test_predict_short_horizon_zeros_component():
    """short horizon should zero out the horizon component."""
    features = {
        "age": 30, "timeHorizonYears": 1, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 0.5, "investmentKnowledgeScore": 3,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 2000,
    }
    obj = score_objective(features)
    assert obj["components"]["time_horizon"] == 0.0


@pytest.mark.parametrize(
    "knowledge,expected_component",
    [
        (1, 0.0),
        (5, float(OBJECTIVE_WEIGHTS["knowledge"])),
    ],
)
def test_predict_knowledge_extremes(knowledge, expected_component):
    """knowledge 1 and 5 are the extremes of the 1-5 scale."""
    features = {
        "age": 30, "timeHorizonYears": 10, "debtToIncomeRatio": 0.0,
        "savingsToIncomeRatio": 0.5, "investmentKnowledgeScore": knowledge,
        "incomeMonthly": 3000, "fixedExpensesMonthly": 2000,
    }
    obj = score_objective(features)
    assert obj["components"]["knowledge"] == expected_component


# output shape checks

EXPECTED_TOP_KEYS = {
    "riskProfile", "profileScore", "subjectiveScore", "objectiveScore",
    "scoringMethod", "consistencyPenalty", "grableLevel", "breakdown",
}
EXPECTED_BREAKDOWN_KEYS = {
    "objectiveComponents", "subjectiveRaw", "subjectivePerQuestion",
    "subjectiveAnswered", "spread",
}
EXPECTED_OBJECTIVE_COMPONENT_KEYS = {
    "age", "time_horizon", "debt", "savings", "knowledge",
}


def test_predict_output_contract_dual_score():
    """dual-score predict should return the full set of keys."""
    result = predict(ALICE_FEATURES, ALICE_ANSWERS)
    assert set(result.keys()) == EXPECTED_TOP_KEYS
    assert set(result["breakdown"].keys()) == EXPECTED_BREAKDOWN_KEYS
    assert set(result["breakdown"]["objectiveComponents"].keys()) == EXPECTED_OBJECTIVE_COMPONENT_KEYS


def test_predict_output_contract_objective_only():
    """objective-only predict returns the same keys, with subjective fields blank."""
    result = predict(ALICE_FEATURES)
    assert set(result.keys()) == EXPECTED_TOP_KEYS
    assert result["scoringMethod"] == "objective-only"
    assert result["subjectiveScore"] is None
    assert result["grableLevel"] is None
    assert result["breakdown"]["subjectiveRaw"] is None
    assert result["breakdown"]["subjectivePerQuestion"] is None
    assert result["breakdown"]["subjectiveAnswered"] == 0


def test_objective_weights_sum_to_100():
    """the 5 objective weights should add up to 100."""
    assert sum(OBJECTIVE_WEIGHTS.values()) == 100


def test_objective_score_bounded_0_to_100():
    """no combo of inputs should push the score outside 0-100."""
    for age in (18, 30, 50, 75):
        for horizon in (1, 10, 30, 40):
            for dti in (0.0, 0.3, 0.8):
                features = {
                    "age": age, "timeHorizonYears": horizon,
                    "debtToIncomeRatio": dti, "savingsToIncomeRatio": 0.5,
                    "investmentKnowledgeScore": 3,
                    "incomeMonthly": 3000, "fixedExpensesMonthly": 1500,
                }
                obj = score_objective(features)
                assert 0.0 <= obj["score"] <= 100.0


def test_conservative_saa_crypto_zero_regression():
    """conservative users must always have 0% crypto."""
    from shared.constants import STATIC_RISK_ALLOCATIONS
    assert STATIC_RISK_ALLOCATIONS["Conservative"]["crypto"] == 0.0


def test_predict_returns_populated_scoring_method():
    """scoringMethod should always be one of the two values."""
    r1 = predict(ALICE_FEATURES, ALICE_ANSWERS)
    r2 = predict(ALICE_FEATURES)
    assert r1["scoringMethod"] == "dual-score"
    assert r2["scoringMethod"] == "objective-only"


def test_predict_consistency_penalty_is_numeric():
    """consistencyPenalty should always be a float, even with no questionnaire."""
    r = predict(ALICE_FEATURES)
    assert isinstance(r["consistencyPenalty"], float)
    assert r["consistencyPenalty"] == 0.0


def test_predict_profile_score_one_decimal_precision():
    """profileScore should be rounded to 1 decimal."""
    r = predict(ALICE_FEATURES, ALICE_ANSWERS)
    assert r["profileScore"] == round(r["profileScore"], 1)


def test_score_objective_components_sum_matches_total():
    """the components should add up to the reported total."""
    result = score_objective(ALICE_FEATURES)
    component_sum = round(sum(result["components"].values()), 1)
    assert component_sum == result["score"]
