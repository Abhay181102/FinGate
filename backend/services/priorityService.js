const emergencyFundService = require('./emergencyFundService');

const HIGH_INTEREST_THRESHOLD = 10; // anything above this is high interest

// figure out which step the user is on and build the roadmap
const calculateFinancialPriority = (profile) => {
  const {
    incomeMonthly,
    fixedExpensesMonthly,
    existingSavings,
    existingDebt,
    debtRepaymentYears,
    debtInterestRate,
    riskProfile,
  } = profile;

  const hasDebt = existingDebt > 0;
  const hasHighInterestDebt = hasDebt && debtInterestRate > HIGH_INTEREST_THRESHOLD;
  const hasLowInterestDebt = hasDebt && debtInterestRate <= HIGH_INTEREST_THRESHOLD;

  const efTarget = emergencyFundService.calculateTarget(fixedExpensesMonthly, riskProfile);
  const starterTarget = emergencyFundService.calculateStarterTarget(fixedExpensesMonthly);
  const efStatus = emergencyFundService.getStatus(existingSavings, efTarget);

  const starterComplete = existingSavings >= starterTarget;
  const fullEfComplete = existingSavings >= efTarget;

  // build the step list
  const roadmap = buildRoadmap({
    hasDebt,
    hasHighInterestDebt,
    hasLowInterestDebt,
    starterComplete,
    fullEfComplete,
    existingDebt,
    debtInterestRate,
    riskProfile,
    efTarget,
    starterTarget,
    existingSavings,
  });

  // can the user start investing yet
  let readyToInvest = false;
  const currentPhase = getCurrentPhase(roadmap);

  if (currentPhase >= 7) {
    // already on the invest step
    readyToInvest = true;
  } else if (currentPhase >= 5 && riskProfile !== 'Conservative') {
    // moderate and aggressive can invest while still building the ef
    readyToInvest = true;
  } else if (currentPhase >= 6) {
    // low interest debt is fine to invest alongside
    readyToInvest = true;
  }

  return {
    currentPhase,
    readyToInvest,
    roadmap,
    emergencyFund: {
      target: efTarget,
      current: existingSavings,
      status: efStatus,
      starterTarget,
      starterComplete,
      fullComplete: fullEfComplete,
    },
  };
};

// build all 7 steps with their status
const buildRoadmap = (ctx) => {
  const {
    hasDebt,
    hasHighInterestDebt,
    hasLowInterestDebt,
    starterComplete,
    fullEfComplete,
    existingDebt,
    debtInterestRate,
    riskProfile,
    efTarget,
    starterTarget,
    existingSavings,
  } = ctx;

  const phases = [];

  // essentials are always considered done
  phases.push({
    phase: 1,
    name: 'Essential Expenses',
    description: 'Cover your essential monthly expenses',
    status: 'complete',
  });

  // minimum debt payments
  if (hasDebt) {
    phases.push({
      phase: 2,
      name: 'Minimum Debt Payments',
      description: 'Make minimum payments on all debts',
      status: 'complete', // assume the user is already paying the minimums
    });
  } else {
    phases.push({
      phase: 2,
      name: 'Minimum Debt Payments',
      description: 'No debt - skipped',
      status: 'skipped',
    });
  }

  // starter ef only matters if there is high interest debt
  if (hasHighInterestDebt) {
    phases.push({
      phase: 3,
      name: 'Starter Emergency Fund',
      description: `Save 1 month of expenses (£${starterTarget.toLocaleString()})`,
      status: starterComplete ? 'complete' : 'active',
    });
  } else {
    phases.push({
      phase: 3,
      name: 'Starter Emergency Fund',
      description: 'No high-interest debt - skipped',
      status: 'skipped',
    });
  }

  // pay off high interest debt
  if (hasHighInterestDebt) {
    const phase3Active = !starterComplete;
    phases.push({
      phase: 4,
      name: 'Pay Off High-Interest Debt',
      description: `Pay off debt at ${debtInterestRate}% interest`,
      status: phase3Active ? 'upcoming' : existingDebt > 0 ? 'active' : 'complete',
    });
  } else {
    phases.push({
      phase: 4,
      name: 'Pay Off High-Interest Debt',
      description: 'No high-interest debt - skipped',
      status: 'skipped',
    });
  }

  // build the full ef
  phases.push({
    phase: 5,
    name: 'Full Emergency Fund',
    description: `Save ${emergencyFundService.TARGET_MULTIPLIERS[riskProfile] || 4} months of expenses (£${efTarget.toLocaleString()})`,
    status: fullEfComplete ? 'complete' : getPhase5Status(phases),
  });

  // low interest debt is paid alongside investing
  if (hasLowInterestDebt) {
    phases.push({
      phase: 6,
      name: 'Low-Interest Debt Payments',
      description: 'Continue scheduled payments, invest alongside',
      status: fullEfComplete ? 'active' : 'upcoming',
    });
  } else {
    phases.push({
      phase: 6,
      name: 'Low-Interest Debt Payments',
      description: 'No low-interest debt - skipped',
      status: 'skipped',
    });
  }

  // final step is investing
  const canInvest = determineCanInvest(phases, riskProfile, fullEfComplete);
  phases.push({
    phase: 7,
    name: 'Invest',
    description: 'Invest your surplus income',
    status: canInvest ? 'active' : 'upcoming',
  });

  return phases;
};

// status for the full ef step depends on the earlier ones
const getPhase5Status = (phases) => {
  const activeOrUpcoming = phases.some(p =>
    (p.status === 'active') && p.phase < 5
  );
  return activeOrUpcoming ? 'upcoming' : 'active';
};

// can the user invest yet
const determineCanInvest = (phases, riskProfile, fullEfComplete) => {
  // anything earlier still open?
  const hasActiveEarlier = phases.some(p =>
    p.phase < 7 && p.status === 'active'
  );

  if (!hasActiveEarlier) return true;

  // only the full ef is open and they're not conservative
  const activePhases = phases.filter(p => p.status === 'active');
  if (activePhases.length === 1 && activePhases[0].phase === 5 && riskProfile !== 'Conservative') {
    return true;
  }

  // low interest debt is fine to invest with
  if (activePhases.some(p => p.phase === 6)) {
    return true;
  }

  return false;
};

// which step is currently active
const getCurrentPhase = (roadmap) => {
  const active = roadmap.find(p => p.status === 'active');
  if (active) return active.phase;
  // nothing left, user is at the invest step
  return 7;
};

module.exports = { calculateFinancialPriority };
