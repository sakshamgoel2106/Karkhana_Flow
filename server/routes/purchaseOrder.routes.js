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
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { purchaseOrderSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(requirePermission('purchases.view'), getPurchaseOrders)
  .post(requirePermission('purchases.create'), validate(purchaseOrderSchemas.create), createPurchaseOrder);

router.route('/:id')
  .get(requirePermission('purchases.view'), getPurchaseOrderById)
  .put(requirePermission('purchases.update'), updatePurchaseOrder);

router.route('/:id/approve')
  .put(requirePermission('purchases.approve'), approvePurchaseOrder);

router.route('/:id/cancel')
  .put(requirePermission('purchases.cancel'), cancelPurchaseOrder);

router.route('/:id/receive')
  .post(requirePermission('receipts.create'), validate(purchaseOrderSchemas.receive), receivePurchaseOrder);

module.exports = router;
