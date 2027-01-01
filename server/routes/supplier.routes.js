const express = require('express');
const router = express.Router();
const {
  getSuppliers,
  getNextSupplierCode,
  createSupplier,
  getSupplierById,
  getSupplierSummary,
  getSupplierPurchaseOrders,
  updateSupplier,
  updateSupplierStatus,
  archiveSupplier,
  restoreSupplier,
  deleteSupplier,
} = require('../controllers/supplier.controller');
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { supplierSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const supplierWriteLimiter = createRateLimiter('PURCHASE_ORDER_WRITE');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.get('/next-code', readLimiter, requirePermission('suppliers.create'), getNextSupplierCode);

router.route('/')
  .get(readLimiter, requirePermission('suppliers.view'), getSuppliers)
  .post(supplierWriteLimiter, requirePermission('suppliers.create'), validate(supplierSchemas.create), createSupplier);

router.get('/:id/summary', readLimiter, requirePermission('suppliers.view'), getSupplierSummary);
router.get('/:id/purchase-orders', readLimiter, requirePermission('suppliers.view'), getSupplierPurchaseOrders);
router.patch('/:id/status', supplierWriteLimiter, requirePermission('suppliers.update'), validate(supplierSchemas.status), updateSupplierStatus);
router.patch('/:id/archive', supplierWriteLimiter, requirePermission('suppliers.update'), archiveSupplier);
router.patch('/:id/restore', supplierWriteLimiter, requirePermission('suppliers.update'), restoreSupplier);

router.route('/:id')
  .get(readLimiter, requirePermission('suppliers.view'), getSupplierById)
  .put(supplierWriteLimiter, requirePermission('suppliers.update'), validate(supplierSchemas.update), updateSupplier)
  .delete(supplierWriteLimiter, requirePermission('suppliers.delete'), deleteSupplier);

module.exports = router;
