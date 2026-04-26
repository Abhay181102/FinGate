const mongoose = require('mongoose');

const savingsRecordSchema = new mongoose.Schema({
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
  totalSavedAmount: {
    type: Number,
    required: [true, 'Total saved amount is required'],
    min: [0, 'Saved amount cannot be negative'],
    max: [1e9, 'Saved amount exceeds supported range'],
  },
  emergencyFundTarget: {
    type: Number,
    required: [true, 'Emergency fund target is required'],
    min: [0, 'Target cannot be negative'],
  },
  emergencyFundCurrent: {
    type: Number,
    default: 0,
    min: [0, 'Current balance cannot be negative'],
  },
  emergencyFundStatus: {
    type: String,
    enum: ['Building', 'Healthy', 'Complete'],
    default: 'Building',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

savingsRecordSchema.index({ userId: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('SavingsRecord', savingsRecordSchema);
