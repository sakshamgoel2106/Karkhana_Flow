const express = require('express');
const router = express.Router();
const {
  getPurchaseOrders,
  getPurchaseOrderById,
  createPurchaseOrder,
  updatePurchaseOrder,
  approvePurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
} = require('../controllers/purchaseOrder.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { purchaseOrderSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(getPurchaseOrders)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(purchaseOrderSchemas.create), createPurchaseOrder);

router.route('/:id')
  .get(getPurchaseOrderById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), updatePurchaseOrder);

router.route('/:id/approve')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), approvePurchaseOrder);

router.route('/:id/cancel')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), cancelPurchaseOrder);

router.route('/:id/receive')
  .post(validate(purchaseOrderSchemas.receive), receivePurchaseOrder);

module.exports = router;
