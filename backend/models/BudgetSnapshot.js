const mongoose = require('mongoose');

const budgetSnapshotSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  month: {
    type: String,
    required: [true, 'Month is required'],
    match: [/^\d{4}-\d{2}$/, 'Month must be in YYYY-MM format'],
  },
  incomeMonthly: {
    type: Number,
    required: true,
  },
  fixedExpenses: {
    type: Number,
    required: true,
  },
  emergencyFundContribution: {
    type: Number,
    default: 0,
  },
  guiltFreeAllowance: {
    type: Number,
    default: 0,
  },
  investableAmount: {
    type: Number,
    default: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

budgetSnapshotSchema.index({ userId: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('BudgetSnapshot', budgetSnapshotSchema);
