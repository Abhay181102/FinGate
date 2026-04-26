const FinancialProfile = require('../models/FinancialProfile');
const budgetService = require('../services/budgetService');
const mlService = require('../services/mlService');

const getRecommendation = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    // gate check before asking the ml service
    const budget = budgetService.calculateBudget(profile);

    if (!budget.financialPriority.readyToInvest) {
      return res.status(200).json({
        gated: true,
        message: 'Complete your financial priorities first',
        roadmap: budget.financialPriority.roadmap,
        currentPhase: budget.financialPriority.currentPhase,
      });
    }

    const incomeMonthly = profile.incomeMonthly || 1;
    const { regimeOverride } = req.query;
    const requestData = {
      riskProfile: profile.riskProfile,
      timeHorizonYears: profile.timeHorizonYears,
      numGoals: profile.financialGoals.length,
      debtToIncomeRatio: profile.existingDebt / incomeMonthly,
      debtInterestRate: profile.debtInterestRate,
      emergencyFundRatio: profile.existingSavings / (profile.fixedExpensesMonthly || 1),
      investableRatio: budget.investableAmount / incomeMonthly,
      expenseToIncomeRatio: profile.fixedExpensesMonthly / incomeMonthly,
    };
    if (regimeOverride) {
      requestData.regimeOverride = regimeOverride;
    }
    const recommendation = await mlService.getInvestmentRecommendation(requestData);

    res.status(200).json({
      gated: false,
      ...recommendation,
      investableAmount: budget.investableAmount,
    });
  } catch (error) {
    next(error);
  }
};

const getPerformance = async (req, res, next) => {
  try {
    const { allocation, startDate, endDate } = req.body;

    if (!allocation || !startDate || !endDate) {
      res.status(400);
      throw new Error('allocation, startDate, and endDate are required');
    }

    const result = await mlService.getPerformance({
      allocation,
      startDate,
      endDate,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

const getComparison = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { start_date, end_date } = req.query;

    // check the dates first so the client gets a proper 400
    if (!start_date || !end_date) {
      res.status(400);
      throw new Error('start_date and end_date are required (YYYY-MM-DD)');
    }
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRe.test(start_date) || !dateRe.test(end_date)) {
      res.status(400);
      throw new Error('Dates must be in YYYY-MM-DD format');
    }
    const start = new Date(start_date);
    const end = new Date(end_date);
    const now = new Date();
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      res.status(400);
      throw new Error('Invalid date value');
    }
    if (start >= end) {
      res.status(400);
      throw new Error('start_date must be before end_date');
    }
    if (start > now) {
      res.status(400);
      throw new Error('start_date cannot be in the future');
    }

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const result = await mlService.getBenchmarkComparison({
      risk_profile: profile.riskProfile,
      start_date,
      end_date,
      time_horizon: profile.timeHorizonYears,
      num_goals: profile.financialGoals.length,
    });

    // reshape the ml response into the format the frontend wants
    const strategies = {};
    for (const [name, s] of Object.entries(result.strategies || {})) {
      strategies[name] = {
        total_return: s.totalReturn ?? 0,
        annualized_return: s.annualisedReturn ?? 0,
        volatility: s.volatility ?? 0,
        sharpe_ratio: s.sharpeRatio ?? 0,
        max_drawdown: s.maxDrawdown ?? 0,
      };
    }

    const monthly_values = [];
    const mv = result.monthly_values || {};
    if (mv && typeof mv === 'object') {
      const dateMap = {};
      for (const [stratName, entries] of Object.entries(mv)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          if (!dateMap[entry.date]) dateMap[entry.date] = { date: entry.date };
          dateMap[entry.date][stratName] = entry.value;
        }
      }
      monthly_values.push(
        ...Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date))
      );
    }

    const raw = result.winners || {};
    const winners = {
      best_return: raw.bestReturn ?? null,
      best_sharpe: raw.bestSharpe ?? null,
      lowest_drawdown: raw.lowestDrawdown ?? null,
    };

    res.status(200).json({
      strategies,
      monthly_values,
      regime_timeline: result.regime_timeline ?? [],
      winners,
      validation: result.validation ?? null,
      walkForwardValid: result.walkForwardValid ?? null,
      walkForwardWarning: result.walkForwardWarning ?? null,
    });
  } catch (error) {
    next(error);
  }
};

const getRegimeAllocations = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const result = await mlService.getRegimeAllocations({
      risk_profile: profile.riskProfile,
      time_horizon: profile.timeHorizonYears,
      num_goals: profile.financialGoals.length,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

const getSecurities = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { asset_class, regime, amount } = req.query;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const result = await mlService.getSecurities({
      asset_class,
      regime,
      risk_profile: profile.riskProfile,
      amount: amount || 1000,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

const getRiskMetrics = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { regime } = req.query;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const result = await mlService.getRiskMetrics({
      risk_profile: profile.riskProfile,
      regime: regime || undefined,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

const getRecommendationForDate = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { date } = req.query;

    if (!date) {
      res.status(400);
      throw new Error('date query parameter is required (YYYY-MM-DD)');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400);
      throw new Error('date must be in YYYY-MM-DD format');
    }

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const result = await mlService.getRecommendationForDate({
      date,
      riskProfile: profile.riskProfile,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getRecommendation,
  getPerformance,
  getComparison,
  getRegimeAllocations,
  getSecurities,
  getRiskMetrics,
  getRecommendationForDate,
};
