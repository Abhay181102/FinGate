"""risk prediction endpoint."""

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from services import risk_engine
from services.grable_lytton import QUESTIONS as GL_QUESTIONS
from shared.feature_utils import compute_derived_features

logger = logging.getLogger(__name__)
router = APIRouter()


class GrableLyttonAnswers(BaseModel):
    """13 optional risk questionnaire answers, A/B/C/D each."""

    q1: Optional[str] = None
    q2: Optional[str] = None
    q3: Optional[str] = None
    q4: Optional[str] = None
    q5: Optional[str] = None
    q6: Optional[str] = None
    q7: Optional[str] = None
    q8: Optional[str] = None
    q9: Optional[str] = None
    q10: Optional[str] = None
    q11: Optional[str] = None
    q12: Optional[str] = None
    q13: Optional[str] = None


class RiskPredictRequest(BaseModel):
    age: int
    incomeMonthly: float
    fixedExpensesMonthly: float
    existingSavings: float = 0
    existingDebt: float = 0
    investmentKnowledgeScore: int = Field(ge=1, le=5)
    riskToleranceScore: int = Field(ge=1, le=5)
    timeHorizonYears: int
    numGoals: int
    grableLyttonAnswers: Optional[GrableLyttonAnswers] = None


class RiskPredictResponse(BaseModel):
    riskProfile: str
    profileScore: float
    # null if no questionnaire was supplied
    subjectiveScore: Optional[float] = None
    objectiveScore: Optional[float] = None
    scoringMethod: Optional[str] = None
    grableLevel: Optional[str] = None
    consistencyPenalty: Optional[float] = None
    breakdown: Optional[dict] = None


@router.post("/predict", response_model=RiskPredictResponse)
async def predict_risk(request: RiskPredictRequest):
    """run the risk engine and return the profile."""
    try:
        data = request.model_dump()
        derived = compute_derived_features(data)
        features_for_engine = {**data, **derived}

        gl_answers_dict: Optional[dict] = None
        if request.grableLyttonAnswers is not None:
            gl_dump = request.grableLyttonAnswers.model_dump(exclude_none=True)
            if gl_dump:
                gl_answers_dict = gl_dump
            else:
                # the field was sent but empty, reject instead of silently ignoring
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "grableLyttonAnswers supplied but no recognised question "
                        "ids (q1..q13) were present. Either omit the field to use "
                        "objective-only scoring, or supply at least one answer."
                    ),
                )

        try:
            decision = risk_engine.predict(features_for_engine, gl_answers_dict)
        except ValueError as ve:
            # bad input, surface as a 400
            raise HTTPException(status_code=400, detail=str(ve))

        return RiskPredictResponse(
            riskProfile=decision["riskProfile"],
            profileScore=decision["profileScore"],
            subjectiveScore=decision["subjectiveScore"],
            objectiveScore=decision["objectiveScore"],
            scoringMethod=decision["scoringMethod"],
            grableLevel=decision["grableLevel"],
            consistencyPenalty=decision["consistencyPenalty"],
            breakdown=decision["breakdown"],
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Risk prediction failed")
        raise HTTPException(status_code=500, detail=f"Risk prediction failed: {str(e)}")


@router.get("/questionnaire")
async def get_questionnaire():
    """return the 13 risk questions for the frontend."""
    return {
        "source": "Grable & Lytton (1999), Financial Services Review 8, 163-181",
        "questions": GL_QUESTIONS,
    }
