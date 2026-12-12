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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { productSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(getProducts)
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(productSchemas.create), createProduct);

router.route('/categories')
  .get(getProductCategories);

router.route('/lookup')
  .get(lookupProductByCode);

router.route('/bulk')
  .post(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(productSchemas.bulkImport), createProductsBulk);

router.route('/:id/tracking-eligibility')
  .get(getTrackingEligibility);

router.route('/:id')
  .get(getProductById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), validate(productSchemas.update), updateProduct)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteProduct);

module.exports = router;
