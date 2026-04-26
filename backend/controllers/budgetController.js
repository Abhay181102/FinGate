const FinancialProfile = require('../models/FinancialProfile');
const BudgetSnapshot = require('../models/BudgetSnapshot');
const budgetService = require('../services/budgetService');

const calculateBudgetBreakdown = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const budget = budgetService.calculateBudget(profile);

    res.status(200).json(budget);
  } catch (error) {
    next(error);
  }
};

const getSnapshot = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { month } = req.params;

    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400);
      throw new Error('Month must be in YYYY-MM format');
    }

    const snapshot = await BudgetSnapshot.findOne({ userId, month });
    if (!snapshot) {
      res.status(404);
      throw new Error(`No budget snapshot found for ${month}`);
    }

    res.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
};

const saveSnapshot = async (req, res, next) => {
  try {
    const userId = req.user._id;

    // default to this month if none was sent
    const now = new Date();
    const month = req.body.month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400);
      throw new Error('Month must be in YYYY-MM format');
    }

    // recompute the budget before saving
    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const budget = budgetService.calculateBudget(profile);

    const snapshot = await BudgetSnapshot.findOneAndUpdate(
      { userId, month },
      {
        $set: {
          incomeMonthly: budget.incomeMonthly,
          fixedExpenses: budget.fixedExpenses,
          emergencyFundContribution: budget.emergencyFundContribution,
          guiltFreeAllowance: budget.guiltFreeAllowance,
          investableAmount: budget.investableAmount,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    res.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
};

module.exports = { calculateBudgetBreakdown, getSnapshot, saveSnapshot };
