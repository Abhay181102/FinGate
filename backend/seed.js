const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');

dotenv.config();

const User = require('./models/User');
const FinancialProfile = require('./models/FinancialProfile');
const BudgetSnapshot = require('./models/BudgetSnapshot');
const SavingsRecord = require('./models/SavingsRecord');

const DEMO_PASSWORD = 'Password123';

// grable-lytton point map (q1..q13 -> letter -> score)
const GL_POINTS = {
  q1: { A: 4, B: 3, C: 2, D: 1 },
  q2: { A: 1, B: 2, C: 3, D: 4 },
  q3: { A: 1, B: 2, C: 3, D: 4 },
  q4: { A: 1, B: 2, C: 3 },
  q5: { A: 1, B: 2, C: 3 },
  q6: { A: 1, B: 2, C: 3, D: 4 },
  q7: { A: 1, B: 2, C: 3, D: 4 },
  q8: { A: 1, B: 2, C: 3, D: 4 },
  q9: { A: 1, B: 3 },
  q10: { A: 1, B: 3 },
  q11: { A: 1, B: 2, C: 3, D: 4 },
  q12: { A: 1, B: 2, C: 3 },
  q13: { A: 1, B: 2, C: 3, D: 4 },
};
const RAW_MIN = 13;
const RAW_MAX = 47;
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

const glLevel = (raw) =>
  raw <= 18 ? 'Low tolerance for risk' :
  raw <= 22 ? 'Below-average tolerance for risk' :
  raw <= 28 ? 'Average/moderate tolerance for risk' :
  raw <= 32 ? 'Above-average tolerance for risk' :
              'High tolerance for risk';

const scoreSubjective = (answers) => {
  const raw = Object.entries(answers).reduce((s, [qid, letter]) => s + (GL_POINTS[qid]?.[letter] ?? 0), 0);
  const normalized = clamp((raw - RAW_MIN) / (RAW_MAX - RAW_MIN) * 100, 0, 100);
  return { raw, normalized: Math.round(normalized * 10) / 10, level: glLevel(raw) };
};

// objective score from age, horizon, debt, savings, knowledge
const scoreObjective = (p) => {
  const age = clamp((65 - p.age) / 30);
  const horizon = clamp((p.timeHorizonYears - 2) / 18);
  const annualIncome = p.incomeMonthly * 12 || 1;
  const dti = p.existingDebt / annualIncome;
  const sti = p.existingSavings / annualIncome;
  const debt = clamp((0.5 - dti) / 0.5);
  const savings = clamp(sti);
  const knowledge = clamp((p.investmentKnowledgeScore - 1) / 4);
  return Math.round((age * 20 + horizon * 35 + debt * 20 + savings * 15 + knowledge * 10) * 10) / 10;
};

// blend the two scores, leaning towards the lower one
const combine = (subj, obj) => {
  const lo = Math.min(subj, obj), hi = Math.max(subj, obj), spread = hi - lo;
  const base = 0.6 * lo + 0.4 * hi;
  const penalty = spread > 30 ? Math.min(10, (spread - 30) * 0.3) : 0;
  return {
    combined: Math.round(clamp(base - penalty, 0, 100) * 10) / 10,
    penalty: Math.round(penalty * 100) / 100,
  };
};

// pick a profile band from the combined score
const profileFor = (score) => score < 40 ? 'Conservative' : score < 60 ? 'Moderate' : 'Aggressive';

// run the risk scoring locally so we can seed without the ML service
const computeRiskFields = (profile, answers) => {
  const obj = scoreObjective(profile);
  const subj = scoreSubjective(answers);
  const { combined, penalty } = combine(subj.normalized, obj);
  return {
    grableLyttonAnswers: answers,
    grableLyttonRawScore: subj.raw,
    grableLyttonLevel: subj.level,
    subjectiveScore: subj.normalized,
    objectiveScore: obj,
    scoringMethod: 'dual-score',
    consistencyPenalty: penalty,
    riskProfile: profileFor(combined),
    profileScore: combined,
  };
};

// 4 demo users, scoring is derived from their data so it matches a real signup
const demoUsers = [
  // alice: young grad, no debt, full investor
  {
    email: 'alice@demo.com',
    base: {
      age: 23,
      incomeMonthly: 2800,
      fixedExpensesMonthly: 1500,
      existingSavings: 5000,
      existingDebt: 0,
      debtRepaymentYears: 0,
      debtInterestRate: 0,
      investmentKnowledgeScore: 4,
      riskToleranceScore: 5,
      financialGoals: ['wealth', 'retirement', 'house'],
      timeHorizonYears: 35,
    },
    // high willingness answers
    answers: {
      q1: 'B', q2: 'D', q3: 'D', q4: 'C', q5: 'C',
      q6: 'C', q7: 'C', q8: 'C', q9: 'B', q10: 'B',
      q11: 'C', q12: 'C', q13: 'C',
    },
  },
  // bob: mid 30s with a low-interest mortgage, invests on the side
  {
    email: 'bob@demo.com',
    base: {
      age: 38,
      incomeMonthly: 5500,
      fixedExpensesMonthly: 3400,
      existingSavings: 18000,
      existingDebt: 12000,
      debtRepaymentYears: 10,       // long tenor like a mortgage
      debtInterestRate: 4.5,         // low interest, not blocking
      investmentKnowledgeScore: 3,
      riskToleranceScore: 3,
      financialGoals: ['retirement', 'house', 'emergency'],
      timeHorizonYears: 22,
    },
    // mostly average tolerance
    answers: {
      q1: 'B', q2: 'B', q3: 'B', q4: 'B', q5: 'B',
      q6: 'B', q7: 'B', q8: 'B', q9: 'A', q10: 'B',
      q11: 'B', q12: 'B', q13: 'B',
    },
  },
  // dan: heavy credit card debt, locked out of investing
  {
    email: 'dan@demo.com',
    base: {
      age: 34,
      incomeMonthly: 4200,
      fixedExpensesMonthly: 2400,
      existingSavings: 4000,
      existingDebt: 28000,
      debtRepaymentYears: 4,         // 4 yr payoff plan
      debtInterestRate: 22,          // high interest, blocks investing
      investmentKnowledgeScore: 3,
      riskToleranceScore: 3,
      financialGoals: ['emergency', 'retirement', 'house'],
      timeHorizonYears: 25,
    },
    // same answers as bob, his debt is what locks him out
    answers: {
      q1: 'B', q2: 'B', q3: 'B', q4: 'B', q5: 'B',
      q6: 'B', q7: 'B', q8: 'B', q9: 'A', q10: 'B',
      q11: 'B', q12: 'B', q13: 'B',
    },
  },
  // carol: older, no debt, cautious investor
  {
    email: 'carol@demo.com',
    base: {
      age: 54,
      incomeMonthly: 8500,
      fixedExpensesMonthly: 5200,
      existingSavings: 35000,
      existingDebt: 0,
      debtRepaymentYears: 0,
      debtInterestRate: 0,
      investmentKnowledgeScore: 2,
      riskToleranceScore: 1,
      financialGoals: ['retirement', 'emergency', 'wealth'],
      timeHorizonYears: 11,
    },
    // lowest possible willingness answers
    answers: {
      q1: 'D', q2: 'A', q3: 'A', q4: 'A', q5: 'A',
      q6: 'A', q7: 'A', q8: 'A', q9: 'A', q10: 'A',
      q11: 'A', q12: 'A', q13: 'A',
    },
  },
];

// last 6 months
const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];

const generateSavingsHistory = (profile) => {
  const baseSavings = profile.existingSavings * 0.4;
  const monthlyGrowth = profile.incomeMonthly * 0.08;
  const target = profile.fixedExpensesMonthly * (
    profile.riskProfile === 'Conservative' ? 6 :
    profile.riskProfile === 'Moderate' ? 4 : 3
  );

  return months.map((month, i) => {
    const current = Math.round(baseSavings + (monthlyGrowth * (i + 1)));
    let status = 'Building';
    if (current >= target) status = 'Complete';
    else if (current >= target * 0.5) status = 'Healthy';

    return {
      month,
      totalSavedAmount: current,
      emergencyFundTarget: target,
      emergencyFundCurrent: current,
      emergencyFundStatus: status,
    };
  });
};

const generateBudgetHistory = (profile) => {
  return months.map((month) => ({
    month,
    incomeMonthly: profile.incomeMonthly,
    fixedExpenses: profile.fixedExpensesMonthly,
    emergencyFundContribution: Math.round(profile.incomeMonthly * 0.1),
    guiltFreeAllowance: Math.round(profile.incomeMonthly * 0.1),
    investableAmount: Math.max(0, Math.round(
      profile.incomeMonthly - profile.fixedExpensesMonthly -
      (profile.existingDebt > 0 ? profile.existingDebt / (profile.debtRepaymentYears * 12 || 1) : 0) -
      profile.incomeMonthly * 0.2
    )),
  }));
};

const seed = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    await User.deleteMany({});
    await FinancialProfile.deleteMany({});
    await BudgetSnapshot.deleteMany({});
    await SavingsRecord.deleteMany({});
    console.log('Cleared existing data');

    for (const demo of demoUsers) {
      const riskFields = computeRiskFields(demo.base, demo.answers);
      const profile = { ...demo.base, ...riskFields };

      // pre-save hook on User will hash this
      const user = await User.create({
        email: demo.email,
        passwordHash: DEMO_PASSWORD,
        onboardingComplete: true,
      });

      await FinancialProfile.create({
        userId: user._id,
        ...profile,
        lastRecalculatedAt: new Date(),
      });

      const savingsHistory = generateSavingsHistory(profile);
      for (const record of savingsHistory) {
        await SavingsRecord.create({ userId: user._id, ...record });
      }

      const budgetHistory = generateBudgetHistory(profile);
      for (const snapshot of budgetHistory) {
        await BudgetSnapshot.create({ userId: user._id, ...snapshot });
      }

      console.log(
        `Seeded ${demo.email}: ${profile.riskProfile} (score ${profile.profileScore})`
      );
    }

    console.log('\nSeeding done. 4 demo accounts (all use password Password123):');
    console.log('  alice@demo.com (Aggressive, 23, no debt)');
    console.log('  bob@demo.com   (Moderate, 38, low-interest mortgage)');
    console.log('  dan@demo.com   (Moderate, 34, locked by credit card debt)');
    console.log('  carol@demo.com (Conservative, 54, debt free)');

    process.exit(0);
  } catch (error) {
    console.error('Seeding failed:', error.message);
    process.exit(1);
  }
};

seed();
