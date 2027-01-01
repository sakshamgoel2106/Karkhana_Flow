const express = require('express');
const router = express.Router();
const {
  getWarehouses,
  getNextWarehouseCode,
  createWarehouse,
  createWarehousesBulk,
  getWarehouseById,
  getWarehouseDetailsSummary,
  updateWarehouse,
  updateWarehouseStatus,
  archiveWarehouse,
  restoreWarehouse,
  deleteWarehouse,
} = require('../controllers/warehouse.controller');
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { warehouseSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const warehouseWriteLimiter = createRateLimiter('WAREHOUSE_WRITE');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.get('/next-code', readLimiter, requirePermission('warehouses.create'), getNextWarehouseCode);

router.route('/')
  .get(readLimiter, requirePermission('warehouses.view'), getWarehouses)
  .post(warehouseWriteLimiter, requirePermission('warehouses.create'), validate(warehouseSchemas.create), createWarehouse);

router.route('/bulk')
  .post(warehouseWriteLimiter, requirePermission('warehouses.create'), validate(warehouseSchemas.bulkImport), createWarehousesBulk);

router.get('/:id/summary', readLimiter, requirePermission('warehouses.view'), getWarehouseDetailsSummary);
router.patch('/:id/status', warehouseWriteLimiter, requirePermission('warehouses.update'), validate(warehouseSchemas.status), updateWarehouseStatus);
router.patch('/:id/archive', warehouseWriteLimiter, requirePermission('warehouses.archive'), archiveWarehouse);
router.patch('/:id/restore', warehouseWriteLimiter, requirePermission('warehouses.archive'), restoreWarehouse);

router.route('/:id')
  .get(readLimiter, requirePermission('warehouses.view'), getWarehouseById)
  .put(warehouseWriteLimiter, requirePermission('warehouses.update'), validate(warehouseSchemas.update), updateWarehouse)
  .delete(warehouseWriteLimiter, requirePermission('warehouses.delete'), deleteWarehouse);

module.exports = router;
