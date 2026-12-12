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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { productionSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/boms')
  .get(getBoms)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(productionSchemas.createBom), createBom);

router.route('/boms/:id')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), updateBom)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteBom);

router.route('/runs')
  .get(getProductionRuns)
  .post(validate(productionSchemas.createRun), createProductionRun);

router.route('/runs/:id')
  .get(getProductionRunById);

router.route('/runs/:id/execute')
  .post(executeProductionRun);

router.route('/runs/:id/cancel')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), cancelProductionRun);

module.exports = router;
