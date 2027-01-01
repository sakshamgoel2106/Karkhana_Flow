const express = require('express');
const router = express.Router();
const {
  createOperation,
  getOperations,
  getOperationById,
  updateOperation,
  validateOperationController,
  getStock,
  getLedger,
  getStockAging,
  getValuation,
  getValuationPdf,
  approveOperation,
  rejectOperation,
  getSerials,
  getSerialByNumber,
  getLots,
  getFefoSuggestion,
  getDeliveryReturnable,
  createAndValidateReturn
} = require('../controllers/inventory.controller');
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission, requireOperationPermission } = require('../middleware/permission.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { inventorySchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const writeLimiter = createRateLimiter('INVENTORY_WRITE');
const decisionLimiter = createRateLimiter('INVENTORY_DECISION');
const exportLimiter = createRateLimiter('REPORT_EXPORT');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.route('/operations')
  .post(writeLimiter, requireOperationPermission('create'), validate(inventorySchemas.createOperation), createOperation)
  .get(readLimiter, requireOperationPermission('list'), getOperations);

router.route('/operations/:id')
  .get(readLimiter, requireOperationPermission('view'), getOperationById)
  .put(writeLimiter, requireOperationPermission('update'), validate(inventorySchemas.updateOperation), updateOperation);

router.route('/operations/:id/validate')
  .post(decisionLimiter, requireOperationPermission('validate'), validateOperationController);

router.route('/operations/:id/approve')
  .put(decisionLimiter, requireOperationPermission('approve'), approveOperation);

router.route('/operations/:id/reject')
  .put(decisionLimiter, requireOperationPermission('reject'), rejectOperation);

router.route('/stock')
  .get(readLimiter, requirePermission('inventory.view'), getStock);

router.route('/ledger')
  .get(readLimiter, requirePermission('ledger.view'), getLedger);

router.route('/serials')
  .get(readLimiter, requirePermission('inventory.view'), getSerials);

router.route('/serials/:serialNumber')
  .get(readLimiter, requirePermission('inventory.view'), getSerialByNumber);

router.route('/lots')
  .get(readLimiter, requirePermission('inventory.view'), getLots);

router.route('/lots/fefo-suggest')
  .get(readLimiter, requirePermission('inventory.view'), getFefoSuggestion);

router.route('/deliveries/:id/returnable')
  .get(readLimiter, requirePermission('returns.view'), getDeliveryReturnable);

router.route('/returns')
  .post(decisionLimiter, requirePermission('returns.create'), validate(inventorySchemas.createReturn), createAndValidateReturn);

router.route('/aging')
  .get(readLimiter, requirePermission('aging.view'), getStockAging);

router.route('/valuation')
  .get(readLimiter, requirePermission('valuation.view'), getValuation);

router.route('/valuation/pdf')
  .get(exportLimiter, requirePermission('valuation.export'), getValuationPdf);

module.exports = router;
