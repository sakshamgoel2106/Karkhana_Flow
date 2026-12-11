const express = require('express');
const router = express.Router();
const {
  getProducts,
  lookupProductByCode,
  getProductCategories,
  createProduct,
  createProductsBulk,
  getProductById,
  getTrackingEligibility,
  updateProduct,
  deleteProduct
} = require('../controllers/product.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');

router.use(protect);
router.use(requireCompany);

router.route('/')
  .get(getProducts)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), createProduct);

router.route('/categories')
  .get(getProductCategories);

router.route('/lookup')
  .get(lookupProductByCode);

router.route('/bulk')
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), createProductsBulk);

router.route('/:id/tracking-eligibility')
  .get(getTrackingEligibility);

router.route('/:id')
  .get(getProductById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), updateProduct)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteProduct);

module.exports = router;
