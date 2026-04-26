const FinancialProfile = require('../models/FinancialProfile');
const SavingsRecord = require('../models/SavingsRecord');
const emergencyFundService = require('../services/emergencyFundService');

const getOverview = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const target = emergencyFundService.calculateTarget(
      profile.fixedExpensesMonthly,
      profile.riskProfile
    );
    const current = profile.existingSavings;
    const status = emergencyFundService.getStatus(current, target);
    const monthlyContribution = emergencyFundService.getMonthlyContribution(
      profile.incomeMonthly,
      profile.riskProfile
    );
    const months = emergencyFundService.monthsToTarget(current, target, monthlyContribution);

    res.status(200).json({
      target,
      current,
      status,
      monthlyContribution,
      monthsToTarget: months === Infinity ? null : months,
    });
  } catch (error) {
    next(error);
  }
};

const getHistory = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const records = await SavingsRecord.find({ userId }).sort({ month: 1 });

    res.status(200).json(records);
  } catch (error) {
    next(error);
  }
};

const updateSavings = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { totalSavedAmount, month } = req.body;

    if (totalSavedAmount === undefined || totalSavedAmount === null) {
      res.status(400);
      throw new Error('totalSavedAmount is required');
    }

    // default to this month
    const now = new Date();
    const recordMonth = month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    if (!/^\d{4}-\d{2}$/.test(recordMonth)) {
      res.status(400);
      throw new Error('Month must be in YYYY-MM format');
    }

    const profile = await FinancialProfile.findOne({ userId });
    if (!profile) {
      res.status(404);
      throw new Error('Financial profile not found. Please complete onboarding.');
    }

    const target = emergencyFundService.calculateTarget(
      profile.fixedExpensesMonthly,
      profile.riskProfile
    );
    const status = emergencyFundService.getStatus(totalSavedAmount, target);

    // create or update the record for this month
    const record = await SavingsRecord.findOneAndUpdate(
      { userId, month: recordMonth },
      {
        $set: {
          totalSavedAmount,
          emergencyFundTarget: target,
          emergencyFundCurrent: totalSavedAmount,
          emergencyFundStatus: status,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    // only sync the profile balance if this is the newest record
    // otherwise backfilling an old month would overwrite the current value
    const latest = await SavingsRecord.findOne({ userId }).sort({ month: -1 }).select('month');
    if (latest && latest.month === recordMonth) {
      await FinancialProfile.findOneAndUpdate(
        { userId },
        { $set: { existingSavings: totalSavedAmount } },
        { runValidators: true }
      );
    }

    res.status(200).json(record);
  } catch (error) {
    next(error);
  }
};

module.exports = { getOverview, getHistory, updateSavings };
