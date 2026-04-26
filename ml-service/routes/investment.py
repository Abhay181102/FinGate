"""investment endpoints."""

import logging
import os
from typing import Dict, List, Optional

import joblib
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, field_validator

from services.allocation_engine import (
    blend_allocations,
    blend_allocations_audited,
    compute_allocation,
    compute_allocation_audited,
    compute_turnover,
    get_all_regime_allocations,
)
from services.benchmark_service import calculate_benchmark_comparison
from services.explanation_service import generate_explanation
from services.regime_detection import detect_regime, fetch_prices
from services.rebalancing import detect_drift, compute_rebalance_trades, estimate_rebalance_cost
from services.risk_checks import compute_portfolio_risk, run_stress_tests, validate_portfolio
from services.security_selection import screen_securities
from shared.constants import REGIME_LABELS, RISK_PROFILES

VALID_REGIMES = {"Bull", "Bear", "Neutral", "High Volatility", "Recovery"}
VALID_RISK_PROFILES = {"Conservative", "Moderate", "Aggressive"}

router = APIRouter()


class RecommendRequest(BaseModel):
    riskProfile: str
    timeHorizonYears: int = 10
    numGoals: int = 2
    debtToIncomeRatio: float = 0
    debtInterestRate: float = 0
    emergencyFundRatio: float = 1.0
    investableRatio: float = 0.3
    expenseToIncomeRatio: float = 0.5
    regimeOverride: Optional[str] = None

    @field_validator("riskProfile")
    @classmethod
    def _check_risk_profile(cls, v: str) -> str:
        if v not in VALID_RISK_PROFILES:
            raise ValueError(
                f"riskProfile must be one of {sorted(VALID_RISK_PROFILES)}"
            )
        return v

    @field_validator("regimeOverride")
    @classmethod
    def _check_regime_override(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        if v not in VALID_REGIMES:
            raise ValueError(
                f"regimeOverride must be one of {sorted(VALID_REGIMES)}"
            )
        return v


class TurnoverEstimate(BaseModel):
    previousRegime: str
    newRegime: str
    portfolioTurnoverPct: float
    estimatedCostPct: float
    note: str


class AllocationResponse(BaseModel):
    detectedRegime: str
    allocation: Dict[str, float]
    explanation: str
    regimeProbabilities: Optional[Dict[str, float]] = None
    portfolioValidation: Optional[Dict] = None
    # true if the allocation is blended across regimes
    isBlended: Optional[bool] = None
    # any hard caps the engine had to apply
    constraintAdjustments: Optional[List[str]] = None
    # set when the user picks a regime in the simulator
    turnoverEstimate: Optional[TurnoverEstimate] = None
    # false when regime detection failed and we fell back to neutral
    isRegimeAvailable: Optional[bool] = None
    regimeError: Optional[str] = None


class PerformanceRequest(BaseModel):
    allocation: Dict[str, float]
    startDate: str
    endDate: str

    @field_validator("allocation")
    @classmethod
    def _check_allocation(cls, v: Dict[str, float]) -> Dict[str, float]:
        import math

        if not v:
            raise ValueError("allocation cannot be empty")
        for asset, weight in v.items():
            if not isinstance(weight, (int, float)) or math.isnan(weight) or math.isinf(weight):
                raise ValueError(f"allocation[{asset}] must be a finite number")
            if weight < 0:
                raise ValueError(f"allocation[{asset}] cannot be negative")
            if weight > 100:
                raise ValueError(f"allocation[{asset}] cannot exceed 100")
        total = sum(v.values())
        if total <= 0:
            raise ValueError("allocation weights sum to zero")
        if abs(total - 100) > 0.5:
            raise ValueError(
                f"allocation weights must sum to ~100 (got {total:.2f})"
            )
        return v

    @field_validator("startDate", "endDate")
    @classmethod
    def _check_date_format(cls, v: str) -> str:
        from datetime import datetime

        try:
            datetime.strptime(v, "%Y-%m-%d")
        except (ValueError, TypeError):
            raise ValueError(f"Date must be YYYY-MM-DD (got {v!r})")
        return v


class AssetPerformance(BaseModel):
    asset: str
    allocation: float
    returnPct: float
    weightedReturn: float


class PerformanceResponse(BaseModel):
    totalReturn: float
    assets: List[AssetPerformance]
    period: Dict[str, str]


# load the hmm pickle on first use and keep it in memory
_hmm_data = None
_hmm_walkforward_cache = {}

MODELS_DIR = os.path.join(os.path.dirname(__file__), "..", "models")
FULL_HISTORY_HMM_PATH = os.path.join(MODELS_DIR, "hmm_model.pkl")

# walk-forward pickles, used to avoid lookahead in backtests
WALK_FORWARD_MODELS = [
    (2007, "hmm_2007.pkl"),
    (2011, "hmm_2011.pkl"),
    (2015, "hmm_2015.pkl"),
    (2019, "hmm_2019.pkl"),
    (2021, "hmm_2021.pkl"),
]


def safe_load_hmm_pickle(path: str, fallback: str = FULL_HISTORY_HMM_PATH):
    """try to load a pickle, fall back to the full-history one if it fails."""
    if os.path.exists(path):
        try:
            return joblib.load(path)
        except Exception as e:
            logging.warning(
                f"[HMM] Failed to load {path}: "
                f"{e}. Falling back to "
                f"full-history model."
            )
    else:
        logging.warning(
            f"[HMM] Walk-forward pickle not "
            f"found: {path}. Falling back to "
            f"full-history model."
        )
    return joblib.load(fallback)


def get_hmm():
    """return the full-history hmm bundle."""
    global _hmm_data
    if _hmm_data is None:
        _hmm_data = safe_load_hmm_pickle(FULL_HISTORY_HMM_PATH)
    return _hmm_data["model"], _hmm_data["state_map"], _hmm_data.get("scaler")


def get_hmm_for_date(start_date: str):
    """return the latest hmm trained before start_date's year."""
    try:
        test_year = int(start_date[:4])
    except (ValueError, TypeError):
        model, state_map, scaler = get_hmm()
        return model, state_map, scaler, None

    eligible = [(yr, name) for yr, name in WALK_FORWARD_MODELS if yr < test_year]
    if not eligible:
        model, state_map, scaler = get_hmm()
        return model, state_map, scaler, None

    cutoff_year, filename = eligible[-1]
    if filename not in _hmm_walkforward_cache:
        path = os.path.join(MODELS_DIR, filename)
        _hmm_walkforward_cache[filename] = safe_load_hmm_pickle(path)
    data = _hmm_walkforward_cache[filename]
    return data["model"], data["state_map"], data.get("scaler"), cutoff_year


@router.post("/recommend", response_model=AllocationResponse)
async def recommend(request: RecommendRequest):
    """recommend an allocation, blended live or single-regime if overridden."""
    try:
        if request.riskProfile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {request.riskProfile}")

        # detect_regime returns a dict if it can't run, fall back to neutral
        _regime_result = detect_regime(include_probabilities=True)
        is_regime_available = True
        regime_error: Optional[str] = None
        if isinstance(_regime_result, dict):
            regime = _regime_result.get("regime", "Unavailable")
            regime_probs = _regime_result.get("probabilities", {})
            is_regime_available = _regime_result.get("isAvailable", False)
            regime_error = _regime_result.get("error")
            if regime == "Unavailable":
                regime = "Neutral"
        else:
            regime, regime_probs = _regime_result

        turnover_estimate: Optional[TurnoverEstimate] = None

        if request.regimeOverride and request.regimeOverride in REGIME_LABELS.values():
            effective_regime = request.regimeOverride
            allocation, constraint_adjustments = compute_allocation_audited(
                request.riskProfile, effective_regime
            )
            is_blended = False

            # estimate how much it would cost to switch to this regime
            live_allocation = blend_allocations(request.riskProfile, regime_probs)
            live_dominant = (
                max(regime_probs, key=regime_probs.get)
                if regime_probs else regime
            )
            turnover_data = compute_turnover(live_allocation, allocation)
            turnover_pct = turnover_data["portfolioTurnoverPct"]
            cost_pct = turnover_data["estimatedCostPct"]
            note = (
                f"Switching from {live_dominant} to {effective_regime} regime requires "
                f"~{turnover_pct:.1f}% portfolio rebalancing. "
                f"Estimated transaction cost: {cost_pct:.2f}% of portfolio value."
            )
            turnover_estimate = TurnoverEstimate(
                previousRegime=live_dominant,
                newRegime=effective_regime,
                portfolioTurnoverPct=turnover_pct,
                estimatedCostPct=cost_pct,
                note=note,
            )
        else:
            allocation, constraint_adjustments = blend_allocations_audited(
                request.riskProfile, regime_probs
            )
            effective_regime = max(regime_probs, key=regime_probs.get) if regime_probs else regime
            is_blended = True

        # soft warnings, hard caps were already applied inside the engine
        validation = validate_portfolio(allocation)

        financial_context = {
            "debtToIncomeRatio": request.debtToIncomeRatio,
            "emergencyFundRatio": request.emergencyFundRatio,
            "expenseToIncomeRatio": request.expenseToIncomeRatio,
        }
        explanation = generate_explanation(
            effective_regime, request.riskProfile, allocation, financial_context
        )

        return AllocationResponse(
            detectedRegime=effective_regime,
            allocation=allocation,
            explanation=explanation,
            regimeProbabilities=regime_probs,
            portfolioValidation=validation,
            isBlended=is_blended,
            constraintAdjustments=constraint_adjustments if constraint_adjustments else None,
            turnoverEstimate=turnover_estimate,
            isRegimeAvailable=is_regime_available,
            regimeError=regime_error,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Recommendation failed: {str(e)}")


@router.post("/performance", response_model=PerformanceResponse)
async def performance(request: PerformanceRequest):
    """work out how an allocation would have done historically."""
    try:
        from shared.constants import ASSET_TICKERS

        assets_result = []
        total_weighted = 0

        for asset_class, pct in request.allocation.items():
            ticker = ASSET_TICKERS.get(asset_class)
            if ticker is None:
                # savings has no ticker, use the flat annual rate
                months = _months_between(request.startDate, request.endDate)
                savings_return = ((1 + 0.045) ** (months / 12) - 1) * 100
                weighted = savings_return * (pct / 100)
                total_weighted += weighted
                assets_result.append(AssetPerformance(
                    asset=asset_class,
                    allocation=pct,
                    returnPct=round(savings_return, 2),
                    weightedReturn=round(weighted, 2),
                ))
                continue

            prices = fetch_prices(ticker, request.startDate, request.endDate)
            if len(prices) < 2:
                assets_result.append(AssetPerformance(
                    asset=asset_class, allocation=pct,
                    returnPct=0, weightedReturn=0,
                ))
                continue

            start_price = prices["Close"].iloc[0]
            end_price = prices["Close"].iloc[-1]
            ret = ((end_price / start_price) - 1) * 100
            weighted = ret * (pct / 100)
            total_weighted += weighted

            assets_result.append(AssetPerformance(
                asset=asset_class,
                allocation=pct,
                returnPct=round(float(ret), 2),
                weightedReturn=round(float(weighted), 2),
            ))

        return PerformanceResponse(
            totalReturn=round(total_weighted, 2),
            assets=assets_result,
            period={"start": request.startDate, "end": request.endDate},
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Performance calculation failed: {str(e)}")


class RecommendationForDateResponse(BaseModel):
    """allocation we would have suggested on a past date."""
    date: str
    regime: str
    probabilities: Dict[str, float]
    allocation: Dict[str, float]
    riskProfile: str
    pickleUsed: str
    cutoffYear: Optional[int] = None
    isWalkForward: bool


@router.get("/recommend-for-date", response_model=RecommendationForDateResponse)
async def recommend_for_date(
    date: str = Query(..., description="YYYY-MM-DD"),
    riskProfile: str = Query(..., description="Conservative|Moderate|Aggressive"),
):
    """time machine, returns the regime and allocation for a past date."""
    import pandas as pd
    from datetime import datetime, timedelta

    from services.feature_engineering import compute_hmm_features
    from services.regime_detection import _apply_scaler

    if riskProfile not in VALID_RISK_PROFILES:
        raise HTTPException(
            status_code=400,
            detail=f"riskProfile must be one of {sorted(VALID_RISK_PROFILES)}",
        )
    try:
        target_ts = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="date must be YYYY-MM-DD",
        )
    if target_ts > datetime.now():
        raise HTTPException(
            status_code=400,
            detail="date cannot be in the future",
        )
    if target_ts.year < 2001:
        raise HTTPException(
            status_code=400,
            detail="date must be 2001 or later (pre-2001 predates training data)",
        )

    model, state_map, scaler, cutoff_year = get_hmm_for_date(date)
    is_walk_forward = cutoff_year is not None
    if is_walk_forward:
        pickle_used = f"hmm_{cutoff_year}.pkl"
    else:
        pickle_used = "hmm_model.pkl"

    # need a good chunk of warmup for the long moving average
    warmup_days = 500
    start_date = (target_ts - timedelta(days=warmup_days)).strftime("%Y-%m-%d")
    end_date = target_ts.strftime("%Y-%m-%d")

    prices = fetch_prices("SPY", start_date, end_date)
    if len(prices) < 260:
        raise HTTPException(
            status_code=500,
            detail=(
                f"Insufficient price data for {date} "
                f"(got {len(prices)} rows, need 260+)"
            ),
        )

    macro_map = {
        "^VIX": "vix_df",
        "^TNX": "tnx_df",
        "^IRX": "irx_df",
        "RSP": "rsp_df",
    }
    macro_kwargs = {"spy_df": prices}
    for ticker, key in macro_map.items():
        macro_kwargs[key] = fetch_prices(ticker, start_date, end_date)

    ts = pd.Timestamp(date)
    historical_prices = prices[prices.index <= ts]
    sliced_macro = {}
    for key, df in macro_kwargs.items():
        sliced_macro[key] = df[df.index <= ts] if len(df) > 0 else df

    features = compute_hmm_features(historical_prices, **sliced_macro)
    if features is None or len(features) == 0:
        raise HTTPException(
            status_code=500,
            detail=(
                "Could not compute HMM features for that date "
                "(macro data may be missing)."
            ),
        )

    expected_features = model.n_features
    if hasattr(features, "shape") and features.shape[1] != expected_features:
        raise HTTPException(
            status_code=500,
            detail=(
                f"Feature dimension mismatch: got {features.shape[1]}, "
                f"pickle expects {expected_features}"
            ),
        )

    features_scaled = _apply_scaler(features, scaler)
    states = model.predict(features_scaled)
    last_state = int(states[-1])
    regime = state_map.get(last_state, "Neutral")

    # several hidden states can share a label, sum posteriors then round once
    posteriors = model.predict_proba(features_scaled)
    last_probs = posteriors[-1]
    raw_probs: Dict[str, float] = {}
    for state_idx, label in state_map.items():
        if state_idx < len(last_probs):
            raw_probs[label] = (
                raw_probs.get(label, 0.0)
                + float(last_probs[state_idx]) * 100.0
            )
    probabilities: Dict[str, float] = {
        label: round(v, 1) for label, v in raw_probs.items()
    }
    for label in REGIME_LABELS.values():
        if label not in probabilities:
            probabilities[label] = 0.0
    _prob_total = sum(probabilities.values())
    if abs(_prob_total - 100.0) > 0.1:
        logging.getLogger(__name__).warning(
            "recommend_for_date: probabilities sum to %.2f%% "
            "(expected ~100) - pickle=%s date=%s labels=%s",
            _prob_total, pickle_used, date,
            sorted(set(state_map.values())),
        )

    allocation, _adjustments = compute_allocation_audited(riskProfile, regime)

    return RecommendationForDateResponse(
        date=date,
        regime=regime,
        probabilities=probabilities,
        allocation=allocation,
        riskProfile=riskProfile,
        pickleUsed=pickle_used,
        cutoffYear=cutoff_year,
        isWalkForward=is_walk_forward,
    )


@router.post("/cache/refresh")
async def refresh_cache():
    """clear the regime cache and recompute it."""
    try:
        regime = detect_regime(force_refresh=True)
        return {"regime": regime, "message": "Cache refreshed"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/comparison")
async def comparison(
    risk_profile: str = Query(...),
    start_date: str = Query(...),
    end_date: str = Query(...),
    time_horizon: Optional[int] = Query(None, ge=1, le=100),
    num_goals: Optional[int] = Query(None, ge=0, le=20),
):
    """run the full backtest of the model vs all the baseline strategies."""
    try:
        if risk_profile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {risk_profile}")

        regime = detect_regime()
        if regime == "Unavailable":
            regime = "Neutral"
        ai_allocation = compute_allocation(risk_profile, regime)

        # use a hmm that only saw data before the test starts
        hmm_model, state_map, hmm_scaler, cutoff_year = get_hmm_for_date(start_date)

        result = calculate_benchmark_comparison(
            risk_profile=risk_profile,
            ai_allocation=ai_allocation,
            start_date=start_date,
            end_date=end_date,
            hmm_model=hmm_model,
            state_map=state_map,
            hmm_scaler=hmm_scaler,
        )

        result["validation"] = {
            "walkForward": cutoff_year is not None,
            "hmmTrainingEnd": f"{cutoff_year}-12-31" if cutoff_year else "2024-12-31",
            "method": (
                f"HMM trained on data ending {cutoff_year}-12-31 (pre-test). "
                "Allocation and factor scoring use point-in-time rules only."
            ) if cutoff_year else (
                "No walk-forward model available for this period - using full-history HMM."
            ),
        }

        # warn the frontend if the backtest could leak future info
        result["walkForwardValid"] = cutoff_year is not None
        if cutoff_year is None:
            result["walkForwardWarning"] = (
                "Walk-forward note: backtest predates "
                "earliest walk-forward cutoff (2007). "
                "Full-history model used - minor "
                "lookahead bias possible for "
                "pre-2007 periods."
            )
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Comparison failed: {str(e)}")


@router.get("/regime-allocations")
async def regime_allocations(
    risk_profile: str = Query(...),
    time_horizon: int = Query(default=10),
    num_goals: int = Query(default=2),
):
    """return the allocation for every regime for one risk profile."""
    try:
        if risk_profile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {risk_profile}")

        allocations = get_all_regime_allocations(risk_profile)

        return {"riskProfile": risk_profile, "allocations": allocations}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/securities")
async def securities(
    asset_class: str = Query(...),
    regime: str = Query(default=None),
    risk_profile: str = Query(...),
    amount: float = Query(default=1000, ge=0, le=1e9),
):
    """pick the top tickers for one asset class."""
    try:
        if risk_profile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {risk_profile}")

        valid_classes = ["stocks", "etfs", "bonds", "commodities", "crypto"]
        if asset_class not in valid_classes:
            raise HTTPException(status_code=400, detail=f"Invalid asset class: {asset_class}. Must be one of {valid_classes}")

        if regime is None:
            regime = detect_regime()
            if regime == "Unavailable":
                regime = "Neutral"
        elif regime not in VALID_REGIMES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid regime: {regime}. Must be one of {sorted(VALID_REGIMES)}",
            )

        result = screen_securities(asset_class, regime, risk_profile, amount)
        return {
            "asset_class": asset_class,
            "regime": regime,
            "risk_profile": risk_profile,
            "amount_gbp": amount,
            "securities": result,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Security screening failed: {str(e)}")


@router.get("/risk-metrics")
async def risk_metrics(
    risk_profile: str = Query(...),
    regime: str = Query(default=None),
):
    """portfolio risk metrics + stress tests."""
    try:
        if risk_profile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {risk_profile}")

        if regime is None:
            regime = detect_regime()
            if regime == "Unavailable":
                regime = "Neutral"

        allocation = compute_allocation(risk_profile, regime)

        metrics = compute_portfolio_risk(allocation)
        stress = run_stress_tests(allocation)
        validation = validate_portfolio(allocation)

        return {
            "risk_profile": risk_profile,
            "regime": regime,
            "allocation": allocation,
            "risk_metrics": metrics,
            "stress_tests": stress,
            "validation": validation,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Risk metrics failed: {str(e)}")


@router.post("/rebalance")
async def rebalance(
    current_allocation: Dict[str, float],
    risk_profile: str = Query(...),
    regime: str = Query(default=None),
    portfolio_value: float = Query(default=10000),
):
    """check drift vs the target and suggest trades."""
    try:
        if risk_profile not in RISK_PROFILES:
            raise HTTPException(status_code=400, detail=f"Invalid risk profile: {risk_profile}")

        if regime is None:
            regime = detect_regime()
            if regime == "Unavailable":
                regime = "Neutral"

        target = compute_allocation(risk_profile, regime)
        drift_alerts = detect_drift(current_allocation, target)
        trades = compute_rebalance_trades(current_allocation, target, portfolio_value)
        cost = estimate_rebalance_cost(trades)

        return {
            "current_allocation": current_allocation,
            "target_allocation": target,
            "drift_alerts": drift_alerts,
            "trades": trades,
            "estimated_cost_gbp": cost,
            "needs_rebalance": len(drift_alerts) > 0,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Rebalance calculation failed: {str(e)}")


def _months_between(start: str, end: str) -> int:
    from datetime import datetime
    d1 = datetime.strptime(start, "%Y-%m-%d")
    d2 = datetime.strptime(end, "%Y-%m-%d")
    return (d2.year - d1.year) * 12 + (d2.month - d1.month)
