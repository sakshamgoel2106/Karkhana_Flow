const express = require('express');
const router = express.Router();
const {
  getWarehouses,
  createWarehouse,
  createWarehousesBulk,
  getWarehouseById,
  updateWarehouse,
  deleteWarehouse
} = require('../controllers/warehouse.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { warehouseSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(getWarehouses)
  .post(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.create), createWarehouse);

router.route('/bulk')
  .post(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.bulkImport), createWarehousesBulk);

router.route('/:id')
  .get(getWarehouseById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.update), updateWarehouse)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteWarehouse);

module.exports = router;
