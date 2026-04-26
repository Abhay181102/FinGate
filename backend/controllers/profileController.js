const FinancialProfile = require('../models/FinancialProfile');
const mlService = require('../services/mlService');

// changing any of these makes us recompute the risk score
const RECALC_FIELDS = [
  'age', 'incomeMonthly', 'fixedExpensesMonthly', 'existingSavings',
  'existingDebt', 'riskToleranceScore', 'investmentKnowledgeScore',
  'timeHorizonYears', 'financialGoals',
];

const getProfile = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const profile = await FinancialProfile.findOne({ userId });

    res.status(200).json({
      user: {
        _id: req.user._id,
        email: req.user.email,
        onboardingComplete: req.user.onboardingComplete,
        createdAt: req.user.createdAt,
      },
      financialProfile: profile || null,
    });
  } catch (error) {
    next(error);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const updates = req.body;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    // see if anything important actually changed
    const needsRecalc = RECALC_FIELDS.some(field => {
      if (updates[field] === undefined) return false;

      // goals is an array so compare them as sorted strings
      if (field === 'financialGoals') {
        const oldGoals = (profile.financialGoals || []).sort().join(',');
        const newGoals = (updates.financialGoals || []).sort().join(',');
        return oldGoals !== newGoals;
      }

      return updates[field] !== profile[field];
    });

    if (needsRecalc) {
      // merge new values over the existing profile before scoring
      const merged = {
        age: updates.age ?? profile.age,
        incomeMonthly: updates.incomeMonthly ?? profile.incomeMonthly,
        fixedExpensesMonthly: updates.fixedExpensesMonthly ?? profile.fixedExpensesMonthly,
        existingSavings: updates.existingSavings ?? profile.existingSavings,
        existingDebt: updates.existingDebt ?? profile.existingDebt,
        investmentKnowledgeScore: updates.investmentKnowledgeScore ?? profile.investmentKnowledgeScore,
        riskToleranceScore: updates.riskToleranceScore ?? profile.riskToleranceScore,
        timeHorizonYears: updates.timeHorizonYears ?? profile.timeHorizonYears,
        financialGoals: updates.financialGoals ?? profile.financialGoals,
      };

      const riskResult = await mlService.predictRiskProfile({
        age: merged.age,
        incomeMonthly: merged.incomeMonthly,
        fixedExpensesMonthly: merged.fixedExpensesMonthly,
        existingSavings: merged.existingSavings,
        existingDebt: merged.existingDebt,
        investmentKnowledgeScore: merged.investmentKnowledgeScore,
        riskToleranceScore: merged.riskToleranceScore,
        timeHorizonYears: merged.timeHorizonYears,
        numGoals: merged.financialGoals.length,
      });

      updates.riskProfile = riskResult.riskProfile;
      updates.profileScore = riskResult.profileScore;
      updates.lastRecalculatedAt = Date.now();
    }

    const updatedProfile = await FinancialProfile.findOneAndUpdate(
      { userId },
      { $set: updates },
      { new: true, runValidators: true }
    );

    res.status(200).json(updatedProfile);
  } catch (error) {
    next(error);
  }
};

module.exports = { getProfile, updateProfile };
