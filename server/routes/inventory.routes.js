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
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { inventorySchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/operations')
  .post(validate(inventorySchemas.createOperation), createOperation)
  .get(getOperations);

router.route('/operations/:id')
  .get(getOperationById)
  .put(validate(inventorySchemas.updateOperation), updateOperation);

router.route('/operations/:id/validate')
  .post(validateOperationController);

router.route('/operations/:id/approve')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), approveOperation);

router.route('/operations/:id/reject')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), rejectOperation);

router.route('/stock')
  .get(getStock);

router.route('/ledger')
  .get(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getLedger);

router.route('/serials')
  .get(getSerials);

router.route('/serials/:serialNumber')
  .get(getSerialByNumber);

router.route('/lots')
  .get(getLots);

router.route('/lots/fefo-suggest')
  .get(getFefoSuggestion);

router.route('/deliveries/:id/returnable')
  .get(getDeliveryReturnable);

router.route('/returns')
  .post(validate(inventorySchemas.createReturn), createAndValidateReturn);

router.route('/aging')
  .get(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getStockAging);

router.route('/valuation')
  .get(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getValuation);

router.route('/valuation/pdf')
  .get(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getValuationPdf);

module.exports = router;
