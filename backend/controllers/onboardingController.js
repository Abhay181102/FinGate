const FinancialProfile = require('../models/FinancialProfile');
const User = require('../models/User');
const mlService = require('../services/mlService');

const submitOnboarding = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const {
      age,
      incomeMonthly,
      fixedExpensesMonthly,
      existingSavings,
      existingDebt,
      debtRepaymentYears,
      debtInterestRate,
      investmentKnowledgeScore,
      riskToleranceScore,
      financialGoals,
      timeHorizonYears,
      grableLyttonAnswers,
    } = req.body;

    // make sure the basics are there
    if (!age || !incomeMonthly || !fixedExpensesMonthly ||
        !investmentKnowledgeScore || !riskToleranceScore ||
        !financialGoals || !timeHorizonYears) {
      res.status(400);
      throw new Error('All required fields must be provided');
    }

    if (!Array.isArray(financialGoals) || financialGoals.length === 0) {
      res.status(400);
      throw new Error('At least one financial goal is required');
    }

    // ask the ml service to score the risk profile
    const riskResult = await mlService.predictRiskProfile({
      age,
      incomeMonthly,
      fixedExpensesMonthly,
      existingSavings: existingSavings || 0,
      existingDebt: existingDebt || 0,
      investmentKnowledgeScore,
      riskToleranceScore,
      timeHorizonYears,
      numGoals: financialGoals.length,
      grableLyttonAnswers: grableLyttonAnswers || null,
    });

    // upsert the profile, save all the scoring fields too
    const profile = await FinancialProfile.findOneAndUpdate(
      { userId },
      {
        $set: {
          age,
          incomeMonthly,
          fixedExpensesMonthly,
          existingSavings: existingSavings || 0,
          existingDebt: existingDebt || 0,
          debtRepaymentYears: debtRepaymentYears || 0,
          debtInterestRate: debtInterestRate || 0,
          investmentKnowledgeScore,
          riskToleranceScore,
          financialGoals,
          timeHorizonYears,
          riskProfile: riskResult.riskProfile,
          profileScore: riskResult.profileScore,
          grableLyttonAnswers: grableLyttonAnswers || undefined,
          grableLyttonRawScore: riskResult.breakdown?.subjectiveRaw ?? undefined,
          grableLyttonLevel: riskResult.grableLevel ?? undefined,
          subjectiveScore: riskResult.subjectiveScore ?? undefined,
          objectiveScore: riskResult.objectiveScore ?? undefined,
          scoringMethod: riskResult.scoringMethod ?? undefined,
          consistencyPenalty: riskResult.consistencyPenalty ?? undefined,
          lastRecalculatedAt: Date.now(),
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    // flag the user as done with onboarding
    await User.findByIdAndUpdate(userId, { onboardingComplete: true });

    res.status(200).json({
      message: 'Onboarding complete',
      riskProfile: profile.riskProfile,
      profileScore: profile.profileScore,
      subjectiveScore: riskResult.subjectiveScore ?? null,
      objectiveScore: riskResult.objectiveScore ?? null,
      scoringMethod: riskResult.scoringMethod ?? null,
      grableLevel: riskResult.grableLevel ?? null,
      consistencyPenalty: riskResult.consistencyPenalty ?? null,
      breakdown: riskResult.breakdown ?? null,
    });
  } catch (error) {
    next(error);
  }
};

const getOnboardingStatus = async (req, res, next) => {
  try {
    res.status(200).json({
      onboardingComplete: req.user.onboardingComplete,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { submitOnboarding, getOnboardingStatus };
