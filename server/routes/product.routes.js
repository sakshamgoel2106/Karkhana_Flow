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
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { productSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const productWriteLimiter = createRateLimiter('PRODUCT_WRITE');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(readLimiter, requirePermission('products.view'), getProducts)
  .post(productWriteLimiter, requirePermission('products.create'), validate(productSchemas.create), createProduct);

router.route('/categories')
  .get(readLimiter, requirePermission('products.view'), getProductCategories);

router.route('/lookup')
  .get(readLimiter, requirePermission('products.view'), lookupProductByCode);

router.route('/bulk')
  .post(productWriteLimiter, requirePermission('products.create'), validate(productSchemas.bulkImport), createProductsBulk);

router.route('/:id/tracking-eligibility')
  .get(readLimiter, requirePermission('products.view'), getTrackingEligibility);

router.route('/:id')
  .get(readLimiter, requirePermission('products.view'), getProductById)
  .put(productWriteLimiter, requirePermission('products.update'), validate(productSchemas.update), updateProduct)
  .delete(productWriteLimiter, requirePermission('products.delete'), deleteProduct);

module.exports = router;
