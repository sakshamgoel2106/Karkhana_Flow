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
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { purchaseOrderSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const poWriteLimiter = createRateLimiter('PURCHASE_ORDER_WRITE');
const decisionLimiter = createRateLimiter('INVENTORY_DECISION');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(readLimiter, requirePermission('purchases.view'), getPurchaseOrders)
  .post(poWriteLimiter, requirePermission('purchases.create'), validate(purchaseOrderSchemas.create), createPurchaseOrder);

router.route('/:id')
  .get(readLimiter, requirePermission('purchases.view'), getPurchaseOrderById)
  .put(poWriteLimiter, requirePermission('purchases.update'), updatePurchaseOrder);

router.route('/:id/approve')
  .put(poWriteLimiter, requirePermission('purchases.approve'), approvePurchaseOrder);

router.route('/:id/cancel')
  .put(poWriteLimiter, requirePermission('purchases.cancel'), cancelPurchaseOrder);

router.route('/:id/receive')
  .post(decisionLimiter, requirePermission('receipts.create'), validate(purchaseOrderSchemas.receive), receivePurchaseOrder);

module.exports = router;
