const { operationChanged } = require('../sockets/events');
const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Audit = require('../models/Audit');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const Operation = require('../models/Operation');
const { validateOperation, runWithTransaction } = require('../services/inventory.service');
const { assertWarehouseOperational } = require('../services/warehouseLifecycle.service');
const { assertWarehouseAccess, applyWarehouseFilter } = require('../middleware/auth.middleware');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');

// @desc    Create a new audit session
// @route   POST /api/v1/audits
// @access  Private (Staff or Manager)
const createAudit = asyncHandler(async (req, res) => {
  const { warehouse, productIds } = req.body;
  if (!warehouse || !productIds || productIds.length === 0) {
    res.status(400);
    throw new Error('Warehouse and products are required');
  }

  assertWarehouseAccess(req, warehouse);

  await assertWarehouseOperational(warehouse, req.company._id, { label: 'Warehouse' });

  const uniqueProductIds = [...new Set(productIds.map(id => id.toString()))];
  const validProductsCount = await Product.countDocuments({
    _id: { $in: uniqueProductIds },
    company: req.company._id
  });
  if (validProductsCount !== uniqueProductIds.length) {
    res.status(404);
    throw new Error('One or more products were not found in active company');
  }

  const items = productIds.map(productId => ({
    product: productId,
    countedQuantity: null,
    owner: req.user ? req.user._id : null
  }));

  const audit = new Audit({
    warehouse,
    items,
    countedBy: req.user._id,
    company: req.company ? req.company._id : null,
    owner: req.user ? req.user._id : null,
    status: 'DRAFT'
  });

  const createdAudit = await audit.save();
  const populated = await Audit.findById(createdAudit._id)
    .populate('warehouse', 'name code location')
    .populate('countedBy', 'name email')
    .populate('items.product', 'name sku unitOfMeasure category');

  await invalidateByMutation(req, 'AUDIT_CHANGED');
  res.status(201).json(populated);
});

// @desc    Update counts for an audit
// @route   PUT /api/v1/audits/:id/count
// @access  Private
const updateAuditCounts = asyncHandler(async (req, res) => {
  const { items } = req.body;
  const audit = await Audit.findOne({ _id: req.params.id, company: req.company._id });

  if (!audit) {
    res.status(404);
    throw new Error('Audit not found');
  }
  assertWarehouseAccess(req, audit.warehouse);
  if (audit.status !== 'DRAFT' && audit.status !== 'RECOUNT_REQUIRED') {
    res.status(400);
    throw new Error('Can only update counts for DRAFT or RECOUNT_REQUIRED audits');
  }

  items.forEach(updateItem => {
    const item = audit.items.id(updateItem._id);
    if (item && updateItem.countedQuantity !== undefined) {
      item.countedQuantity = Number(updateItem.countedQuantity);
    }
  });

  await audit.save();
  await invalidateByMutation(req, 'AUDIT_CHANGED');
  res.json(audit);
});

// @desc    Submit an audit
// @route   POST /api/v1/audits/:id/submit
// @access  Private
const submitAudit = asyncHandler(async (req, res) => {
  const audit = await Audit.findOne({ _id: req.params.id, company: req.company._id });

  if (!audit) {
    res.status(404);
    throw new Error('Audit not found');
  }
  assertWarehouseAccess(req, audit.warehouse);
  if (audit.status !== 'DRAFT' && audit.status !== 'RECOUNT_REQUIRED') {
    res.status(400);
    throw new Error('Can only submit DRAFT or RECOUNT_REQUIRED audits');
  }

  const incomplete = audit.items.some(item => item.countedQuantity === null || item.countedQuantity === undefined);
  if (incomplete) {
    res.status(400);
    throw new Error('All items must have a counted quantity before submission');
  }

  for (const item of audit.items) {
    const stock = await Stock.findOne({ company: req.company._id, warehouse: audit.warehouse, product: item.product });
    const systemQty = stock ? stock.quantity : 0;
    item.systemQuantitySnapshot = systemQty;
    item.variance = item.countedQuantity - systemQty;
  }

  audit.status = 'PENDING_REVIEW';
  audit.submittedAt = new Date();
  await audit.save();
  await invalidateByMutation(req, 'AUDIT_CHANGED');

  const responseData = audit.toObject();
  const currentRole = req.membership ? req.membership.role : req.user.role;
  const isManagerOrAdmin = currentRole === 'COMPANY_ADMIN' || currentRole === 'ADMIN' || currentRole === 'MANAGER';
  if (!isManagerOrAdmin) {
    responseData.items.forEach(item => {
      delete item.systemQuantitySnapshot;
      delete item.variance;
    });
  }

  res.json(responseData);
});

// @desc    Get all audits
// @route   GET /api/v1/audits
// @access  Private
const getAudits = asyncHandler(async (req, res) => {
  const query = {};
  if (req.company) query.company = req.company._id;

  const warehouseFilter = applyWarehouseFilter(req, req.query.warehouse || null, false);
  if (warehouseFilter !== undefined) {
    query.warehouse = warehouseFilter;
  }

  const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;
  if (statusFilter && statusFilter !== 'ALL') {
    query.status = statusFilter;
  }

  // Only allow caching for completed historical audit reports (never active counts or recounts)
  const isCompletedHistoricalList = Boolean(
    statusFilter && ['APPROVED', 'REJECTED'].includes(statusFilter)
  );

  return respondWithCache({
    req,
    res,
    module: 'audits',
    resource: 'list',
    group: CACHE_GROUPS.AUDITS,
    ttlSeconds: 60,
    isCacheable: isCompletedHistoricalList,
    query: { warehouse: req.query.warehouse, status: statusFilter },
    loader: async () => {
      const audits = await Audit.find(query)
        .populate('warehouse', 'name code location')
        .populate('countedBy', 'name email')
        .populate('reviewedBy', 'name email')
        .populate('items.product', 'name sku unitOfMeasure category')
        .sort({ createdAt: -1 });

      const currentRole = req.membership ? req.membership.role : req.user.role;
      const isManagerOrAdmin = currentRole === 'COMPANY_ADMIN' || currentRole === 'ADMIN' || currentRole === 'MANAGER';

      if (!isManagerOrAdmin) {
        return audits.map((audit) => {
          const a = audit.toObject();
          if (a.status !== 'APPROVED' && a.status !== 'REJECTED') {
            a.items.forEach((item) => {
              delete item.systemQuantitySnapshot;
              delete item.variance;
            });
          }
          return a;
        });
      }

      return audits;
    },
  });
});

// @desc    Get single audit
// @route   GET /api/v1/audits/:id
// @access  Private
const getAuditById = asyncHandler(async (req, res) => {
  const query = { _id: req.params.id };
  if (req.company) query.company = req.company._id;

  const audit = await Audit.findOne(query)
    .populate('warehouse', 'name code location')
    .populate('countedBy', 'name email')
    .populate('reviewedBy', 'name email')
    .populate('items.product', 'name sku unitOfMeasure category');

  if (!audit) {
    res.status(404);
    throw new Error('Audit not found');
  }
  assertWarehouseAccess(req, audit.warehouse?._id || audit.warehouse);

  const currentRole = req.membership ? req.membership.role : req.user.role;
  const isManagerOrAdmin = currentRole === 'COMPANY_ADMIN' || currentRole === 'ADMIN' || currentRole === 'MANAGER';

  const a = audit.toObject();
  if (!isManagerOrAdmin && a.status !== 'APPROVED' && a.status !== 'REJECTED') {
    a.items.forEach(item => {
      delete item.systemQuantitySnapshot;
      delete item.variance;
    });
  }

  res.json(a);
});

// @desc    Approve audit & apply adjustments atomically in a single transaction
// @route   POST /api/v1/audits/:id/approve
// @access  Private (Manager only)
const approveAudit = asyncHandler(async (req, res) => {
  const { reasons } = req.body;
  const currentRole = req.membership ? req.membership.role : req.user.role;
  const isSuperAdmin = currentRole === 'COMPANY_ADMIN' || currentRole === 'ADMIN';

  let txResult;
  try {
    txResult = await runWithTransaction(async (session) => {
      const audit = await Audit.findOne({ _id: req.params.id, company: req.company._id }).session(session);

      if (!audit) {
        const err = new Error('Audit not found');
        err.statusCode = 404;
        throw err;
      }
      assertWarehouseAccess(req, audit.warehouse);
      if (audit.status !== 'PENDING_REVIEW') {
        throw new Error('Audit is not pending review');
      }

      const isSelfCounted = audit.countedBy && audit.countedBy.toString() === req.user._id.toString();
      const allowOverride = req.body.overrideSeparationOfDuties === true || isSuperAdmin;

      if (isSelfCounted && !allowOverride) {
        throw new Error('Separation of duties: You cannot approve an audit you counted yourself without Company Admin authorization.');
      }

      if (reasons) {
        for (const [itemId, data] of Object.entries(reasons)) {
          const item = audit.items.id(itemId);
          if (item) {
            if (data.reason) item.reason = data.reason;
            if (data.explanation) item.explanation = data.explanation;
          }
        }
      }

      for (const item of audit.items) {
        if (item.variance !== 0 && !item.reason) {
          throw new Error(`Reason is required for product ${item.product} with variance`);
        }
        if (item.reason === 'Other' && !item.explanation) {
          throw new Error(`Explanation is required when reason is "Other" for product ${item.product}`);
        }
      }

      const adjustmentItems = [];
      for (const item of audit.items) {
        const stock = await Stock.findOne({
          company: req.company._id,
          warehouse: audit.warehouse,
          product: item.product
        }).session(session);
        const currentSystemQty = stock ? stock.quantity : 0;

        if (currentSystemQty !== item.systemQuantitySnapshot) {
          audit.status = 'RECOUNT_REQUIRED';
          await audit.save({ session });
          return { recountRequired: true, audit };
        }

        if (item.variance !== 0) {
          adjustmentItems.push({
            product: item.product,
            quantity: item.countedQuantity,
          });
        }
      }

      // Atomically claim PENDING_REVIEW -> APPROVED so concurrent approvals cannot double-adjust
      const approvedAudit = await Audit.findOneAndUpdate(
        { _id: audit._id, company: req.company._id, status: 'PENDING_REVIEW' },
        {
          $set: {
            status: 'APPROVED',
            reviewedBy: req.user._id,
            approvedAt: new Date(),
            items: audit.items
          }
        },
        { new: true, session }
      );
      if (!approvedAudit) {
        throw new Error('Audit is not pending review');
      }

      if (adjustmentItems.length > 0) {
        const operation = new Operation({
          type: 'ADJUSTMENT',
          destinationWarehouse: approvedAudit.warehouse,
          items: adjustmentItems,
          createdBy: req.user._id,
          company: req.company ? req.company._id : approvedAudit.company,
          owner: req.user ? req.user._id : approvedAudit.owner,
          status: 'DRAFT',
          approvalStatus: 'NOT_REQUIRED'
        });
        await operation.save({ session });

        approvedAudit.operationRef = operation._id;
        await approvedAudit.save({ session });

        // Validate adjustment inside the exact same transaction session
        await validateOperation(operation._id, req.user._id, currentRole, { session });
      }

      return { recountRequired: false, audit: approvedAudit };
    });
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }

  await invalidateByMutation(req, 'AUDIT_CHANGED');

  if (txResult.recountRequired) {
    return res.status(409).json({
      message: 'Stock changed — recount required.',
      audit: txResult.audit
    });
  }

  if (txResult.audit.operationRef) {
    await operationChanged(req, { type: 'ADJUSTMENT', destinationWarehouse: txResult.audit.warehouse }, true);
  }
  res.json(txResult.audit);
});

// @desc    Reject audit
// @route   POST /api/v1/audits/:id/reject
// @access  Private (Manager only)
const rejectAudit = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  if (!reason) {
    res.status(400);
    throw new Error('Rejection reason is required');
  }

  const audit = await Audit.findOne({ _id: req.params.id, company: req.company._id });
  if (!audit) {
    res.status(404);
    throw new Error('Audit not found');
  }
  assertWarehouseAccess(req, audit.warehouse);
  if (audit.status !== 'PENDING_REVIEW') {
    res.status(400);
    throw new Error('Audit is not pending review');
  }

  audit.status = 'REJECTED';
  audit.rejectionReason = reason;
  audit.reviewedBy = req.user._id;
  audit.approvedAt = new Date(); 

  await audit.save();
  await invalidateByMutation(req, 'AUDIT_CHANGED');
  res.json(audit);
});

// @desc    Clone a stale audit for recount
// @route   POST /api/v1/audits/:id/recount
// @access  Private
const recountAudit = asyncHandler(async (req, res) => {
  const oldAudit = await Audit.findOne({ _id: req.params.id, company: req.company._id });
  if (!oldAudit) {
    res.status(404);
    throw new Error('Audit not found');
  }
  assertWarehouseAccess(req, oldAudit.warehouse);
  if (oldAudit.status !== 'RECOUNT_REQUIRED') {
    res.status(400);
    throw new Error('Can only recount if status is RECOUNT_REQUIRED');
  }

  const items = oldAudit.items.map(item => ({
    product: item.product,
    countedQuantity: null,
    owner: req.user ? req.user._id : null
  }));

  const newAudit = new Audit({
    warehouse: oldAudit.warehouse,
    items,
    countedBy: req.user._id,
    company: oldAudit.company || (req.company ? req.company._id : null),
    owner: req.user ? req.user._id : oldAudit.owner,
    status: 'DRAFT'
  });

  const createdAudit = await newAudit.save();
  const populated = await Audit.findById(createdAudit._id)
    .populate('warehouse', 'name code location')
    .populate('countedBy', 'name email')
    .populate('items.product', 'name sku unitOfMeasure category');

  await invalidateByMutation(req, 'AUDIT_CHANGED');
  res.status(201).json(populated);
});

module.exports = {
  createAudit,
  updateAuditCounts,
  submitAudit,
  getAudits,
  getAuditById,
  approveAudit,
  rejectAudit,
  recountAudit
};
