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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { productSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(requirePermission('products.view'), getProducts)
  .post(requirePermission('products.create'), validate(productSchemas.create), createProduct);

router.route('/categories')
  .get(requirePermission('products.view'), getProductCategories);

router.route('/lookup')
  .get(requirePermission('products.view'), lookupProductByCode);

router.route('/bulk')
  .post(requirePermission('products.create'), validate(productSchemas.bulkImport), createProductsBulk);

router.route('/:id/tracking-eligibility')
  .get(requirePermission('products.view'), getTrackingEligibility);

router.route('/:id')
  .get(requirePermission('products.view'), getProductById)
  .put(requirePermission('products.update'), validate(productSchemas.update), updateProduct)
  .delete(requirePermission('products.delete'), deleteProduct);

module.exports = router;
