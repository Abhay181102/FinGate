const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const {
  getRecommendation,
  getPerformance,
  getComparison,
  getRegimeAllocations,
  getSecurities,
  getRiskMetrics,
  getRecommendationForDate,
} = require('../controllers/investmentController');

router.get('/recommendation', protect, getRecommendation);
router.post('/performance', protect, getPerformance);
router.get('/comparison', protect, getComparison);
router.get('/regime-allocations', protect, getRegimeAllocations);
router.get('/securities', protect, getSecurities);
router.get('/risk-metrics', protect, getRiskMetrics);
router.get('/recommend-for-date', protect, getRecommendationForDate);

module.exports = router;
