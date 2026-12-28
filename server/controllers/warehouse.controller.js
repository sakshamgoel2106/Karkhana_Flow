const asyncHandler = require('express-async-handler');
const Warehouse = require('../models/Warehouse');
const { getWarehouseScope, assertWarehouseAccess } = require('../middleware/auth.middleware');
const { hasPermission } = require('../utils/permissionService');
const { AppError } = require('../utils/appError');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');
const {
  WAREHOUSE_TYPE_CODES,
  formatWarehouseLocation,
  sanitizeAddress,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
} = require('../utils/warehouseAddress');
const {
  previewNextWarehouseCode,
  generateUniqueWarehouseCode,
} = require('../services/warehouseCode.service');
const {
  assertValidWarehouseManager,
  checkWarehouseDependencies,
} = require('../services/warehouseLifecycle.service');
const {
  getWarehouseFleetSummary,
  getWarehouseSummary,
} = require('../services/warehouseSummary.service');
const {
  parseStrictBoolean,
  parseStrictNumber,
  prepareWarehouseFields,
  findSimilarWarehouseNames,
  buildWarehouseListFilter,
  buildWarehouseSort,
} = require('../services/warehouse.service');

const populateWarehouseQuery = (query) =>
  query
    .populate('manager', 'name email role')
    .populate('archivedBy', 'name email');

// @desc    Get warehouses scoped to company & user permissions
// @route   GET /api/v1/warehouses
// @access  Private
const getWarehouses = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);
  const allowedWarehouseIds = scope.isRestricted ? scope.allowedWarehouseIds : null;

  const filter = buildWarehouseListFilter({
    companyId,
    allowedWarehouseIds,
    queryParams: req.query,
  });

  const sort = buildWarehouseSort(req.query.sortBy, req.query.sortOrder);
  const isPaginated =
    String(req.query.paginated || '').toLowerCase() === 'true' ||
    req.query.page !== undefined ||
    req.query.limit !== undefined;
  const hasHighCardinalitySearch = Boolean(req.query.search && String(req.query.search).trim());

  if (!isPaginated) {
    return respondWithCache({
      req,
      res,
      module: 'warehouses',
      resource: 'list',
      group: CACHE_GROUPS.WAREHOUSES,
      ttlSeconds: 180,
      isCacheable: !hasHighCardinalitySearch,
      query: {
        isActive: req.query.isActive,
        isArchived: req.query.isArchived,
        warehouseType: req.query.warehouseType,
        manager: req.query.manager,
        sortBy: req.query.sortBy,
        sortOrder: req.query.sortOrder,
        paginated: false,
      },
      loader: async () =>
        populateWarehouseQuery(
          Warehouse.find(filter).sort(sort)
        ).lean(),
    });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 12));
  const skip = (page - 1) * limit;

  return respondWithCache({
    req,
    res,
    module: 'warehouses',
    resource: 'list_paginated',
    group: CACHE_GROUPS.WAREHOUSES,
    ttlSeconds: 180,
    isCacheable: !hasHighCardinalitySearch,
    query: {
      isActive: req.query.isActive,
      isArchived: req.query.isArchived,
      warehouseType: req.query.warehouseType,
      manager: req.query.manager,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      paginated: true,
      page,
      limit,
    },
    loader: async () => {
      const [warehouses, total, summary] = await Promise.all([
        populateWarehouseQuery(
          Warehouse.find(filter).sort(sort).skip(skip).limit(limit)
        ).lean(),
        Warehouse.countDocuments(filter),
        getWarehouseFleetSummary(companyId, allowedWarehouseIds),
      ]);

      return {
        warehouses,
        items: warehouses,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        summary,
      };
    },
  });
});

// @desc    Preview next automatically generated warehouse code
// @route   GET /api/v1/warehouses/next-code
// @access  Private
const getNextWarehouseCode = asyncHandler(async (req, res) => {
  const { country = 'India', state = '', location = '' } = req.query;
  const preview = await previewNextWarehouseCode({
    companyId: req.company._id,
    country,
    state,
    location,
  });
  res.json(preview);
});

// @desc    Get single warehouse by ID
// @route   GET /api/v1/warehouses/:id
// @access  Private
const getWarehouseById = asyncHandler(async (req, res) => {
  const query = {
    _id: req.params.id,
    company: req.company._id,
  };

  return respondWithCache({
    req,
    res,
    module: 'warehouses',
    resource: `detail_${req.params.id}`,
    group: CACHE_GROUPS.WAREHOUSES,
    ttlSeconds: 300,
    query: {},
    loader: async () => {
      const warehouse = await populateWarehouseQuery(Warehouse.findOne(query)).lean();
      if (!warehouse) {
        throw new AppError('Warehouse not found.', {
          statusCode: 404,
          code: 'WAREHOUSE_NOT_FOUND',
        });
      }

      assertWarehouseAccess(req, warehouse._id, 'warehouse');

      const dependencies = await checkWarehouseDependencies(warehouse._id, req.company._id);

      return {
        ...warehouse,
        formattedLocation: formatWarehouseLocation(warehouse.address, warehouse.location),
        dependencies: {
          blocked: dependencies.blocked,
          counts: dependencies.counts,
          reasons: dependencies.reasons,
          resolutionLinks: dependencies.resolutionLinks,
        },
      };
    },
  });
});

// @desc    Get real inventory summary & activity for a warehouse
// @route   GET /api/v1/warehouses/:id/summary
// @access  Private
const getWarehouseDetailsSummary = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    module: 'warehouses',
    resource: `summary_${req.params.id}`,
    group: CACHE_GROUPS.WAREHOUSE_SUMMARIES,
    ttlSeconds: 30,
    relevantPermissions: ['valuation.view'],
    query: {},
    loader: async () => {
      const warehouse = await Warehouse.findOne({
        _id: req.params.id,
        company: req.company._id,
      })
        .select('_id name code isActive isArchived')
        .lean();

      if (!warehouse) {
        throw new AppError('Warehouse not found.', {
          statusCode: 404,
          code: 'WAREHOUSE_NOT_FOUND',
        });
      }

      assertWarehouseAccess(req, warehouse._id, 'warehouse');

      const includeValuation = hasPermission(req, 'valuation.view');

      return getWarehouseSummary(warehouse._id, req.company._id, {
        includeValuation,
      });
    },
  });
});

// @desc    Create new warehouse
// @route   POST /api/v1/warehouses
// @access  Private (COMPANY_ADMIN)
const createWarehouse = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const prepared = prepareWarehouseFields(req.body);

  let validatedManager = null;
  if (req.body.manager) {
    validatedManager = await assertValidWarehouseManager({
      managerId: req.body.manager,
      companyId,
      warehouseId: null,
    });
  }

  const similarWarehouses = await findSimilarWarehouseNames({
    companyId,
    name: prepared.name,
  });

  const hasManualCode = Boolean(prepared.code);

  if (hasManualCode) {
    const duplicate = await Warehouse.findOne({
      company: companyId,
      code: prepared.code,
    })
      .select('_id isArchived')
      .lean();

    if (duplicate) {
      throw new AppError(
        duplicate.isArchived
          ? `Warehouse code "${prepared.code}" belongs to an archived warehouse in your company. Choose a different code or restore the archived warehouse.`
          : 'This warehouse code is already used in your company. Enter a different code.',
        {
          statusCode: 409,
          code: 'DUPLICATE_WAREHOUSE_CODE',
          fieldErrors: { code: 'This warehouse code is already used in your company.' },
        }
      );
    }
  }

  let created = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = hasManualCode
      ? prepared.code
      : await generateUniqueWarehouseCode({
          companyId,
          country: prepared.address?.country || 'India',
          state: prepared.address?.state || '',
          location: prepared.location || '',
        });

    try {
      created = await Warehouse.create({
        company: companyId,
        owner: req.user._id,
        name: prepared.name,
        code,
        warehouseType: prepared.warehouseType || 'OTHER',
        manager: validatedManager ? validatedManager._id : null,
        contactNumber: prepared.contactNumber || '',
        address: prepared.address || { country: 'India' },
        location: prepared.location || '',
        transitLeadTimeDays: prepared.transitLeadTimeDays ?? 1,
        transferCostPerUnit: prepared.transferCostPerUnit ?? 2,
        isActive: prepared.isActive ?? true,
        isArchived: false,
      });
      break;
    } catch (err) {
      if (err?.code === 11000 && !hasManualCode && attempt < 4) {
        continue;
      }
      if (err?.code === 11000) {
        throw new AppError('This warehouse code is already used in your company. Enter a different code.', {
          statusCode: 409,
          code: 'DUPLICATE_WAREHOUSE_CODE',
          fieldErrors: { code: 'This warehouse code is already used in your company.' },
        });
      }
      throw err;
    }
  }

  const populated = await populateWarehouseQuery(Warehouse.findById(created._id)).lean();
  await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  res.status(201).json({
    ...populated,
    warnings:
      similarWarehouses.length > 0
        ? [
            `Similar warehouse name found: ${similarWarehouses
              .map((w) => `${w.name} (${w.code})`)
              .join(', ')}.`,
          ]
        : [],
  });
});

// @desc    Update warehouse details
// @route   PUT /api/v1/warehouses/:id
// @access  Private (COMPANY_ADMIN)
const updateWarehouse = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const warehouse = await Warehouse.findOne({
    _id: req.params.id,
    company: companyId,
  });

  if (!warehouse) {
    throw new AppError('Warehouse not found.', {
      statusCode: 404,
      code: 'WAREHOUSE_NOT_FOUND',
    });
  }

  if (warehouse.isArchived) {
    throw new AppError('Cannot edit an archived warehouse. Restore it first before modifying details.', {
      statusCode: 400,
      code: 'WAREHOUSE_ARCHIVED',
    });
  }

  const prepared = prepareWarehouseFields(req.body, { existing: warehouse });

  if (prepared.code && prepared.code !== warehouse.code) {
    const duplicate = await Warehouse.findOne({
      company: companyId,
      code: prepared.code,
      _id: { $ne: warehouse._id },
    })
      .select('_id isArchived')
      .lean();

    if (duplicate) {
      throw new AppError(
        duplicate.isArchived
          ? `Warehouse code "${prepared.code}" is reserved by an archived warehouse in your company.`
          : 'This warehouse code is already used in your company. Enter a different code.',
        {
          statusCode: 409,
          code: 'DUPLICATE_WAREHOUSE_CODE',
          fieldErrors: { code: 'This warehouse code is already used in your company.' },
        }
      );
    }
    warehouse.code = prepared.code;
  }

  if (req.body.manager !== undefined) {
    if (!req.body.manager) {
      warehouse.manager = null;
    } else {
      const validMgr = await assertValidWarehouseManager({
        managerId: req.body.manager,
        companyId,
        warehouseId: warehouse._id,
      });
      warehouse.manager = validMgr._id;
    }
  }

  if (prepared.isActive === false && warehouse.isActive === true) {
    const depCheck = await checkWarehouseDependencies(warehouse._id, companyId);
    if (depCheck.blocked) {
      throw new AppError(depCheck.buildMessage('deactivated'), {
        statusCode: 409,
        code: 'WAREHOUSE_HAS_DEPENDENCIES',
        fieldErrors: { isActive: depCheck.buildMessage('deactivated') },
      });
    }
  }

  if (prepared.name !== undefined) warehouse.name = prepared.name;
  if (prepared.warehouseType !== undefined) warehouse.warehouseType = prepared.warehouseType;
  if (prepared.contactNumber !== undefined) warehouse.contactNumber = prepared.contactNumber;
  if (prepared.address !== undefined) warehouse.address = prepared.address;
  if (prepared.location !== undefined) warehouse.location = prepared.location;
  if (prepared.isActive !== undefined) warehouse.isActive = prepared.isActive;
  if (prepared.transitLeadTimeDays !== undefined) {
    warehouse.transitLeadTimeDays = prepared.transitLeadTimeDays;
  }
  if (prepared.transferCostPerUnit !== undefined) {
    warehouse.transferCostPerUnit = prepared.transferCostPerUnit;
  }

  const similarWarehouses = prepared.name
    ? await findSimilarWarehouseNames({
        companyId,
        name: warehouse.name,
        excludeId: warehouse._id,
      })
    : [];

  try {
    await warehouse.save();
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError('This warehouse code is already used in your company. Enter a different code.', {
        statusCode: 409,
        code: 'DUPLICATE_WAREHOUSE_CODE',
        fieldErrors: { code: 'This warehouse code is already used in your company.' },
      });
    }
    throw err;
  }

  const populated = await populateWarehouseQuery(Warehouse.findById(warehouse._id)).lean();
  await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  res.json({
    ...populated,
    warnings:
      similarWarehouses.length > 0
        ? [
            `Similar warehouse name found: ${similarWarehouses
              .map((w) => `${w.name} (${w.code})`)
              .join(', ')}.`,
          ]
        : [],
  });
});

// @desc    Activate or deactivate warehouse
// @route   PATCH /api/v1/warehouses/:id/status
// @access  Private (COMPANY_ADMIN)
const updateWarehouseStatus = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const { isActive } = req.body;

  const warehouse = await Warehouse.findOne({ _id: req.params.id, company: companyId });
  if (!warehouse) {
    throw new AppError('Warehouse not found.', {
      statusCode: 404,
      code: 'WAREHOUSE_NOT_FOUND',
    });
  }

  if (warehouse.isArchived) {
    throw new AppError('Archived warehouses must be restored before changing active status.', {
      statusCode: 400,
      code: 'WAREHOUSE_ARCHIVED',
    });
  }

  if (isActive === false && warehouse.isActive === true) {
    const depCheck = await checkWarehouseDependencies(warehouse._id, companyId);
    if (depCheck.blocked) {
      const message = depCheck.buildMessage('deactivated');
      return res.status(409).json({
        success: false,
        code: 'WAREHOUSE_HAS_DEPENDENCIES',
        message,
        dependencies: depCheck.counts,
        reasons: depCheck.reasons,
        resolutionLinks: depCheck.resolutionLinks,
      });
    }
  }

  warehouse.isActive = isActive;
  await warehouse.save();

  const populated = await populateWarehouseQuery(Warehouse.findById(warehouse._id)).lean();
  await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  res.json(populated);
});

const performArchive = async (req, res) => {
  const companyId = req.company._id;
  const warehouse = await Warehouse.findOne({ _id: req.params.id, company: companyId });

  if (!warehouse) {
    throw new AppError('Warehouse not found.', {
      statusCode: 404,
      code: 'WAREHOUSE_NOT_FOUND',
    });
  }

  if (warehouse.isArchived) {
    throw new AppError('Warehouse is already archived.', {
      statusCode: 400,
      code: 'ALREADY_ARCHIVED',
    });
  }

  const depCheck = await checkWarehouseDependencies(warehouse._id, companyId);
  if (depCheck.blocked) {
    const message = depCheck.buildMessage('archived');
    return res.status(409).json({
      success: false,
      code: 'WAREHOUSE_HAS_DEPENDENCIES',
      message,
      dependencies: depCheck.counts,
      reasons: depCheck.reasons,
      resolutionLinks: depCheck.resolutionLinks,
    });
  }

  warehouse.isArchived = true;
  warehouse.isActive = false;
  warehouse.archivedAt = new Date();
  warehouse.archivedBy = req.user._id;
  await warehouse.save();

  const populated = await populateWarehouseQuery(Warehouse.findById(warehouse._id)).lean();
  await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  return res.json({
    message: `Warehouse "${warehouse.name}" archived safely. Historical records remain intact.`,
    warehouse: populated,
  });
};

// @desc    Safely archive warehouse after dependency verification
// @route   PATCH /api/v1/warehouses/:id/archive
// @access  Private (COMPANY_ADMIN)
const archiveWarehouse = asyncHandler(performArchive);

// @desc    Backward-compatible DELETE route maps to safe archival
// @route   DELETE /api/v1/warehouses/:id
// @access  Private (COMPANY_ADMIN)
const deleteWarehouse = asyncHandler(performArchive);

// @desc    Restore an archived warehouse (returns in INACTIVE state)
// @route   PATCH /api/v1/warehouses/:id/restore
// @access  Private (COMPANY_ADMIN)
const restoreWarehouse = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const warehouse = await Warehouse.findOne({ _id: req.params.id, company: companyId });

  if (!warehouse) {
    throw new AppError('Warehouse not found.', {
      statusCode: 404,
      code: 'WAREHOUSE_NOT_FOUND',
    });
  }

  if (!warehouse.isArchived) {
    throw new AppError('Warehouse is not archived.', {
      statusCode: 400,
      code: 'NOT_ARCHIVED',
    });
  }

  warehouse.isArchived = false;
  warehouse.isActive = false;
  warehouse.archivedAt = null;
  warehouse.archivedBy = null;
  await warehouse.save();

  const populated = await populateWarehouseQuery(Warehouse.findById(warehouse._id)).lean();
  await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  res.json({
    message: `Warehouse "${warehouse.name}" restored in Inactive state. Activate it when ready for operations.`,
    warehouse: populated,
  });
});

// @desc    Bulk import warehouses with zero-preserving & strict boolean validation
// @route   POST /api/v1/warehouses/bulk
// @access  Private (COMPANY_ADMIN)
const createWarehousesBulk = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const { warehouses } = req.body;

  if (!Array.isArray(warehouses) || warehouses.length === 0) {
    throw new AppError('Please provide an array of warehouses to import.', {
      statusCode: 400,
      code: 'EMPTY_IMPORT',
    });
  }

  const existingWarehouses = await Warehouse.find({ company: companyId })
    .select('code isArchived')
    .lean();
  const usedCodeSet = new Set(existingWarehouses.map((w) => String(w.code || '').toUpperCase()));

  const created = [];
  const skipped = [];
  const failed = [];

  for (let i = 0; i < warehouses.length; i += 1) {
    const row = warehouses[i] || {};
    const rowNum = i + 1;
    const rawName = String(row.name || '').trim().replace(/\s+/g, ' ');
    let resolvedCode = String(row.code || '').trim().toUpperCase().replace(/\s+/g, '-');

    if (!rawName || rawName.length < 2 || rawName.length > 100) {
      failed.push({
        row: rowNum,
        code: resolvedCode || 'N/A',
        error: 'Warehouse name must be between 2 and 100 characters.',
      });
      continue;
    }

    if (resolvedCode) {
      if (!/^[A-Z0-9-]+$/.test(resolvedCode) || resolvedCode.length > 40) {
        failed.push({
          row: rowNum,
          code: resolvedCode,
          error: 'Code may only contain uppercase letters, numbers, and hyphens (max 40 chars).',
        });
        continue;
      }
      if (usedCodeSet.has(resolvedCode)) {
        skipped.push({
          row: rowNum,
          code: resolvedCode,
          reason: `Warehouse code '${resolvedCode}' already exists in this company.`,
        });
        continue;
      }
    }

    let parsedType = row.warehouseType ? String(row.warehouseType).trim().toUpperCase() : 'OTHER';
    if (!WAREHOUSE_TYPE_CODES.includes(parsedType)) {
      failed.push({
        row: rowNum,
        code: resolvedCode || rawName,
        error: `Invalid warehouseType '${parsedType}'.`,
      });
      continue;
    }

    let parsedLeadTime;
    let parsedTransferCost;
    let parsedIsActive;
    try {
      parsedLeadTime = parseStrictNumber(row.transitLeadTimeDays, {
        field: 'transitLeadTimeDays',
        label: 'Transfer lead time',
        integer: true,
        min: 0,
        fallback: 1,
      });
      parsedTransferCost = parseStrictNumber(row.transferCostPerUnit, {
        field: 'transferCostPerUnit',
        label: 'Transfer cost per unit',
        integer: false,
        min: 0,
        fallback: 2,
      });
      parsedIsActive =
        row.isActive !== undefined && row.isActive !== ''
          ? parseStrictBoolean(row.isActive, 'isActive')
          : true;
    } catch (err) {
      failed.push({ row: rowNum, code: resolvedCode || rawName, error: err.message });
      continue;
    }

    const address = sanitizeAddress(
      row.address || {
        country: row.country || 'India',
        state: row.state || '',
        city: row.city || '',
        postalCode: row.postalCode || '',
        addressLine1: row.addressLine1 || '',
        addressLine2: row.addressLine2 || '',
      }
    );

    const postalErr = validatePostalCodeForCountry(address.postalCode, address.country);
    if (postalErr) {
      failed.push({ row: rowNum, code: resolvedCode || rawName, error: postalErr });
      continue;
    }

    const phoneCheck = normalizeAndValidateContactNumber(row.contactNumber ?? '', address.country);
    if (!phoneCheck.valid) {
      failed.push({ row: rowNum, code: resolvedCode || rawName, error: phoneCheck.error });
      continue;
    }

    const formattedLocation = formatWarehouseLocation(address, row.location || '');

    if (!resolvedCode) {
      resolvedCode = await generateUniqueWarehouseCode({
        companyId,
        country: address.country,
        state: address.state,
        location: formattedLocation,
      });
    }

    try {
      const newWarehouse = await Warehouse.create({
        company: companyId,
        owner: req.user._id,
        name: rawName,
        code: resolvedCode,
        warehouseType: parsedType,
        contactNumber: phoneCheck.value,
        address,
        location: formattedLocation,
        transitLeadTimeDays: parsedLeadTime,
        transferCostPerUnit: parsedTransferCost,
        isActive: parsedIsActive,
        isArchived: false,
      });

      usedCodeSet.add(resolvedCode);
      created.push({ ...newWarehouse.toObject(), row: rowNum });
    } catch (err) {
      if (err?.code === 11000) {
        skipped.push({
          row: rowNum,
          code: resolvedCode,
          reason: `Warehouse code '${resolvedCode}' already exists in this company.`,
        });
      } else {
        failed.push({ row: rowNum, code: resolvedCode, error: err.message });
      }
    }
  }

  if (created.length > 0) {
    await invalidateByMutation(req, 'WAREHOUSE_CHANGED');
  }

  res.status(created.length > 0 ? 201 : 200).json({
    message: `Bulk import complete: ${created.length} created, ${skipped.length} skipped, ${failed.length} failed.`,
    createdCount: created.length,
    skippedCount: skipped.length,
    failedCount: failed.length,
    created,
    skipped,
    failed,
  });
});

module.exports = {
  getWarehouses,
  getNextWarehouseCode,
  getWarehouseById,
  getWarehouseDetailsSummary,
  createWarehouse,
  updateWarehouse,
  updateWarehouseStatus,
  archiveWarehouse,
  restoreWarehouse,
  createWarehousesBulk,
  deleteWarehouse,
};
