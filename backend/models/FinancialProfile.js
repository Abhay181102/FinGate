const mongoose = require('mongoose');

const financialProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  age: {
    type: Number,
    required: [true, 'Age is required'],
    min: [16, 'Age must be at least 16'],
    max: [120, 'Age must be realistic'],
  },
  incomeMonthly: {
    type: Number,
    required: [true, 'Monthly income is required'],
    min: [0, 'Income cannot be negative'],
    max: [1e7, 'Income exceeds supported range'],
  },
  fixedExpensesMonthly: {
    type: Number,
    required: [true, 'Fixed monthly expenses are required'],
    min: [0, 'Expenses cannot be negative'],
    max: [1e7, 'Expenses exceed supported range'],
  },
  existingSavings: {
    type: Number,
    default: 0,
    min: [0, 'Savings cannot be negative'],
    max: [1e9, 'Savings exceeds supported range'],
  },
  existingDebt: {
    type: Number,
    default: 0,
    min: [0, 'Debt cannot be negative'],
    max: [1e9, 'Debt exceeds supported range'],
  },
  debtRepaymentYears: {
    type: Number,
    default: 0,
    min: [0, 'Debt repayment years cannot be negative'],
    max: [50, 'Debt repayment years must be 50 or less'],
  },
  debtInterestRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  investmentKnowledgeScore: {
    type: Number,
    required: [true, 'Investment knowledge score is required'],
    min: 1,
    max: 5,
  },
  riskToleranceScore: {
    type: Number,
    required: [true, 'Risk tolerance score is required'],
    min: 1,
    max: 5,
  },
  financialGoals: {
    type: [String],
    enum: ['retirement', 'house', 'emergency', 'wealth'],
    required: [true, 'At least one financial goal is required'],
  },
  timeHorizonYears: {
    type: Number,
    required: [true, 'Time horizon is required'],
    min: [0, 'Time horizon cannot be negative'],
    max: [60, 'Time horizon must be 60 years or less'],
  },
  riskProfile: {
    type: String,
    enum: ['Conservative', 'Moderate', 'Aggressive'],
  },
  profileScore: {
    type: Number,
    min: 0,
    max: 100,
  },
  // grable-lytton answers, q1 to q13, each one A/B/C/D
  grableLyttonAnswers: {
    type: Map,
    of: String,
    default: undefined,
  },
  grableLyttonRawScore: {
    type: Number,
    min: 0,
    max: 47,
  },
  grableLyttonLevel: {
    type: String,
  },
  // both halves of the score, kept for the breakdown chart
  subjectiveScore: {
    type: Number,
    min: 0,
    max: 100,
  },
  objectiveScore: {
    type: Number,
    min: 0,
    max: 100,
  },
  scoringMethod: {
    type: String,
    enum: ['dual-score', 'objective-only'],
  },
  consistencyPenalty: {
    type: Number,
    min: 0,
    max: 20,
  },
  lastRecalculatedAt: {
    type: Date,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// bump updatedAt on save
financialProfileSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

// bump updatedAt on update too
financialProfileSchema.pre('findOneAndUpdate', function (next) {
  this.set({ updatedAt: Date.now() });
  next();
});

module.exports = mongoose.model('FinancialProfile', financialProfileSchema);
