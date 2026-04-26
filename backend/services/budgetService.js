const emergencyFundService = require('./emergencyFundService');
const priorityService = require('./priorityService');

// guilt-free spend as a fraction of monthly income
const GUILT_FREE_RATES = {
  Conservative: 0.05,
  Moderate: 0.10,
  Aggressive: 0.15,
};

const calculateBudget = (profile) => {
  const {
    incomeMonthly,
    fixedExpensesMonthly,
    existingSavings,
    existingDebt,
    debtRepaymentYears,
    debtInterestRate,
    riskProfile,
  } = profile;

  const financialPriority = priorityService.calculateFinancialPriority(profile);

  // standard amortisation formula, falls back to straight line at 0% rate
  let monthlyDebtRepayment = 0;
  if (existingDebt > 0 && debtRepaymentYears > 0) {
    const n = debtRepaymentYears * 12;
    const r = (debtInterestRate || 0) / 100 / 12;
    if (r > 0) {
      const factor = Math.pow(1 + r, n);
      monthlyDebtRepayment = Math.round(((existingDebt * r * factor) / (factor - 1)) * 100) / 100;
    } else {
      monthlyDebtRepayment = Math.round((existingDebt / n) * 100) / 100;
    }
  }

  const guiltFreeRate = GUILT_FREE_RATES[riskProfile] || 0.10;
  const guiltFreeAllowance = Math.round(incomeMonthly * guiltFreeRate * 100) / 100;

  const efTarget = financialPriority.emergencyFund.target;
  const efMonthlyContribution = emergencyFundService.getMonthlyContribution(incomeMonthly, riskProfile);

  // money left after needs, debt, and guilt-free spending
  const disposable = Math.max(0, incomeMonthly - fixedExpensesMonthly - monthlyDebtRepayment - guiltFreeAllowance);

  // split the disposable based on which step the user is on
  let emergencyFundContribution = 0;
  let extraDebtRepayment = 0;
  let investableAmount = 0;

  const currentPhase = financialPriority.currentPhase;

  if (currentPhase <= 3 && !financialPriority.emergencyFund.starterComplete) {
    // build the 1 month starter buffer first
    const starterRemaining = Math.max(0, financialPriority.emergencyFund.starterTarget - existingSavings);
    emergencyFundContribution = Math.min(disposable, starterRemaining);
  } else if (currentPhase === 4) {
    // throw everything spare at the high interest debt
    extraDebtRepayment = disposable;
  } else if (currentPhase === 5) {
    // building the full ef, conservatives can't invest until it's done
    if (!financialPriority.emergencyFund.fullComplete) {
      emergencyFundContribution = Math.min(efMonthlyContribution, disposable);
      const remainder = disposable - emergencyFundContribution;
      if (riskProfile !== 'Conservative') {
        investableAmount = remainder;
      }
    } else {
      investableAmount = disposable;
    }
  } else if (currentPhase >= 6) {
    investableAmount = disposable;
  }

  emergencyFundContribution = Math.round(emergencyFundContribution * 100) / 100;
  extraDebtRepayment = Math.round(extraDebtRepayment * 100) / 100;
  investableAmount = Math.round(investableAmount * 100) / 100;

  // health score is 4 categories, 25 points each
  const efPercent = efTarget > 0 ? (existingSavings / efTarget) * 100 : 0;

  let efPoints = 0;
  if (efPercent >= 100) efPoints = 25;
  else if (efPercent >= 50) efPoints = 20;
  else if (efPercent > 0) efPoints = 12;

  let debtPoints = 25;
  if (existingDebt > 0 && incomeMonthly > 0) {
    const dti = (existingDebt / incomeMonthly) * 100;
    if (dti > 40) debtPoints = 0;
    else if (dti > 20) debtPoints = 8;
    else debtPoints = 15;
  }

  const totalSavings = emergencyFundContribution + investableAmount + extraDebtRepayment;
  const savingsRate = incomeMonthly > 0 ? (totalSavings / incomeMonthly) * 100 : 0;
  let savingsPoints = 0;
  if (savingsRate >= 20) savingsPoints = 25;
  else if (savingsRate >= 10) savingsPoints = 15;
  else if (savingsRate > 0) savingsPoints = 8;

  let investPoints = 0;
  const hasHighInterestDebt = existingDebt > 0 && debtInterestRate > 10;
  if (financialPriority.readyToInvest) investPoints = 25;
  else if (!hasHighInterestDebt) investPoints = 10;

  const healthScore = Math.min(efPoints + debtPoints + savingsPoints + investPoints, 100);

  let healthLabel, healthColor;
  if (healthScore >= 81) { healthLabel = 'Excellent'; healthColor = 'emerald'; }
  else if (healthScore >= 61) { healthLabel = 'Good'; healthColor = 'green'; }
  else if (healthScore >= 41) { healthLabel = 'Making progress'; healthColor = 'amber'; }
  else { healthLabel = 'Needs attention'; healthColor = 'red'; }

  // when will the debt be cleared and how much interest is saved
  let debtFreeDate = null;
  let debtFreeMonths = null;
  let interestSaved = null;
  let freedMonthly = null;

  if (existingDebt > 0 && (monthlyDebtRepayment + extraDebtRepayment) > 0) {
    const totalMonthlyDebt = monthlyDebtRepayment + extraDebtRepayment;
    const monthlyRate = (debtInterestRate || 0) / 100 / 12;

    if (monthlyRate > 0 && totalMonthlyDebt > existingDebt * monthlyRate) {
      debtFreeMonths = Math.ceil(
        Math.log(totalMonthlyDebt / (totalMonthlyDebt - existingDebt * monthlyRate)) / Math.log(1 + monthlyRate)
      );
    } else {
      debtFreeMonths = Math.ceil(existingDebt / totalMonthlyDebt);
    }

    const d = new Date();
    d.setMonth(d.getMonth() + debtFreeMonths);
    debtFreeDate = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

    if (monthlyRate > 0 && monthlyDebtRepayment > existingDebt * monthlyRate) {
      const minOnlyMonths = Math.ceil(
        Math.log(monthlyDebtRepayment / (monthlyDebtRepayment - existingDebt * monthlyRate)) / Math.log(1 + monthlyRate)
      );
      const totalPaidMinOnly = monthlyDebtRepayment * minOnlyMonths;
      const totalPaidAvalanche = totalMonthlyDebt * debtFreeMonths;
      interestSaved = Math.max(0, Math.round((totalPaidMinOnly - existingDebt) - (totalPaidAvalanche - existingDebt)));
    }

    freedMonthly = Math.round(totalMonthlyDebt * 100) / 100;
  }

  // gap or surplus message for the dashboard
  const target20 = incomeMonthly * 0.20;
  const investGap = target20 - investableAmount;
  let gapMessage = null;
  let surplusMessage = null;

  if (investGap > 0 && investableAmount < target20) {
    gapMessage = `You are £${Math.round(investGap).toLocaleString()} short of the recommended 20% investment target. Reducing expenses by £${Math.round(investGap).toLocaleString()}/month would unlock your full investment potential.`;
  }

  const wantsBudget = incomeMonthly * 0.30;
  const wantsSurplus = Math.max(0, wantsBudget - guiltFreeAllowance);
  if (wantsSurplus > 0 && investableAmount > 0) {
    surplusMessage = `You have £${Math.round(wantsSurplus).toLocaleString()} extra available from underspending your wants budget. This could boost your monthly investment.`;
  }

  // compound growth, both nominal and inflation-adjusted
  let growthProjections = null;
  if (investableAmount > 0) {
    const nominalRate = 0.07 / 12;
    const realRate = ((1.07 / 1.045) - 1) / 12;
    const fv = (pmt, r, n) => Math.round(pmt * ((Math.pow(1 + r, n) - 1) / r));
    growthProjections = {
      nominal: { rate: 0.07, fiveYear: fv(investableAmount, nominalRate, 60), tenYear: fv(investableAmount, nominalRate, 120), twentyYear: fv(investableAmount, nominalRate, 240) },
      real: { rate: 0.0239, fiveYear: fv(investableAmount, realRate, 60), tenYear: fv(investableAmount, realRate, 120), twentyYear: fv(investableAmount, realRate, 240) },
    };
  }

  return {
    incomeMonthly,
    fixedExpenses: fixedExpensesMonthly,
    monthlyDebtRepayment,
    emergencyFundContribution,
    guiltFreeAllowance,
    extraDebtRepayment,
    investableAmount,
    disposableIncome: Math.round(disposable * 100) / 100,
    emergencyFund: {
      target: efTarget,
      current: existingSavings,
      status: financialPriority.emergencyFund.status,
      monthlyContribution: efMonthlyContribution,
      monthsToTarget: emergencyFundService.monthsToTarget(
        existingSavings, efTarget, emergencyFundContribution || efMonthlyContribution
      ),
    },
    financialPriority,
    healthScore,
    healthLabel,
    healthColor,
    debtInfo: existingDebt > 0 ? {
      debtFreeDate,
      debtFreeMonths,
      interestSaved,
      freedMonthly,
    } : null,
    gapMessage,
    surplusMessage,
    growthProjections,
  };
};

module.exports = { calculateBudget };
