// how many months of expenses each profile should keep
const TARGET_MULTIPLIERS = {
  Conservative: 6,
  Moderate: 4,
  Aggressive: 3,
};

// share of income to put into the ef each month
const CONTRIBUTION_RATES = {
  Conservative: 0.20,
  Moderate: 0.15,
  Aggressive: 0.10,
};

// full ef target = expenses x months
const calculateTarget = (fixedExpensesMonthly, riskProfile) => {
  const multiplier = TARGET_MULTIPLIERS[riskProfile] || 4;
  return fixedExpensesMonthly * multiplier;
};

// starter buffer is just one month of expenses
const calculateStarterTarget = (fixedExpensesMonthly) => {
  return fixedExpensesMonthly;
};

// label for the ef progress
const getStatus = (current, target) => {
  if (current >= target) return 'Complete';
  if (current >= target * 0.5) return 'Healthy';
  return 'Building';
};

// monthly contribution in pounds
const getMonthlyContribution = (incomeMonthly, riskProfile) => {
  const rate = CONTRIBUTION_RATES[riskProfile] || 0.15;
  return Math.round(incomeMonthly * rate * 100) / 100;
};

// rough months to hit the target
const monthsToTarget = (current, target, monthlyContribution) => {
  if (current >= target) return 0;
  if (monthlyContribution <= 0) return Infinity;
  return Math.ceil((target - current) / monthlyContribution);
};

module.exports = {
  calculateTarget,
  calculateStarterTarget,
  getStatus,
  getMonthlyContribution,
  monthsToTarget,
  TARGET_MULTIPLIERS,
  CONTRIBUTION_RATES,
};
