const express = require('express');
const router = express.Router();
const {
  getOverview,
  getRecommendations,
  getProductForecast,
  getTransfers,
  proposeTransfer,
  simulateScenario,
  copilotChat,
  refreshIntelligence
} = require('../controllers/intelligence.controller');

const { protect, requireCompany } = require('../middleware/auth.middleware');
const { validateObjectIds } = require('../middleware/validate.middleware');

router.use(protect);
router.use(requireCompany);
router.param('productId', validateObjectIds('productId'));

router.post('/refresh', refreshIntelligence);
router.get('/overview', getOverview);
router.get('/recommendations', getRecommendations);
router.get('/forecast/:productId', getProductForecast);
router.get('/transfers', getTransfers);
router.post('/transfers/propose', proposeTransfer);
router.post('/simulate', simulateScenario);
router.post('/copilot/chat', copilotChat);

module.exports = router;
