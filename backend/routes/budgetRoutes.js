const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const {
  calculateBudgetBreakdown,
  getSnapshot,
  saveSnapshot,
} = require('../controllers/budgetController');

router.get('/calculate', protect, calculateBudgetBreakdown);
router.get('/snapshot/:month', protect, getSnapshot);
router.post('/snapshot', protect, saveSnapshot);

module.exports = router;
