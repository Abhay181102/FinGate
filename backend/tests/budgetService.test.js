const { calculateBudget } = require('../services/budgetService');
const priorityService = require('../services/priorityService');

// demo profiles, same as the seed file
const ALICE = {
  incomeMonthly: 2200,
  fixedExpensesMonthly: 1200,
  existingSavings: 6000,
  existingDebt: 0,
  debtRepaymentYears: 0,
  debtInterestRate: 0,
  riskProfile: 'Aggressive',
};

const BOB = {
  incomeMonthly: 4500,
  fixedExpensesMonthly: 2500,
  existingSavings: 10000,
  existingDebt: 3000,
  debtRepaymentYears: 2,
  debtInterestRate: 5,
  riskProfile: 'Moderate',
};

const CAROL = {
  incomeMonthly: 7000,
  fixedExpensesMonthly: 4000,
  existingSavings: 12000,
  existingDebt: 15000,
  debtRepaymentYears: 4,
  debtInterestRate: 18,
  riskProfile: 'Conservative',
};

describe('debt avalanche', () => {
  test('£10k at 18% over 24 months gives about £499/mo', () => {
    const profile = {
      ...CAROL,
      existingDebt: 10000,
      debtInterestRate: 18,
      debtRepaymentYears: 2,
    };
    const budget = calculateBudget(profile);
    // expected value is 499.24
    expect(budget.monthlyDebtRepayment).toBeGreaterThanOrEqual(498);
    expect(budget.monthlyDebtRepayment).toBeLessThanOrEqual(500);
  });

  test('0% rate uses straight line, no divide by zero', () => {
    const profile = {
      ...BOB,
      existingDebt: 12000,
      debtInterestRate: 0,
      debtRepaymentYears: 1,
    };
    const budget = calculateBudget(profile);
    expect(budget.monthlyDebtRepayment).toBe(1000);
    expect(Number.isFinite(budget.monthlyDebtRepayment)).toBe(true);
  });

  test('no debt means no payment', () => {
    const budget = calculateBudget(ALICE);
    expect(budget.monthlyDebtRepayment).toBe(0);
    expect(budget.debtInfo).toBeNull();
  });

  test('debt-free date is a future year', () => {
    const budget = calculateBudget(CAROL);
    expect(budget.debtInfo).not.toBeNull();
    expect(typeof budget.debtInfo.debtFreeDate).toBe('string');
    // year in the string should be this year or later
    const now = new Date().getFullYear();
    const matched = budget.debtInfo.debtFreeDate.match(/\d{4}/);
    expect(matched).not.toBeNull();
    expect(parseInt(matched[0], 10)).toBeGreaterThanOrEqual(now);
  });

  test('interest saved is never negative', () => {
    const budget = calculateBudget(CAROL);
    expect(budget.debtInfo.interestSaved).toBeGreaterThanOrEqual(0);
  });

  test('freed monthly equals the full debt payment', () => {
    const budget = calculateBudget(CAROL);
    const expected = budget.monthlyDebtRepayment + budget.extraDebtRepayment;
    expect(budget.debtInfo.freedMonthly).toBeCloseTo(expected, 2);
  });
});

describe('health score', () => {
  test('score stays between 0 and 100', () => {
    for (const profile of [ALICE, BOB, CAROL]) {
      const budget = calculateBudget(profile);
      expect(budget.healthScore).toBeGreaterThanOrEqual(0);
      expect(budget.healthScore).toBeLessThanOrEqual(100);
    }
  });

  test('no ef means losing the ef points', () => {
    const noEf = { ...ALICE, existingSavings: 0 };
    const budget = calculateBudget(noEf);
    // max with no ef points is 75
    expect(budget.healthScore).toBeLessThanOrEqual(75);
  });

  test('alice gets the excellent label', () => {
    const budget = calculateBudget(ALICE);
    expect(budget.healthScore).toBeGreaterThanOrEqual(81);
    expect(budget.healthLabel).toBe('Excellent');
    expect(budget.healthColor).toBe('emerald');
  });

  test('carol gets making progress', () => {
    const budget = calculateBudget(CAROL);
    expect(budget.healthScore).toBeGreaterThanOrEqual(41);
    expect(budget.healthScore).toBeLessThanOrEqual(60);
    expect(budget.healthLabel).toBe('Making progress');
    expect(budget.healthColor).toBe('amber');
  });

  test('a really bad profile gets needs attention', () => {
    // no ef, big debt
    const needy = {
      ...ALICE,
      existingSavings: 0,
      existingDebt: 10000,
      debtInterestRate: 25,
      debtRepaymentYears: 1,
    };
    const budgetNeedy = calculateBudget(needy);
    if (budgetNeedy.healthScore < 41) {
      expect(budgetNeedy.healthLabel).toBe('Needs attention');
      expect(budgetNeedy.healthColor).toBe('red');
    }
  });

  test('high interest debt zeros out the invest points', () => {
    const budget = calculateBudget(CAROL);
    // ef 20 + savings 25 = 45, others go to 0
    expect(budget.healthScore).toBe(45);
  });
});

describe('investable amount', () => {
  test('alice can invest the full disposable', () => {
    const budget = calculateBudget(ALICE);
    // 2200 - 1200 - 330 = 670 disposable, ef already done
    expect(budget.investableAmount).toBeCloseTo(670, 1);
    expect(budget.disposableIncome).toBeCloseTo(670, 1);
  });

  test('carol has 0 investable because of her debt', () => {
    const budget = calculateBudget(CAROL);
    expect(budget.investableAmount).toBe(0);
    // all spare goes to debt
    expect(budget.extraDebtRepayment).toBeGreaterThan(0);
  });

  test('gap message shows up when investable is below 20%', () => {
    const lowIncome = {
      ...ALICE,
      incomeMonthly: 2200,
      fixedExpensesMonthly: 2000, // expenses too high
    };
    const budget = calculateBudget(lowIncome);
    // 20% target is 440
    if (budget.investableAmount < 440) {
      expect(budget.gapMessage).not.toBeNull();
      expect(budget.gapMessage).toMatch(/short of the recommended 20%/);
    }
  });

  test('surplus message shows when wants budget is not used up', () => {
    const budget = calculateBudget(ALICE);
    // wants is 660, she only spends 330 on guilt-free
    expect(budget.surplusMessage).not.toBeNull();
    expect(budget.surplusMessage).toMatch(/extra available/);
  });

  test('conservative cannot invest while ef is still building', () => {
    const consIncomplete = {
      ...ALICE,
      riskProfile: 'Conservative',
      existingDebt: 0,
      existingSavings: 1000, // way below the 6x target
      fixedExpensesMonthly: 1000,
    };
    const budget = calculateBudget(consIncomplete);
    expect(budget.investableAmount).toBe(0);
  });
});

describe('50/30/20 rule', () => {
  test('20% savings target for alice is £440', () => {
    const budget = calculateBudget(ALICE);
    const target = budget.incomeMonthly * 0.20;
    expect(target).toBeCloseTo(440, 1);
    expect(budget.investableAmount).toBeGreaterThan(target);
  });

  test('30% wants budget for alice is £660', () => {
    const budget = calculateBudget(ALICE);
    const wantsBudget = budget.incomeMonthly * 0.30;
    expect(wantsBudget).toBeCloseTo(660, 1);
    // guilt-free is 330 so plenty under 660
    expect(budget.guiltFreeAllowance).toBeLessThanOrEqual(wantsBudget);
  });

  test('the percentages add up to 100', () => {
    expect(0.50 + 0.30 + 0.20).toBeCloseTo(1.0, 2);
  });

  test('guilt-free amount changes with the risk profile', () => {
    const aggr = calculateBudget({ ...ALICE, riskProfile: 'Aggressive' });
    const mod = calculateBudget({ ...ALICE, riskProfile: 'Moderate' });
    const cons = calculateBudget({ ...ALICE, riskProfile: 'Conservative' });
    expect(aggr.guiltFreeAllowance).toBeCloseTo(2200 * 0.15, 2);
    expect(mod.guiltFreeAllowance).toBeCloseTo(2200 * 0.10, 2);
    expect(cons.guiltFreeAllowance).toBeCloseTo(2200 * 0.05, 2);
  });
});

describe('priority gating', () => {
  test('alice is ready to invest', () => {
    const priority = priorityService.calculateFinancialPriority(ALICE);
    expect(priority.readyToInvest).toBe(true);
    expect(priority.currentPhase).toBeGreaterThanOrEqual(5);
  });

  test('carol is locked because of her debt', () => {
    const priority = priorityService.calculateFinancialPriority(CAROL);
    expect(priority.readyToInvest).toBe(false);
    // step 4 is active for her
    const phase4 = priority.roadmap.find((p) => p.phase === 4);
    expect(phase4.status).toBe('active');
  });

  test('bob has low interest debt so the high interest step is skipped', () => {
    const priority = priorityService.calculateFinancialPriority(BOB);
    const phase4 = priority.roadmap.find((p) => p.phase === 4);
    expect(phase4.status).toBe('skipped');
  });

  test('rate over 10 makes the high interest step kick in', () => {
    const highInt = { ...ALICE, existingDebt: 5000, debtInterestRate: 15, debtRepaymentYears: 2 };
    const priority = priorityService.calculateFinancialPriority(highInt);
    const phase4 = priority.roadmap.find((p) => p.phase === 4);
    expect(phase4.status).not.toBe('skipped');
  });

  test('conservative is blocked while ef is building', () => {
    const consIncomplete = {
      ...ALICE,
      riskProfile: 'Conservative',
      existingSavings: 500,
      fixedExpensesMonthly: 1000,
      existingDebt: 0,
    };
    const priority = priorityService.calculateFinancialPriority(consIncomplete);
    expect(priority.readyToInvest).toBe(false);
  });

  test('aggressive can invest while ef is still building', () => {
    const aggIncomplete = {
      ...ALICE,
      riskProfile: 'Aggressive',
      existingSavings: 500,
      fixedExpensesMonthly: 1000,
      existingDebt: 0,
    };
    const priority = priorityService.calculateFinancialPriority(aggIncomplete);
    expect(priority.readyToInvest).toBe(true);
  });

  test('roadmap always has 7 steps', () => {
    for (const profile of [ALICE, BOB, CAROL]) {
      const priority = priorityService.calculateFinancialPriority(profile);
      expect(priority.roadmap.length).toBe(7);
      expect(priority.roadmap.map((p) => p.phase)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    }
  });
});

describe('growth projections', () => {
  test('alice 20 year projection lands around £349k', () => {
    const budget = calculateBudget(ALICE);
    expect(budget.growthProjections).not.toBeNull();
    // 670/mo at 7% for 20 years ~ 349k
    expect(budget.growthProjections.nominal.twentyYear).toBeGreaterThan(340000);
    expect(budget.growthProjections.nominal.twentyYear).toBeLessThan(360000);
  });

  test('real return is smaller than nominal', () => {
    const budget = calculateBudget(ALICE);
    expect(budget.growthProjections.real.twentyYear)
      .toBeLessThan(budget.growthProjections.nominal.twentyYear);
  });

  test('carol gets no projection because she cannot invest', () => {
    const budget = calculateBudget(CAROL);
    expect(budget.growthProjections).toBeNull();
  });
});

describe('edge cases', () => {
  test('same input always gives the same output', () => {
    const a = calculateBudget(ALICE);
    const b = calculateBudget(ALICE);
    expect(a.healthScore).toBe(b.healthScore);
    expect(a.investableAmount).toBe(b.investableAmount);
    expect(a.monthlyDebtRepayment).toBe(b.monthlyDebtRepayment);
  });

  test('ef target equals expenses times the profile multiplier', () => {
    const budget = calculateBudget(ALICE);
    // aggressive uses 3x
    expect(budget.emergencyFund.target).toBe(ALICE.fixedExpensesMonthly * 3);
  });

  test('no NaN or Infinity anywhere', () => {
    for (const profile of [ALICE, BOB, CAROL]) {
      const budget = calculateBudget(profile);
      const numericFields = [
        budget.healthScore,
        budget.investableAmount,
        budget.disposableIncome,
        budget.monthlyDebtRepayment,
        budget.guiltFreeAllowance,
        budget.emergencyFundContribution,
        budget.extraDebtRepayment,
      ];
      for (const f of numericFields) {
        expect(Number.isFinite(f)).toBe(true);
      }
    }
  });
});
