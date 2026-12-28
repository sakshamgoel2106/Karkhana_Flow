const asyncHandler = require('express-async-handler');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const { getWarehouseScope, applyWarehouseFilter } = require('../middleware/auth.middleware');
const { AppError } = require('../utils/appError');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');
const { formatSupplierLocation } = require('../utils/supplierAddress');
const {
  previewNextSupplierCode,
  generateUniqueSupplierCode,
} = require('../services/supplierCode.service');
const { checkSupplierDependencies } = require('../services/supplierLifecycle.service');
const {
  getSupplierFleetSummary,
  getSupplierStatistics,
} = require('../services/supplierSummary.service');
const {
  prepareSupplierFields,
  buildSupplierListFilter,
  buildSupplierSort,
} = require('../services/supplier.service');

const populateSupplierQuery = (query) =>
  query
    .populate('archivedBy', 'name email')
    .populate('updatedBy', 'name email');

// @desc    List company suppliers (array default for compatibility; object envelope when paginated)
// @route   GET /api/v1/suppliers
// @access  Private
const getSuppliers = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const filter = buildSupplierListFilter({ companyId, queryParams: req.query });
  const sort = buildSupplierSort(req.query.sortBy, req.query.sortOrder);

  const isPaginated =
    String(req.query.paginated || '').toLowerCase() === 'true' ||
    req.query.page !== undefined ||
    req.query.limit !== undefined;
  const hasHighCardinalitySearch = Boolean(req.query.search && String(req.query.search).trim());

  if (!isPaginated) {
    return respondWithCache({
      req,
      res,
      module: 'suppliers',
      resource: 'list',
      group: CACHE_GROUPS.SUPPLIERS,
      ttlSeconds: 180,
      isCacheable: !hasHighCardinalitySearch,
      query: {
        status: req.query.status,
        paymentTermsType: req.query.paymentTermsType,
        sortBy: req.query.sortBy,
        sortOrder: req.query.sortOrder,
        paginated: false,
      },
      loader: async () => populateSupplierQuery(Supplier.find(filter).sort(sort)).lean(),
    });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 12));
  const skip = (page - 1) * limit;

  return respondWithCache({
    req,
    res,
    module: 'suppliers',
    resource: 'list_paginated',
    group: CACHE_GROUPS.SUPPLIERS,
    ttlSeconds: 180,
    isCacheable: !hasHighCardinalitySearch,
    query: {
      status: req.query.status,
      paymentTermsType: req.query.paymentTermsType,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      paginated: true,
      page,
      limit,
    },
    loader: async () => {
      const [suppliers, total, summary] = await Promise.all([
        populateSupplierQuery(Supplier.find(filter).sort(sort).skip(skip).limit(limit)).lean(),
        Supplier.countDocuments(filter),
        getSupplierFleetSummary(companyId),
      ]);

      return {
        suppliers,
        items: suppliers,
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

// @desc    Preview next automatically generated supplier code
// @route   GET /api/v1/suppliers/next-code
// @access  Private (COMPANY_ADMIN, MANAGER)
const getNextSupplierCode = asyncHandler(async (req, res) => {
  const preview = await previewNextSupplierCode(req.company._id);
  res.json(preview);
});

// @desc    Create supplier inside active company
// @route   POST /api/v1/suppliers
// @access  Private (COMPANY_ADMIN, MANAGER)
const createSupplier = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const prepared = prepareSupplierFields(req.body);

  const hasManualCode = Boolean(prepared.code);
  if (hasManualCode) {
    const existingCode = await Supplier.findOne({
      company: companyId,
      code: prepared.code,
    })
      .select('_id status')
      .lean();

    if (existingCode) {
      throw new AppError(
        existingCode.status === 'ARCHIVED'
          ? `Supplier with code '${prepared.code}' belongs to an archived supplier in your company.`
          : `Supplier with code '${prepared.code}' already exists in active company`,
        {
          statusCode: 400,
          code: 'DUPLICATE_SUPPLIER_CODE',
          fieldErrors: { code: `Supplier code '${prepared.code}' is already in use.` },
        }
      );
    }
  }

  if (prepared.gstin) {
    const existingGstin = await Supplier.findOne({
      company: companyId,
      gstin: prepared.gstin,
    })
      .select('_id name code status')
      .lean();

    if (existingGstin) {
      throw new AppError(
        `GSTIN ${prepared.gstin} is already registered for supplier "${existingGstin.name}".`,
        {
          statusCode: 400,
          code: 'DUPLICATE_SUPPLIER_GSTIN',
          fieldErrors: { gstin: 'This GSTIN is already used by another supplier in your company.' },
        }
      );
    }
  }

  let supplier = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const resolvedCode = hasManualCode
      ? prepared.code
      : await generateUniqueSupplierCode(companyId);

    try {
      supplier = await Supplier.create({
        company: companyId,
        owner: req.user._id,
        name: prepared.name,
        code: resolvedCode,
        contactPerson: prepared.contactPerson ?? '',
        email: prepared.email ?? '',
        phone: prepared.phone ?? '',
        gstin: prepared.gstin ?? '',
        address: prepared.address ?? '',
        addressDetails: prepared.addressDetails || { country: 'India' },
        leadTimeDays: prepared.leadTimeDays !== undefined ? prepared.leadTimeDays : null,
        paymentTermsType: prepared.paymentTermsType || 'NET',
        paymentTermsDays: prepared.paymentTermsDays ?? 30,
        preferredPaymentMethod: prepared.preferredPaymentMethod ?? '',
        notes: prepared.notes ?? '',
        status: prepared.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      });
      break;
    } catch (err) {
      if (err?.code === 11000 && !hasManualCode && attempt < 4) {
        continue;
      }
      if (err?.code === 11000) {
        throw new AppError('Supplier with this code already exists in your company.', {
          statusCode: 400,
          code: 'DUPLICATE_SUPPLIER_CODE',
          fieldErrors: { code: 'This supplier code is already used in your company.' },
        });
      }
      throw err;
    }
  }

  const populated = await populateSupplierQuery(Supplier.findById(supplier._id)).lean();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.status(201).json(populated);
});

// @desc    Get single supplier in active company
// @route   GET /api/v1/suppliers/:id
// @access  Private
const getSupplierById = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    module: 'suppliers',
    resource: `detail_${req.params.id}`,
    group: CACHE_GROUPS.SUPPLIERS,
    ttlSeconds: 300,
    query: {},
    loader: async () => {
      const supplier = await populateSupplierQuery(
        Supplier.findOne({ _id: req.params.id, company: req.company._id })
      ).lean();

      if (!supplier) {
        throw new AppError('Supplier not found', {
          statusCode: 404,
          code: 'SUPPLIER_NOT_FOUND',
        });
      }

      const dependencies = await checkSupplierDependencies(supplier._id, req.company._id);

      return {
        ...supplier,
        formattedAddress: formatSupplierLocation(supplier.addressDetails, supplier.address),
        dependencies,
      };
    },
  });
});

// @desc    Get supplier purchase statistics scoped to user's permitted warehouses
// @route   GET /api/v1/suppliers/:id/summary
// @access  Private
const getSupplierSummary = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    module: 'suppliers',
    resource: `summary_${req.params.id}`,
    group: CACHE_GROUPS.SUPPLIER_SUMMARIES,
    ttlSeconds: 60,
    query: {},
    loader: async () => {
      const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id })
        .select('_id name code status')
        .lean();

      if (!supplier) {
        throw new AppError('Supplier not found', {
          statusCode: 404,
          code: 'SUPPLIER_NOT_FOUND',
        });
      }

      const scope = getWarehouseScope(req);
      const allowedWarehouseIds = scope.isRestricted ? scope.allowedWarehouseIds : null;

      return getSupplierStatistics(
        supplier._id,
        req.company._id,
        allowedWarehouseIds
      );
    },
  });
});

// @desc    Get supplier-specific purchase orders scoped to permitted warehouses
// @route   GET /api/v1/suppliers/:id/purchase-orders
// @access  Private
const getSupplierPurchaseOrders = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    module: 'suppliers',
    resource: `pos_${req.params.id}`,
    group: CACHE_GROUPS.SUPPLIER_SUMMARIES,
    ttlSeconds: 60,
    query: {},
    loader: async () => {
      const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id })
        .select('_id')
        .lean();

      if (!supplier) {
        throw new AppError('Supplier not found', {
          statusCode: 404,
          code: 'SUPPLIER_NOT_FOUND',
        });
      }

      const filter = {
        company: req.company._id,
        supplier: supplier._id,
      };
      const warehouseFilter = applyWarehouseFilter(req, null, false);
      if (warehouseFilter !== undefined) {
        filter.destinationWarehouse = warehouseFilter;
      }

      const orders = await PurchaseOrder.find(filter)
        .populate('destinationWarehouse', 'name code location')
        .populate('items.product', 'name sku unitOfMeasure')
        .sort({ createdAt: -1 })
        .lean();

      return orders.map((po) => {
        let orderedValue = 0;
        let receivedValue = 0;
        let totalOrdered = 0;
        let totalReceived = 0;
        for (const line of po.items || []) {
          const ord = Number(line.orderedQuantity || 0);
          const rec = Number(line.receivedQuantity || 0);
          const cost = Number(line.unitCost || 0);
          totalOrdered += ord;
          totalReceived += rec;
          orderedValue += ord * cost;
          receivedValue += rec * cost;
        }
        return {
          ...po,
          orderedValue: Number(orderedValue.toFixed(2)),
          receivedValue: Number(receivedValue.toFixed(2)),
          totalOrdered,
          totalReceived,
        };
      });
    },
  });
});

// @desc    Update supplier details
// @route   PUT /api/v1/suppliers/:id
// @access  Private (COMPANY_ADMIN, MANAGER)
const updateSupplier = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const supplier = await Supplier.findOne({ _id: req.params.id, company: companyId });

  if (!supplier) {
    throw new AppError('Supplier not found', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
    });
  }

  if (supplier.status === 'ARCHIVED' && req.body.status !== 'ACTIVE' && req.body.status !== 'INACTIVE') {
    throw new AppError('Cannot edit an archived supplier. Restore it first before updating details.', {
      statusCode: 400,
      code: 'SUPPLIER_ARCHIVED',
    });
  }

  const prepared = prepareSupplierFields(req.body, { existing: supplier });

  if (prepared.code !== undefined && prepared.code !== supplier.code) {
    if (prepared.code) {
      const dup = await Supplier.findOne({
        company: companyId,
        code: prepared.code,
        _id: { $ne: supplier._id },
      })
        .select('_id')
        .lean();
      if (dup) {
        throw new AppError(`Supplier with code '${prepared.code}' already exists`, {
          statusCode: 400,
          code: 'DUPLICATE_SUPPLIER_CODE',
          fieldErrors: { code: `Supplier code '${prepared.code}' is already in use.` },
        });
      }
      supplier.code = prepared.code;
    }
  }

  if (prepared.gstin !== undefined && prepared.gstin && prepared.gstin !== supplier.gstin) {
    const dupGstin = await Supplier.findOne({
      company: companyId,
      gstin: prepared.gstin,
      _id: { $ne: supplier._id },
    })
      .select('_id name')
      .lean();
    if (dupGstin) {
      throw new AppError(
        `GSTIN ${prepared.gstin} is already registered for supplier "${dupGstin.name}".`,
        {
          statusCode: 400,
          code: 'DUPLICATE_SUPPLIER_GSTIN',
          fieldErrors: { gstin: 'This GSTIN is already used by another supplier in your company.' },
        }
      );
    }
  }

  if (prepared.status === 'ARCHIVED' && supplier.status !== 'ARCHIVED') {
    const depCheck = await checkSupplierDependencies(supplier._id, companyId);
    if (depCheck.blocked) {
      return res.status(409).json({
        success: false,
        code: 'SUPPLIER_HAS_DEPENDENCIES',
        message: depCheck.message,
        openCount: depCheck.openCount,
        resolutionLinks: depCheck.resolutionLinks,
      });
    }
    supplier.archivedAt = new Date();
    supplier.archivedBy = req.user._id;
  } else if (prepared.status && prepared.status !== 'ARCHIVED' && supplier.status === 'ARCHIVED') {
    supplier.archivedAt = null;
    supplier.archivedBy = null;
  }

  if (prepared.name !== undefined) supplier.name = prepared.name;
  if (prepared.contactPerson !== undefined) supplier.contactPerson = prepared.contactPerson;
  if (prepared.email !== undefined) supplier.email = prepared.email;
  if (prepared.phone !== undefined) supplier.phone = prepared.phone;
  if (prepared.gstin !== undefined) supplier.gstin = prepared.gstin;
  if (prepared.address !== undefined) supplier.address = prepared.address;
  if (prepared.addressDetails !== undefined) supplier.addressDetails = prepared.addressDetails;
  if (prepared.leadTimeDays !== undefined) supplier.leadTimeDays = prepared.leadTimeDays;
  if (prepared.paymentTermsType !== undefined) supplier.paymentTermsType = prepared.paymentTermsType;
  if (prepared.paymentTermsDays !== undefined) supplier.paymentTermsDays = prepared.paymentTermsDays;
  if (prepared.preferredPaymentMethod !== undefined) {
    supplier.preferredPaymentMethod = prepared.preferredPaymentMethod;
  }
  if (prepared.notes !== undefined) supplier.notes = prepared.notes;
  if (prepared.status !== undefined) supplier.status = prepared.status;
  supplier.updatedBy = req.user._id;

  await supplier.save();
  const populated = await populateSupplierQuery(Supplier.findById(supplier._id)).lean();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.json(populated);
});

// @desc    Activate or deactivate supplier
// @route   PATCH /api/v1/suppliers/:id/status
// @access  Private (COMPANY_ADMIN, MANAGER)
const updateSupplierStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });

  if (!supplier) {
    throw new AppError('Supplier not found', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
    });
  }

  if (supplier.status === 'ARCHIVED') {
    throw new AppError('Archived suppliers must be restored before changing active status.', {
      statusCode: 400,
      code: 'SUPPLIER_ARCHIVED',
    });
  }

  supplier.status = status;
  supplier.updatedBy = req.user._id;
  await supplier.save();

  const populated = await populateSupplierQuery(Supplier.findById(supplier._id)).lean();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.json(populated);
});

// @desc    Safely archive supplier after checking open PO dependencies
// @route   PATCH /api/v1/suppliers/:id/archive
// @access  Private (COMPANY_ADMIN, MANAGER)
const archiveSupplier = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const supplier = await Supplier.findOne({ _id: req.params.id, company: companyId });

  if (!supplier) {
    throw new AppError('Supplier not found', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
    });
  }

  if (supplier.status === 'ARCHIVED') {
    throw new AppError('Supplier is already archived.', {
      statusCode: 400,
      code: 'ALREADY_ARCHIVED',
    });
  }

  const depCheck = await checkSupplierDependencies(supplier._id, companyId);
  if (depCheck.blocked) {
    return res.status(409).json({
      success: false,
      code: 'SUPPLIER_HAS_DEPENDENCIES',
      message: depCheck.message,
      openCount: depCheck.openCount,
      resolutionLinks: depCheck.resolutionLinks,
    });
  }

  supplier.status = 'ARCHIVED';
  supplier.archivedAt = new Date();
  supplier.archivedBy = req.user._id;
  supplier.updatedBy = req.user._id;
  await supplier.save();

  const populated = await populateSupplierQuery(Supplier.findById(supplier._id)).lean();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.json({
    message: `Supplier "${supplier.name}" archived safely. Historical purchase orders remain intact.`,
    supplier: populated,
  });
});

// @desc    Restore archived supplier into INACTIVE state
// @route   PATCH /api/v1/suppliers/:id/restore
// @access  Private (COMPANY_ADMIN, MANAGER)
const restoreSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });

  if (!supplier) {
    throw new AppError('Supplier not found', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
    });
  }

  if (supplier.status !== 'ARCHIVED') {
    throw new AppError('Supplier is not archived.', {
      statusCode: 400,
      code: 'NOT_ARCHIVED',
    });
  }

  supplier.status = 'INACTIVE';
  supplier.archivedAt = null;
  supplier.archivedBy = null;
  supplier.updatedBy = req.user._id;
  await supplier.save();

  const populated = await populateSupplierQuery(Supplier.findById(supplier._id)).lean();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.json({
    message: `Supplier "${supplier.name}" restored as Inactive. Activate it when ready for new purchase orders.`,
    supplier: populated,
  });
});

// @desc    Delete supplier (only permitted when zero linked purchase orders exist)
// @route   DELETE /api/v1/suppliers/:id
// @access  Private (COMPANY_ADMIN)
const deleteSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });
  if (!supplier) {
    throw new AppError('Supplier not found', {
      statusCode: 404,
      code: 'SUPPLIER_NOT_FOUND',
    });
  }

  const linkedPo = await PurchaseOrder.findOne({ company: req.company._id, supplier: supplier._id }).select('_id poNumber');
  if (linkedPo) {
    res.status(400);
    throw new Error(`Cannot delete supplier linked to purchase order ${linkedPo.poNumber}. Archive it instead.`);
  }

  await supplier.deleteOne();
  await invalidateByMutation(req, 'SUPPLIER_CHANGED');
  res.json({ message: 'Supplier removed' });
});

module.exports = {
  getSuppliers,
  getNextSupplierCode,
  createSupplier,
  getSupplierById,
  getSupplierSummary,
  getSupplierPurchaseOrders,
  updateSupplier,
  updateSupplierStatus,
  archiveSupplier,
  restoreSupplier,
  deleteSupplier,
};
