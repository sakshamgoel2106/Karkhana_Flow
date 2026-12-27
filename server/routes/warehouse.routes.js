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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { warehouseSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.get('/next-code', requirePermission('warehouses.create'), getNextWarehouseCode);

router.route('/')
  .get(requirePermission('warehouses.view'), getWarehouses)
  .post(requirePermission('warehouses.create'), validate(warehouseSchemas.create), createWarehouse);

router.route('/bulk')
  .post(requirePermission('warehouses.create'), validate(warehouseSchemas.bulkImport), createWarehousesBulk);

router.get('/:id/summary', requirePermission('warehouses.view'), getWarehouseDetailsSummary);
router.patch('/:id/status', requirePermission('warehouses.update'), validate(warehouseSchemas.status), updateWarehouseStatus);
router.patch('/:id/archive', requirePermission('warehouses.archive'), archiveWarehouse);
router.patch('/:id/restore', requirePermission('warehouses.archive'), restoreWarehouse);

router.route('/:id')
  .get(requirePermission('warehouses.view'), getWarehouseById)
  .put(requirePermission('warehouses.update'), validate(warehouseSchemas.update), updateWarehouse)
  .delete(requirePermission('warehouses.delete'), deleteWarehouse);

module.exports = router;
