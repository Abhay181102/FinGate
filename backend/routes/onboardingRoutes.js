const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const {
  submitOnboarding,
  getOnboardingStatus,
} = require('../controllers/onboardingController');

router.post('/submit', protect, submitOnboarding);
router.get('/status', protect, getOnboardingStatus);

module.exports = router;
