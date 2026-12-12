const asyncHandler = require('express-async-handler');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const { AppError } = require('../utils/appError');

// @desc    Get all warehouses (scoped to assigned warehouses for restricted members)
// @route   GET /api/v1/warehouses
// @access  Private
const getWarehouses = asyncHandler(async (req, res) => {
  const query = {};
  if (req.company) {
    query.company = req.company._id;
  }
  if (req.membership && req.membership.role !== 'COMPANY_ADMIN' && req.membership.warehouseIds?.length > 0) {
    query._id = { $in: req.membership.warehouseIds };
  }
  const warehouses = await Warehouse.find(query).sort({ createdAt: -1 });
  res.json(warehouses);
});

// @desc    Create a warehouse
// @route   POST /api/v1/warehouses
// @access  Private (COMPANY_ADMIN only)
const createWarehouse = asyncHandler(async (req, res) => {
  const { name, code, location, isActive, transitLeadTimeDays, transferCostPerUnit } = req.body;

  const codeQuery = { code };
  if (req.company) codeQuery.company = req.company._id;
  const warehouseExists = await Warehouse.findOne(codeQuery);
  if (warehouseExists) {
    throw new AppError('This warehouse code is already used in your company. Enter a different code.', {
      statusCode: 400,
      code: 'DUPLICATE_CODE',
      fieldErrors: { code: 'This warehouse code is already used in your company. Enter a different code.' },
    });
  }

  const warehouse = await Warehouse.create({
    name, 
    code, 
    location, 
    isActive: isActive !== undefined ? isActive : true,
    transitLeadTimeDays: transitLeadTimeDays || 1,
    transferCostPerUnit: transferCostPerUnit || 2,
    company: req.company?._id,
    owner: req.user._id
  });

  res.status(201).json(warehouse);
});

// @desc    Get warehouse by ID (enforces warehouse-level permission)
// @route   GET /api/v1/warehouses/:id
// @access  Private
const getWarehouseById = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const warehouse = await Warehouse.findOne(query);
  if (!warehouse) {
    res.status(404);
    throw new Error('Warehouse not found');
  }

  if (req.membership && req.membership.role !== 'COMPANY_ADMIN' && req.membership.warehouseIds?.length > 0) {
    const isAllowed = req.membership.warehouseIds.some(wId => wId.toString() === warehouse._id.toString());
    if (!isAllowed) {
      res.status(403);
      throw new Error('Access denied: You do not have permission for this warehouse');
    }
  }

  res.json(warehouse);
});

// @desc    Update a warehouse
// @route   PUT /api/v1/warehouses/:id
// @access  Private (COMPANY_ADMIN only)
const updateWarehouse = asyncHandler(async (req, res) => {
  const { name, code, location, isActive, transitLeadTimeDays, transferCostPerUnit } = req.body;

  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const warehouse = await Warehouse.findOne(query);

  if (warehouse) {
    if (code && code !== warehouse.code) {
      const codeQuery = { code };
      if (req.company) codeQuery.company = req.company._id;
      const warehouseExists = await Warehouse.findOne(codeQuery);
      if (warehouseExists) {
        throw new AppError('This warehouse code is already used in your company. Enter a different code.', {
          statusCode: 400,
          code: 'DUPLICATE_CODE',
          fieldErrors: { code: 'This warehouse code is already used in your company. Enter a different code.' },
        });
      }
    }

    warehouse.name = name || warehouse.name;
    warehouse.code = code || warehouse.code;
    warehouse.location = location !== undefined ? location : warehouse.location;
    warehouse.isActive = isActive !== undefined ? isActive : warehouse.isActive;
    if (transitLeadTimeDays !== undefined) warehouse.transitLeadTimeDays = transitLeadTimeDays;
    if (transferCostPerUnit !== undefined) warehouse.transferCostPerUnit = transferCostPerUnit;

    const updatedWarehouse = await warehouse.save();
    res.json(updatedWarehouse);
  } else {
    res.status(404);
    throw new Error('Warehouse not found');
  }
});

// @desc    Delete a warehouse
// @route   DELETE /api/v1/warehouses/:id
// @access  Private (COMPANY_ADMIN only)
const deleteWarehouse = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const warehouse = await Warehouse.findOne(query);

  if (!warehouse) {
    res.status(404);
    throw new Error('Warehouse not found');
  }

  const stockExists = await Stock.findOne({ warehouse: warehouse._id, quantity: { $gt: 0 } });
  if (stockExists) {
    res.status(400);
    throw new Error('Cannot delete warehouse with existing stock.');
  }

  await warehouse.deleteOne();
  res.json({ message: 'Warehouse removed' });
});

// @desc    Bulk create warehouses from Excel / CSV / JSON
// @route   POST /api/v1/warehouses/bulk
// @access  Private (COMPANY_ADMIN, ADMIN)
const createWarehousesBulk = asyncHandler(async (req, res) => {
  const warehouses = req.body.warehouses || req.body.items || req.body.data;

  if (!warehouses || !Array.isArray(warehouses) || warehouses.length === 0) {
    res.status(400);
    throw new Error('Please provide an array of warehouses to import');
  }

  const companyId = req.company ? req.company._id : null;
  const ownerId = req.user ? req.user._id : null;

  // Fetch existing warehouse codes for duplicate detection
  const codeQuery = {};
  if (companyId) codeQuery.company = companyId;
  const existingWarehouses = await Warehouse.find(codeQuery).select('code');
  const existingCodeSet = new Set(existingWarehouses.map(w => w.code.toLowerCase().trim()));

  const created = [];
  const errors = [];
  const seenBatchCodes = new Set();

  for (let idx = 0; idx < warehouses.length; idx++) {
    const w = warehouses[idx];
    const rowNum = idx + 1;

    const name = w.name ? String(w.name).trim() : '';
    const code = w.code ? String(w.code).trim().toUpperCase() : '';

    if (!name) {
      errors.push({
        row: rowNum,
        column: 'name',
        code,
        error: 'Warehouse name is required',
        correction: 'Enter a facility name in the "name" column.',
      });
      continue;
    }
    if (!code) {
      errors.push({
        row: rowNum,
        column: 'code',
        code,
        error: 'Warehouse facility code is required',
        correction: 'Provide a unique facility code in the "code" column.',
      });
      continue;
    }

    const codeLower = code.toLowerCase();
    if (existingCodeSet.has(codeLower)) {
      errors.push({
        row: rowNum,
        column: 'code',
        code,
        error: `Warehouse code "${code}" already exists in company`,
        correction: `Change "${code}" to an unused warehouse code.`,
      });
      continue;
    }
    if (seenBatchCodes.has(codeLower)) {
      errors.push({
        row: rowNum,
        column: 'code',
        code,
        error: `Duplicate warehouse code "${code}" found in batch`,
        correction: 'Ensure each row has a unique value in the "code" column.',
      });
      continue;
    }
    seenBatchCodes.add(codeLower);

    try {
      const transitLeadTimeDays = Number(w.transitLeadTimeDays || 1);
      const transferCostPerUnit = Number(w.transferCostPerUnit || 2);
      const isActive = w.isActive !== undefined ? Boolean(w.isActive) : true;

      const newWarehouse = await Warehouse.create({
        name,
        code,
        location: w.location || '',
        transitLeadTimeDays: isNaN(transitLeadTimeDays) ? 1 : transitLeadTimeDays,
        transferCostPerUnit: isNaN(transferCostPerUnit) ? 2 : transferCostPerUnit,
        isActive,
        company: companyId,
        owner: ownerId
      });

      existingCodeSet.add(codeLower);
      created.push({ ...newWarehouse.toObject(), row: rowNum });
    } catch (err) {
      errors.push({
        row: rowNum,
        column: 'row',
        code,
        error: 'Could not save this warehouse row.',
        correction: 'Verify transitLeadTimeDays and transferCostPerUnit are non-negative numbers.',
      });
    }
  }

  res.status(201).json({
    message: `Successfully imported ${created.length} warehouse(s)${errors.length ? ` (${errors.length} skipped or failed)` : ''}`,
    total: warehouses.length,
    successCount: created.length,
    failedCount: errors.length,
    savedRows: created.map((c) => ({ row: c.row, _id: c._id, name: c.name, code: c.code })),
    created,
    errors
  });
});

module.exports = {
  getWarehouses,
  createWarehouse,
  createWarehousesBulk,
  getWarehouseById,
  updateWarehouse,
  deleteWarehouse
};
