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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { inventorySchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/operations')
  .post(requireOperationPermission('create'), validate(inventorySchemas.createOperation), createOperation)
  .get(requireOperationPermission('list'), getOperations);

router.route('/operations/:id')
  .get(requireOperationPermission('view'), getOperationById)
  .put(requireOperationPermission('update'), validate(inventorySchemas.updateOperation), updateOperation);

router.route('/operations/:id/validate')
  .post(requireOperationPermission('validate'), validateOperationController);

router.route('/operations/:id/approve')
  .put(requireOperationPermission('approve'), approveOperation);

router.route('/operations/:id/reject')
  .put(requireOperationPermission('reject'), rejectOperation);

router.route('/stock')
  .get(requirePermission('inventory.view'), getStock);

router.route('/ledger')
  .get(requirePermission('ledger.view'), getLedger);

router.route('/serials')
  .get(requirePermission('inventory.view'), getSerials);

router.route('/serials/:serialNumber')
  .get(requirePermission('inventory.view'), getSerialByNumber);

router.route('/lots')
  .get(requirePermission('inventory.view'), getLots);

router.route('/lots/fefo-suggest')
  .get(requirePermission('inventory.view'), getFefoSuggestion);

router.route('/deliveries/:id/returnable')
  .get(requirePermission('returns.view'), getDeliveryReturnable);

router.route('/returns')
  .post(requirePermission('returns.create'), validate(inventorySchemas.createReturn), createAndValidateReturn);

router.route('/aging')
  .get(requirePermission('aging.view'), getStockAging);

router.route('/valuation')
  .get(requirePermission('valuation.view'), getValuation);

router.route('/valuation/pdf')
  .get(requirePermission('valuation.export'), getValuationPdf);

module.exports = router;
