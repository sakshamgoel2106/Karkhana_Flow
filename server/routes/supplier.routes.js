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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { supplierSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.get('/next-code', requirePermission('suppliers.create'), getNextSupplierCode);

router.route('/')
  .get(requirePermission('suppliers.view'), getSuppliers)
  .post(requirePermission('suppliers.create'), validate(supplierSchemas.create), createSupplier);

router.get('/:id/summary', requirePermission('suppliers.view'), getSupplierSummary);
router.get('/:id/purchase-orders', requirePermission('suppliers.view'), getSupplierPurchaseOrders);
router.patch('/:id/status', requirePermission('suppliers.update'), validate(supplierSchemas.status), updateSupplierStatus);
router.patch('/:id/archive', requirePermission('suppliers.update'), archiveSupplier);
router.patch('/:id/restore', requirePermission('suppliers.update'), restoreSupplier);

router.route('/:id')
  .get(requirePermission('suppliers.view'), getSupplierById)
  .put(requirePermission('suppliers.update'), validate(supplierSchemas.update), updateSupplier)
  .delete(requirePermission('suppliers.delete'), deleteSupplier);

module.exports = router;
