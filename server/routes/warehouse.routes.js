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
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { warehouseSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.get('/next-code', authorize('COMPANY_ADMIN', 'ADMIN'), getNextWarehouseCode);

router.route('/')
  .get(getWarehouses)
  .post(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.create), createWarehouse);

router.route('/bulk')
  .post(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.bulkImport), createWarehousesBulk);

router.get('/:id/summary', getWarehouseDetailsSummary);
router.patch('/:id/status', authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.status), updateWarehouseStatus);
router.patch('/:id/archive', authorize('COMPANY_ADMIN', 'ADMIN'), archiveWarehouse);
router.patch('/:id/restore', authorize('COMPANY_ADMIN', 'ADMIN'), restoreWarehouse);

router.route('/:id')
  .get(getWarehouseById)
  .put(authorize('COMPANY_ADMIN', 'ADMIN'), validate(warehouseSchemas.update), updateWarehouse)
  .delete(authorize('COMPANY_ADMIN', 'ADMIN'), deleteWarehouse);

module.exports = router;
