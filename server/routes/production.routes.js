const express = require('express');
const router = express.Router();
const {
  getBoms,
  createBom,
  updateBom,
  deleteBom,
  getProductionRuns,
  getProductionRunById,
  createProductionRun,
  executeProductionRun,
  cancelProductionRun,
} = require('../controllers/production.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');

router.use(protect);
router.use(requireCompany);

router.route('/boms')
  .get(getBoms)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), createBom);

router.route('/boms/:id')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), updateBom)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteBom);

router.route('/runs')
  .get(getProductionRuns)
  .post(createProductionRun);

router.route('/runs/:id')
  .get(getProductionRunById);

router.route('/runs/:id/execute')
  .post(executeProductionRun);

router.route('/runs/:id/cancel')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), cancelProductionRun);

module.exports = router;
