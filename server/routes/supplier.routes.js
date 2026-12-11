const express = require('express');
const router = express.Router();
const {
  getSuppliers,
  createSupplier,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
} = require('../controllers/supplier.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');

router.use(protect);
router.use(requireCompany);

router.route('/')
  .get(getSuppliers)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), createSupplier);

router.route('/:id')
  .get(getSupplierById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), updateSupplier)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteSupplier);

module.exports = router;
