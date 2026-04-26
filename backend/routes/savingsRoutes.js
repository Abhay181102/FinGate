const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const {
  getOverview,
  getHistory,
  updateSavings,
} = require('../controllers/savingsController');

router.get('/overview', protect, getOverview);
router.get('/history', protect, getHistory);
router.post('/update', protect, updateSavings);

module.exports = router;
