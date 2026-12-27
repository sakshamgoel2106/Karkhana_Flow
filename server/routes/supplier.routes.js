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
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { supplierSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.get('/next-code', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), getNextSupplierCode);

router.route('/')
  .get(getSuppliers)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(supplierSchemas.create), createSupplier);

router.get('/:id/summary', getSupplierSummary);
router.get('/:id/purchase-orders', getSupplierPurchaseOrders);
router.patch('/:id/status', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(supplierSchemas.status), updateSupplierStatus);
router.patch('/:id/archive', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), archiveSupplier);
router.patch('/:id/restore', authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), restoreSupplier);

router.route('/:id')
  .get(getSupplierById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(supplierSchemas.update), updateSupplier)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteSupplier);

module.exports = router;
