"""tests for the allocation engine."""

import math

import pytest

from services.allocation_engine import (
    MAX_CRYPTO_PCT,
    MAX_NON_SAVINGS_PCT,
    SAA_TEMPLATES,
    TAA_SHIFTS,
    _enforce_constraints,
    _normalise,
    blend_allocations,
    blend_allocations_audited,
    compute_allocation,
    compute_allocation_audited,
    get_all_regime_allocations,
)
from shared.constants import ASSET_CLASSES

PROFILES = ["Conservative", "Moderate", "Aggressive"]
REGIMES = ["Bull", "Bear", "High Volatility", "Neutral", "Recovery"]


# every regime/profile combo should sum to 100

@pytest.mark.parametrize("profile", PROFILES)
@pytest.mark.parametrize("regime", REGIMES)
def test_compute_allocation_sums_to_100(profile, regime):
    alloc = compute_allocation(profile, regime)
    total = sum(alloc.values())
    assert math.isclose(total, 100.0, abs_tol=0.01), (
        f"{profile}/{regime} sums to {total}, not 100"
    )


@pytest.mark.parametrize("profile", PROFILES)
def test_get_all_regime_allocations_each_sums_to_100(profile):
    all_allocs = get_all_regime_allocations(profile)
    assert set(all_allocs.keys()) == set(REGIMES)
    for regime, alloc in all_allocs.items():
        total = sum(alloc.values())
        assert math.isclose(total, 100.0, abs_tol=0.01), (
            f"{profile}/{regime} -> {total}"
        )



@pytest.mark.parametrize("regime", REGIMES)
def test_conservative_crypto_is_zero(regime):
    alloc = compute_allocation("Conservative", regime)
    assert alloc["crypto"] == 0.0, f"Conservative/{regime} crypto = {alloc['crypto']}, expected 0"


def test_conservative_crypto_zero_after_blend():
    """conservative should still get 0 crypto even after the regime blend."""
    # mix that would normally push crypto up in other profiles
    probs = {"Bull": 30, "Bear": 20, "Neutral": 30, "High Volatility": 10,
             "Recovery": 10}
    blended = blend_allocations("Conservative", probs)
    assert blended["crypto"] == 0.0, f"Blended Conservative crypto = {blended['crypto']}"



def test_normalise_already_balanced():
    inp = {"stocks": 50.0, "etfs": 30.0, "bonds": 20.0,
           "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    out = _normalise(inp)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


def test_normalise_floors_negatives_at_zero():
    inp = {"stocks": 30.0, "etfs": -10.0, "bonds": 50.0,
           "commodities": 20.0, "crypto": 0.0, "savings": 10.0}
    out = _normalise(inp)
    assert out["etfs"] == 0.0, "negatives should floor at 0"
    assert all(v >= 0.0 for v in out.values())
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


def test_normalise_scales_to_100_when_under():
    inp = {"stocks": 20.0, "etfs": 10.0, "bonds": 10.0,
           "commodities": 5.0, "crypto": 0.0, "savings": 5.0}  # sums to 50
    out = _normalise(inp)
    # each input should roughly double after scaling
    assert math.isclose(out["stocks"], 40.0, abs_tol=0.5)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


def test_normalise_all_zero_does_not_crash():
    inp = {cls: 0.0 for cls in ASSET_CLASSES}
    out = _normalise(inp)
    # all-zero input stays at zero, no NaN or division by zero
    assert all(math.isfinite(v) and v == 0.0 for v in out.values())


def test_normalise_single_asset():
    inp = {"stocks": 30.0, "etfs": 0.0, "bonds": 0.0,
           "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    out = _normalise(inp)
    assert math.isclose(out["stocks"], 100.0, abs_tol=0.01)
    assert sum(v for k, v in out.items() if k != "stocks") == 0.0



@pytest.mark.parametrize("profile", PROFILES)
def test_blend_uniform_sums_to_100(profile):
    probs = {r: 100.0 / 6 for r in REGIMES}
    out = blend_allocations(profile, probs)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


@pytest.mark.parametrize("profile", PROFILES)
def test_blend_concentrated_one_regime_matches_compute(profile):
    """if one regime has 100% probability the blend should match the single regime."""
    for regime in REGIMES:
        probs = {r: (100.0 if r == regime else 0.0) for r in REGIMES}
        blended = blend_allocations(profile, probs)
        single = compute_allocation(profile, regime)
        for cls in ASSET_CLASSES:
            assert math.isclose(blended[cls], single[cls], abs_tol=0.5), (
                f"{profile}/{regime} blended {cls}={blended[cls]} vs single={single[cls]}"
            )


@pytest.mark.parametrize("profile", PROFILES)
def test_blend_realistic_distribution_sums_to_100(profile):
    probs = {"Bull": 45, "Bear": 20, "Neutral": 30,
             "High Volatility": 5, "Recovery": 0}
    out = blend_allocations(profile, probs)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


def test_blend_zero_probs_falls_back_to_neutral():
    probs = {r: 0.0 for r in REGIMES}
    out = blend_allocations("Moderate", probs)
    neutral = compute_allocation("Moderate", "Neutral")
    for cls in ASSET_CLASSES:
        assert math.isclose(out[cls], neutral[cls], abs_tol=0.01)


def test_blend_unnormalised_probs_still_works():
    """raw probabilities that don't sum to 100 should still work."""
    probs = {"Bull": 7, "Bear": 3, "Neutral": 0, "High Volatility": 0,
             "Recovery": 0}  # sums to 10, not 100
    out = blend_allocations("Aggressive", probs)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)



@pytest.mark.parametrize("profile", PROFILES)
@pytest.mark.parametrize("regime", REGIMES)
def test_compute_allocation_all_nonneg(profile, regime):
    alloc = compute_allocation(profile, regime)
    for cls, pct in alloc.items():
        assert pct >= 0.0, f"{profile}/{regime} {cls}={pct} < 0"


@pytest.mark.parametrize("profile", PROFILES)
def test_blend_all_nonneg(profile):
    """blended allocations should never be negative whatever the mix."""
    test_mixes = [
        {"Bull": 100, **{r: 0 for r in REGIMES if r != "Bull"}},
        {r: 100.0 / len(REGIMES) for r in REGIMES},
        {"Bull": 50, "Bear": 50, "Neutral": 0, "High Volatility": 0,
         "Recovery": 0},
        {"Recovery": 80, "Bear": 20, "Bull": 0, "Neutral": 0,
         "High Volatility": 0},
    ]
    for mix in test_mixes:
        blended = blend_allocations(profile, mix)
        for cls, pct in blended.items():
            assert pct >= 0.0, f"{profile} {mix} -> {cls}={pct}"


def test_taa_shifts_have_all_regimes():
    """TAA_SHIFTS should have an entry for every regime."""
    for regime in REGIMES:
        assert regime in TAA_SHIFTS, f"Missing TAA_SHIFTS entry for {regime}"
    # the old Inflation label should no longer be there
    assert "Inflation" not in TAA_SHIFTS


def test_taa_shifts_cover_all_profiles_per_regime():
    for regime, profile_shifts in TAA_SHIFTS.items():
        for profile in PROFILES:
            assert profile in profile_shifts, f"{regime} missing {profile} TAA"


def test_neutral_taa_is_all_zero():
    """the neutral regime is the baseline so all tilts should be 0."""
    for profile in PROFILES:
        shift = TAA_SHIFTS["Neutral"][profile]
        for cls, pts in shift.items():
            assert pts == 0.0, f"Neutral/{profile} {cls} shift = {pts}, expected 0"


def test_saa_templates_sum_to_100():
    for profile, saa in SAA_TEMPLATES.items():
        total = sum(saa.values())
        assert math.isclose(total, 100.0, abs_tol=0.01), f"SAA {profile} sums to {total}"



def test_enforce_caps_single_asset_above_40():
    """50% stocks should be capped to 40% with the rest pushed to savings."""
    inp = {"stocks": 50.0, "etfs": 10.0, "bonds": 20.0,
           "commodities": 10.0, "crypto": 5.0, "savings": 5.0}
    out, adjustments = _enforce_constraints(inp, "Aggressive")
    assert out["stocks"] <= MAX_NON_SAVINGS_PCT + 0.01
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)
    assert any("stocks" in a and "capped at 40" in a for a in adjustments)


def test_enforce_caps_crypto_above_20():
    inp = {"stocks": 30.0, "etfs": 20.0, "bonds": 10.0,
           "commodities": 5.0, "crypto": 30.0, "savings": 5.0}
    out, adjustments = _enforce_constraints(inp, "Aggressive")
    assert out["crypto"] <= MAX_CRYPTO_PCT + 0.01
    assert any("crypto" in a and "capped at 20" in a for a in adjustments)


def test_enforce_zeros_conservative_crypto():
    inp = {"stocks": 10.0, "etfs": 10.0, "bonds": 30.0,
           "commodities": 15.0, "crypto": 10.0, "savings": 25.0}
    out, adjustments = _enforce_constraints(inp, "Conservative")
    assert out["crypto"] == 0.0
    assert any("Conservative crypto forced to 0" in a for a in adjustments)


def test_enforce_no_violations_no_adjustments():
    """input that doesn't break any cap should give an empty adjustments list."""
    inp = {"stocks": 25.0, "etfs": 25.0, "bonds": 20.0,
           "commodities": 10.0, "crypto": 5.0, "savings": 15.0}
    out, adjustments = _enforce_constraints(inp, "Moderate")
    assert adjustments == []
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)


def test_enforce_multiple_violations_all_logged():
    """if multiple caps are broken they should all be reported."""
    inp = {"stocks": 50.0, "etfs": 5.0, "bonds": 5.0,
           "commodities": 5.0, "crypto": 30.0, "savings": 5.0}
    out, adjustments = _enforce_constraints(inp, "Aggressive")
    assert out["stocks"] <= MAX_NON_SAVINGS_PCT + 0.01
    assert out["crypto"] <= MAX_CRYPTO_PCT + 0.01
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)
    assert len(adjustments) >= 2


def test_compute_allocation_audited_returns_tuple():
    alloc, adjustments = compute_allocation_audited("Moderate", "Bull")
    assert isinstance(alloc, dict)
    assert isinstance(adjustments, list)
    assert math.isclose(sum(alloc.values()), 100.0, abs_tol=0.01)


def test_compute_allocation_audited_all_cells_no_adjustments():
    """no profile/regime combo should trigger any adjustment with the current tables."""
    for profile in PROFILES:
        for regime in REGIMES:
            _alloc, adjustments = compute_allocation_audited(profile, regime)
            assert adjustments == [], (
                f"{profile}/{regime} unexpectedly triggered: {adjustments}"
            )


def test_blend_allocations_audited_returns_tuple():
    probs = {"Bull": 50, "Bear": 30, "Neutral": 20, "High Volatility": 0,
             "Recovery": 0}
    alloc, adjustments = blend_allocations_audited("Aggressive", probs)
    assert isinstance(alloc, dict)
    assert isinstance(adjustments, list)
    assert math.isclose(sum(alloc.values()), 100.0, abs_tol=0.01)


def test_legacy_compute_allocation_unchanged():
    """the simple wrapper should still return the same dict shape."""
    out = compute_allocation("Moderate", "Bull")
    assert isinstance(out, dict)
    assert set(out.keys()) == set(ASSET_CLASSES)
    assert math.isclose(sum(out.values()), 100.0, abs_tol=0.01)



from services.risk_checks import validate_portfolio  # noqa: E402


def test_validate_portfolio_returns_warnings_field():
    """the response should always have a warnings field, even if empty."""
    out = validate_portfolio(compute_allocation("Moderate", "Neutral"))
    assert "valid" in out
    assert "issues" in out
    assert "warnings" in out
    assert isinstance(out["warnings"], list)


def test_validate_portfolio_no_warning_when_equity_under_60():
    """40% equity is fine, no warning expected."""
    out = validate_portfolio(compute_allocation("Moderate", "Neutral"))
    assert not any("equity concentration" in w.lower() for w in out["warnings"])


def test_validate_portfolio_warns_when_equity_over_60():
    """65% equity should trigger the concentration warning."""
    alloc = {"stocks": 35.0, "etfs": 30.0, "bonds": 15.0,
             "commodities": 5.0, "crypto": 5.0, "savings": 10.0}
    out = validate_portfolio(alloc)
    assert any("equity concentration" in w.lower() for w in out["warnings"])
    assert any("65" in w for w in out["warnings"])


def test_validate_portfolio_warning_does_not_make_invalid():
    """warnings shouldn't flip valid to false."""
    alloc = {"stocks": 35.0, "etfs": 30.0, "bonds": 15.0,
             "commodities": 5.0, "crypto": 5.0, "savings": 10.0}
    out = validate_portfolio(alloc)
    assert out["valid"] is True
    assert len(out["warnings"]) > 0


def test_validate_portfolio_aggressive_bull_triggers_warning():
    """aggressive bull is intentionally equity heavy and should trip the warning."""
    alloc = compute_allocation("Aggressive", "Bull")
    equity = alloc["stocks"] + alloc["etfs"]
    assert equity > 60, f"Expected Aggressive/Bull > 60% equity, got {equity}"
    out = validate_portfolio(alloc)
    assert any("equity concentration" in w.lower() for w in out["warnings"])


def test_validate_portfolio_conservative_bull_no_warning():
    """conservative bull is well under the threshold, no warning."""
    alloc = compute_allocation("Conservative", "Bull")
    equity = alloc["stocks"] + alloc["etfs"]
    assert equity <= 60
    out = validate_portfolio(alloc)
    assert not any("equity concentration" in w.lower() for w in out["warnings"])



from services.allocation_engine import compute_turnover, TRANSACTION_COST_RATE  # noqa: E402


def test_turnover_identical_allocations_is_zero():
    a = compute_allocation("Moderate", "Bull")
    out = compute_turnover(a, a)
    assert out["portfolioTurnoverPct"] == 0.0
    assert out["estimatedCostPct"] == 0.0


def test_turnover_full_rotation_is_100_percent():
    """fully swapping the portfolio is a 100% turnover."""
    a = {"stocks": 100.0, "etfs": 0.0, "bonds": 0.0,
         "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    b = {"stocks": 0.0, "etfs": 0.0, "bonds": 100.0,
         "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    out = compute_turnover(a, b)
    # 200 trade volume, half is the turnover
    assert math.isclose(out["portfolioTurnoverPct"], 100.0, abs_tol=0.1)
    # cost is volume times the rate
    assert math.isclose(out["estimatedCostPct"], 200 * TRANSACTION_COST_RATE, abs_tol=0.001)


def test_turnover_partial_change():
    """shifting 10pp between two assets is a 10% turnover."""
    a = {"stocks": 50.0, "bonds": 50.0, "etfs": 0.0,
         "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    b = {"stocks": 40.0, "bonds": 60.0, "etfs": 0.0,
         "commodities": 0.0, "crypto": 0.0, "savings": 0.0}
    out = compute_turnover(a, b)
    assert math.isclose(out["portfolioTurnoverPct"], 10.0, abs_tol=0.1)
    assert math.isclose(out["estimatedCostPct"], 0.02, abs_tol=0.001)


def test_turnover_real_bull_to_bear_moderate():
    """real engine values, bull to bear should not be zero."""
    bull = compute_allocation("Moderate", "Bull")
    bear = compute_allocation("Moderate", "Bear")
    out = compute_turnover(bull, bear)
    assert out["portfolioTurnoverPct"] > 0
    assert out["estimatedCostPct"] > 0


def test_turnover_handles_missing_keys():
    a = {"stocks": 50.0, "bonds": 50.0}
    b = {"stocks": 30.0, "etfs": 20.0, "bonds": 50.0}
    out = compute_turnover(a, b)
    # missing keys should be treated as 0
    assert math.isclose(out["portfolioTurnoverPct"], 20.0, abs_tol=0.1)
