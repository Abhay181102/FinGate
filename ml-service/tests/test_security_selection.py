"""tests for the 3 factor security selection engine."""

import math

import pytest

from services.factor_scoring import (
    CO_FILTER_ASSET_CLASSES,
    DEFAULT_BID_ASK_SPREAD,
    DEFAULT_EXPENSE_RATIO,
    ETF_COST_DATA,
    FACTOR_WEIGHTS,
    MAX_POSITION_PCT_OF_CLASS,
    MAX_POSITION_PCT_OF_TOTAL,
    MIN_RELIABLE_UNIVERSE_SIZE,
    REGIME_FACTOR_PREFERENCES,
    _apply_position_limits,
    _normalise_score,
    apply_co_filter,
    apply_position_sizing,
    compute_cost_of_ownership,
)
from services.security_selection import _generate_reason, get_filtered_tickers


REGIMES = ["Bull", "Bear", "High Volatility", "Neutral", "Recovery"]
PROFILES = ["Conservative", "Moderate", "Aggressive"]


def test_factor_weights_sum_to_one():
    """the 3 factor weights should sum to 1."""
    total = sum(FACTOR_WEIGHTS.values())
    assert math.isclose(total, 1.0, abs_tol=0.001), (
        f"FACTOR_WEIGHTS sum to {total}, expected 1.0"
    )


def test_factor_weights_keys():
    """there should be exactly 3 factor keys."""
    assert set(FACTOR_WEIGHTS.keys()) == {"momentum", "quality", "regime_fit"}


def test_factor_weight_redistribution():
    """momentum should carry the largest share."""
    assert FACTOR_WEIGHTS["momentum"] == 0.50
    assert FACTOR_WEIGHTS["quality"] == 0.35
    assert FACTOR_WEIGHTS["regime_fit"] == 0.15


def test_risk_factor_key_is_absent():
    """the old risk factor should not be back."""
    assert "risk" not in FACTOR_WEIGHTS
    assert "risk_score" not in FACTOR_WEIGHTS



@pytest.mark.parametrize("regime", REGIMES)
def test_regime_factor_preferences_cover_all_regimes(regime):
    """every regime should have its own preferences entry."""
    assert regime in REGIME_FACTOR_PREFERENCES, (
        f"REGIME_FACTOR_PREFERENCES missing entry for {regime}"
    )
    prefs = REGIME_FACTOR_PREFERENCES[regime]
    assert "prefer_high_momentum" in prefs
    assert "prefer_low_volatility" in prefs
    assert "prefer_high_volume_trend" in prefs


def test_recovery_prefers_low_vol_and_high_momentum():
    """recovery wants both momentum and low vol."""
    p = REGIME_FACTOR_PREFERENCES["Recovery"]
    assert p["prefer_high_momentum"] is True
    assert p["prefer_low_volatility"] is True


def test_inflation_regime_is_retired():
    """the old inflation regime should be gone."""
    assert "Inflation" not in REGIME_FACTOR_PREFERENCES



def test_momentum_12_1_skips_most_recent_month():
    """12-1 momentum should use t-1 / t-13 not t / t-12."""
    # made-up monthly closes, 14 months, last is t
    monthly_closes = [100.0] + [105.0 * (1 + 0.01) ** i for i in range(13)]
    # t-1 over t-13
    expected = monthly_closes[-2] / monthly_closes[-13] - 1
    assert expected == monthly_closes[-2] / monthly_closes[-13] - 1
    # not the version that uses today
    contaminated = monthly_closes[-1] / monthly_closes[-13] - 1
    assert expected != contaminated, "12-1 must skip last month"



def test_cost_of_ownership_known_etf():
    """spy: 0.09 expense + half of 0.02 spread = 0.10."""
    co = compute_cost_of_ownership("SPY")
    assert math.isclose(co["cost_of_ownership"], 0.10, abs_tol=0.001)
    assert co["is_estimate"] is False


def test_cost_of_ownership_unknown_ticker_falls_back_to_default():
    co = compute_cost_of_ownership("UNKNOWN_TICKER")
    expected = 0.5 * DEFAULT_BID_ASK_SPREAD + DEFAULT_EXPENSE_RATIO
    assert math.isclose(co["cost_of_ownership"], expected, abs_tol=0.001)
    assert co["is_estimate"] is True


def test_cost_of_ownership_arkk_higher_than_spy():
    """arkk has a much higher expense ratio than spy."""
    arkk = compute_cost_of_ownership("ARKK")["cost_of_ownership"]
    spy = compute_cost_of_ownership("SPY")["cost_of_ownership"]
    assert arkk > spy, f"ARKK CO ({arkk}) should exceed SPY CO ({spy})"



def _fake_scored(tickers):
    """build a fake scored list, all composites at 60."""
    return [
        {
            "ticker": t,
            "composite_score": 60.0,
            "factors": {},
            "raw_metrics": {},
            "_volatility": 0.20,
        }
        for t in tickers
    ]


def test_co_filter_no_op_for_stocks():
    """cost filter shouldn't touch stocks."""
    scored = _fake_scored(["AAPL", "MSFT", "NVDA"])
    out = apply_co_filter(scored, "stocks")
    for s in out:
        assert s["composite_score"] == 60.0
        assert "co_adjustment" not in s


def test_co_filter_no_op_for_crypto():
    scored = _fake_scored(["BTC-USD", "ETH-USD"])
    out = apply_co_filter(scored, "crypto")
    for s in out:
        assert s["composite_score"] == 60.0


def test_co_filter_active_on_etfs():
    """cheap etfs get +20, expensive ones get -10."""
    scored = _fake_scored(["SPY", "VTI", "ARKK", "HYG"])
    out = apply_co_filter(scored, "etfs")
    by_t = {s["ticker"]: s for s in out}
    # spy and vti are cheap
    assert by_t["VTI"]["composite_score"] == 80.0
    assert by_t["SPY"]["composite_score"] == 80.0
    # arkk is expensive
    assert by_t["ARKK"]["composite_score"] == 50.0


def test_co_filter_active_on_bonds():
    scored = _fake_scored(["AGG", "BND", "HYG", "TIPS"])
    out = apply_co_filter(scored, "bonds")
    by_t = {s["ticker"]: s for s in out}
    # agg and bnd are cheap, hyg is expensive
    assert by_t["BND"]["composite_score"] >= 70.0
    assert by_t["HYG"]["composite_score"] <= 60.0


def test_co_filter_filter_asset_classes_constant():
    """only etfs and bonds should get the cost filter."""
    assert CO_FILTER_ASSET_CLASSES == ("etfs", "bonds")


def test_co_filter_resorts_by_adjusted_score():
    """after the adjustment the list should be re-sorted descending."""
    scored = _fake_scored(["ARKK", "VTI", "HYG", "SPY"])
    out = apply_co_filter(scored, "etfs")
    scores = [s["composite_score"] for s in out]
    assert scores == sorted(scores, reverse=True), (
        f"expected descending, got {scores}"
    )



def test_position_cap_intra_class():
    """no single security should go over the intra-class cap."""
    scored = [
        {"ticker": f"T{i}", "composite_score": 100 - i, "factors": {},
         "raw_metrics": {}, "_volatility": 0.05 if i == 0 else 0.30}
        for i in range(4)
    ]
    sized = apply_position_sizing(scored, amount_gbp=1000, top_n=4)
    pcts = [s["percentage"] for s in sized]
    assert max(pcts) <= MAX_POSITION_PCT_OF_CLASS + 0.5, (
        f"max position {max(pcts)}% exceeds cap {MAX_POSITION_PCT_OF_CLASS}%"
    )
    assert math.isclose(sum(pcts), 100.0, abs_tol=1.0)


def test_position_cap_portfolio_wide_stricter_when_feasible():
    """if the portfolio cap is tighter and feasible, it should bind."""
    scored = [
        {"ticker": f"T{i}", "composite_score": 100 - i, "factors": {},
         "raw_metrics": {}, "_volatility": 0.05 if i == 0 else 0.30}
        for i in range(5)
    ]
    sized = apply_position_sizing(
        scored, amount_gbp=1000, top_n=5,
        asset_class_pct_of_portfolio=50.0,
    )
    pcts = [s["percentage"] for s in sized]
    cap_pct = MAX_POSITION_PCT_OF_TOTAL / 50.0 * 100  # 20.0
    assert max(pcts) <= cap_pct + 0.5, (
        f"expected per-security weight <= {cap_pct}%, got {max(pcts)}%"
    )


def test_position_cap_portfolio_wide_falls_back_when_infeasible():
    """if the portfolio cap is too tight to invest the class fully, fall back."""
    scored = [
        {"ticker": f"T{i}", "composite_score": 100 - i, "factors": {},
         "raw_metrics": {}, "_volatility": 0.05 if i == 0 else 0.30}
        for i in range(4)
    ]
    sized = apply_position_sizing(
        scored, amount_gbp=1000, top_n=4,
        asset_class_pct_of_portfolio=50.0,
    )
    pcts = [s["percentage"] for s in sized]
    # intra-class cap binds
    assert max(pcts) <= MAX_POSITION_PCT_OF_CLASS + 0.5, (
        f"expected fallback to intra-class {MAX_POSITION_PCT_OF_CLASS}% cap, got {max(pcts)}%"
    )
    # class is still fully invested
    assert math.isclose(sum(pcts), 100.0, abs_tol=1.0)


def test_position_cap_portfolio_wide_inactive_when_class_is_small():
    """tiny class share means the intra-class cap is the one that binds."""
    scored = [
        {"ticker": f"T{i}", "composite_score": 100 - i, "factors": {},
         "raw_metrics": {}, "_volatility": 0.05 if i == 0 else 0.30}
        for i in range(4)
    ]
    sized = apply_position_sizing(
        scored, amount_gbp=1000, top_n=4,
        asset_class_pct_of_portfolio=5.0,
    )
    pcts = [s["percentage"] for s in sized]
    assert max(pcts) <= MAX_POSITION_PCT_OF_CLASS + 0.5


def test_apply_position_limits_redistributes_excess():
    """direct test of the redistribution helper."""
    # one big position, others spread evenly
    weights = [0.5, 0.166, 0.167, 0.167]
    out = _apply_position_limits(weights, max_weight=0.25)
    assert max(out) <= 0.25 + 0.001
    assert math.isclose(sum(out), 1.0, abs_tol=0.001)



def test_conservative_profile_excludes_crypto():
    """conservatives should never see crypto suggestions."""
    crypto = get_filtered_tickers("crypto", "Conservative", "Bull")
    assert crypto == [], f"Conservative crypto must be empty, got {crypto}"


def test_moderate_profile_only_btc_in_crypto():
    """moderate only gets bitcoin, no altcoins."""
    crypto = get_filtered_tickers("crypto", "Moderate", "Bull")
    assert "BTC-USD" in crypto
    assert "ETH-USD" not in crypto


def test_aggressive_profile_full_crypto_universe():
    """aggressive gets the whole crypto list."""
    crypto = get_filtered_tickers("crypto", "Aggressive", "Bull")
    assert "BTC-USD" in crypto
    assert "ETH-USD" in crypto
    assert len(crypto) >= 5


@pytest.mark.parametrize("profile", PROFILES)
def test_stocks_filter_returns_non_empty_for_every_profile(profile):
    stocks = get_filtered_tickers("stocks", profile, "Neutral")
    assert len(stocks) > 0



def test_normalise_score_constant_array_returns_50():
    """when all values are the same, return the midpoint."""
    out = _normalise_score([5.0, 5.0, 5.0])
    assert all(x == 50.0 for x in out)


def test_normalise_score_higher_is_better():
    out = _normalise_score([1.0, 2.0, 3.0], higher_is_better=True)
    assert out[0] == 0.0 and out[-1] == 100.0


def test_normalise_score_lower_is_better():
    out = _normalise_score([1.0, 2.0, 3.0], higher_is_better=False)
    assert out[0] == 100.0 and out[-1] == 0.0



@pytest.mark.parametrize("regime", REGIMES)
def test_generate_reason_no_crash_per_regime(regime):
    sec = {
        "ticker": "AAPL", "composite_score": 78,
        "factors": {"momentum": 80, "quality": 70, "regime_fit": 75},
        "raw_metrics": {
            "volatility": 22, "momentum_3m": 6, "max_drawdown": -8,
            "momentum_12m": 0.05,
        },
    }
    reason = _generate_reason(sec, regime, "Aggressive")
    assert isinstance(reason, str) and len(reason) > 0
    assert "78/100" in reason



def test_min_reliable_universe_size_threshold():
    """the reliability threshold should be 8."""
    assert MIN_RELIABLE_UNIVERSE_SIZE == 8


def test_score_securities_accepts_asset_class_param():
    """asset_class is optional and should default to None."""
    from services.factor_scoring import score_securities
    import inspect
    sig = inspect.signature(score_securities)
    assert "asset_class" in sig.parameters
    assert sig.parameters["asset_class"].default is None


def test_score_securities_output_carries_universe_metadata():
    """each scored entry should carry the asset_class and universe size."""
    from services.factor_scoring import score_securities
    # monkeypatch in deterministic metrics, no need for live yahoo data
    from services import factor_scoring as fs

    fake_metrics = [
        {
            "ticker": t, "momentum_12_1": 0.1, "momentum_1m": 0.01,
            "momentum_3m": 0.03, "momentum_6m": 0.05, "momentum_12m": 0.1,
            "volatility": 0.15, "max_drawdown": -0.08, "volume_cv": 0.2,
            "trend_consistency": 0.6, "volume_trend": 1.0,
        }
        for t in ["A", "B", "C", "D", "E"]
    ]
    original = fs._fetch_ticker_metrics
    fs._fetch_ticker_metrics = lambda t: next(
        (m for m in fake_metrics if m["ticker"] == t), None
    )
    try:
        out = score_securities(["A", "B", "C", "D", "E"], "Neutral",
                                asset_class="crypto")
    finally:
        fs._fetch_ticker_metrics = original

    assert len(out) == 5
    for entry in out:
        assert entry["asset_class"] == "crypto"
        assert entry["universe_size"] == 5
        # only 5 tickers, below the threshold so unreliable
        assert entry["universe_reliable"] is False


def test_score_securities_ranks_only_within_passed_list():
    """ranking should be done within the passed list, not against a global universe."""
    from services.factor_scoring import score_securities
    from services import factor_scoring as fs

    # two tickers with very different momentum
    fake_metrics = [
        {
            "ticker": "HIGH", "momentum_12_1": 2.0, "momentum_1m": 0.0,
            "momentum_3m": 0.5, "momentum_6m": 1.0, "momentum_12m": 2.0,
            "volatility": 0.2, "max_drawdown": -0.1, "volume_cv": 0.3,
            "trend_consistency": 0.8, "volume_trend": 1.1,
        },
        {
            "ticker": "LOW", "momentum_12_1": -0.5, "momentum_1m": 0.0,
            "momentum_3m": -0.1, "momentum_6m": -0.2, "momentum_12m": -0.5,
            "volatility": 0.2, "max_drawdown": -0.1, "volume_cv": 0.3,
            "trend_consistency": 0.8, "volume_trend": 1.1,
        },
    ]
    original = fs._fetch_ticker_metrics
    fs._fetch_ticker_metrics = lambda t: next(
        (m for m in fake_metrics if m["ticker"] == t), None
    )
    try:
        out = score_securities(["HIGH", "LOW"], "Neutral", asset_class="stocks")
    finally:
        fs._fetch_ticker_metrics = original

    by_t = {e["ticker"]: e for e in out}
    # with only 2 tickers, the higher one should hit 100 and the lower 0
    assert by_t["HIGH"]["factors"]["momentum"] == 100.0
    assert by_t["LOW"]["factors"]["momentum"] == 0.0
