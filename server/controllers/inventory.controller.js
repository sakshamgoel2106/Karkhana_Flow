const { operationChanged } = require('../sockets/events');
const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Operation = require('../models/Operation');
const Stock = require('../models/Stock');
const StockLedger = require('../models/StockLedger');
const StockLayer = require('../models/StockLayer');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const SerialUnit = require('../models/SerialUnit');
const StockLot = require('../models/StockLot');
require('../models/ProductionRun');
require('../models/ServiceJob');
const { validateOperation, validateOperationDraftInput, suggestFefoLots, runWithTransaction } = require('../services/inventory.service');
const { assertWarehouseOperational } = require('../services/warehouseLifecycle.service');
const { generateNextDocumentNumber } = require('../services/documentNumber.service');
const { normalizeCustomerPayload } = require('../utils/indianTaxAndValidation');
const { AppError } = require('../utils/appError');
const { buildValuationPdfBuffer } = require('../utils/pdfDocumentGenerator');
const { respondWithCache } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');

const generateReceiptNumber = async (companyId) => {
  const year = new Date().getFullYear();
  const prefix = `GRN-${year}-`;
  const lastOp = await Operation.findOne({
    company: companyId,
    type: 'RECEIPT',
    receiptNumber: { $regex: `^${prefix}` },
  })
    .sort({ createdAt: -1 })
    .select('receiptNumber')
    .lean();

  let seq = 1;
  if (lastOp?.receiptNumber) {
    const parts = lastOp.receiptNumber.split('-');
    const lastNum = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(lastNum)) seq = lastNum + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
};
const {
  getWarehouseScope,
  assertWarehouseAccess,
  applyWarehouseFilter
} = require('../middleware/auth.middleware');
const { hasPermission } = require('../utils/permissionService');
const { recordCompanyActivity } = require('../utils/activityLogger');

const assertOperationReadAccess = (req, operation) => {
  const scope = getWarehouseScope(req);
  if (!scope.isRestricted) return;

  if (operation.type === 'TRANSFER') {
    const srcId = (operation.sourceWarehouse?._id || operation.sourceWarehouse)?.toString();
    const destId = (operation.destinationWarehouse?._id || operation.destinationWarehouse)?.toString();
    if ((!srcId || !scope.allowedSet.has(srcId)) && (!destId || !scope.allowedSet.has(destId))) {
      const err = new Error('Access denied: You do not have permission for this transfer operation');
      err.statusCode = 403;
      throw err;
    }
    return;
  }

  if (operation.type === 'DELIVERY') {
    assertWarehouseAccess(scope, operation.sourceWarehouse?._id || operation.sourceWarehouse, 'source warehouse');
  } else {
    assertWarehouseAccess(scope, operation.destinationWarehouse?._id || operation.destinationWarehouse, 'destination warehouse');
  }
};

const assertOperationWriteAccess = (req, operation) => {
  const scope = getWarehouseScope(req);
  if (!scope.isRestricted) return;
  if (operation.sourceWarehouse) {
    assertWarehouseAccess(scope, operation.sourceWarehouse?._id || operation.sourceWarehouse, 'source warehouse');
  }
  if (operation.destinationWarehouse) {
    assertWarehouseAccess(scope, operation.destinationWarehouse?._id || operation.destinationWarehouse, 'destination warehouse');
  }
};

// @desc    Create new inventory operation
// @route   POST /api/v1/inventory/operations
// @access  Private
const createOperation = asyncHandler(async (req, res) => {
  const {
    type,
    sourceWarehouse,
    destinationWarehouse,
    items,
    customer,
    originalOperation,
    returnDisposition,
    purchaseOrder,
    supplier,
    supplierReference,
    receiptDate,
    deliveryDate,
    expectedDeliveryDate,
    deliveryType,
    deliveryMode,
    customerReference,
    isInterState,
    shippingCharge,
    otherCharges,
    discountTotal,
    dispatchDetails,
    notes,
    idempotencyKey,
    validateDeliveryCustomer,
  } = req.body;

  const cleanIdemKey = idempotencyKey ? String(idempotencyKey).trim() : null;
  if (cleanIdemKey) {
    const existingOp = await Operation.findOne({ company: req.company._id, idempotencyKey: cleanIdemKey });
    if (existingOp) {
      return res.status(200).json(existingOp);
    }
  }

  if (!items || items.length === 0) {
    res.status(400);
    throw new Error('Please provide items for the operation');
  }

  const scope = getWarehouseScope(req);
  if (sourceWarehouse) {
    assertWarehouseAccess(scope, sourceWarehouse, 'source warehouse');
    await assertWarehouseOperational(sourceWarehouse, req.company._id, { label: 'Source warehouse' });
  }
  if (destinationWarehouse) {
    assertWarehouseAccess(scope, destinationWarehouse, 'destination warehouse');
    await assertWarehouseOperational(destinationWarehouse, req.company._id, { label: 'Destination warehouse' });
  }

  let resolvedSupplierId = null;
  if (type === 'RECEIPT') {
    if (purchaseOrder) {
      const linkedPo = await PurchaseOrder.findOne({ _id: purchaseOrder, company: req.company._id })
        .select('supplier destinationWarehouse')
        .lean();
      if (!linkedPo) {
        res.status(404);
        throw new Error('Linked purchase order not found in active company');
      }
      resolvedSupplierId = linkedPo.supplier;
    } else if (supplier) {
      const supDoc = await Supplier.findOne({ _id: supplier, company: req.company._id })
        .select('_id status')
        .lean();
      if (!supDoc) {
        res.status(404);
        throw new Error('Supplier not found in active company');
      }
      resolvedSupplierId = supDoc._id;
    }
  }

  const productIds = [...new Set(items.map(i => i.product?.toString()).filter(Boolean))];
  const validProductsCount = await Product.countDocuments({
    _id: { $in: productIds },
    company: req.company._id
  });
  if (validProductsCount !== productIds.length) {
    res.status(404);
    throw new Error('One or more products were not found in active company');
  }

  await validateOperationDraftInput({
    type,
    items,
    companyId: req.company._id,
    sourceWarehouse,
    destinationWarehouse,
    originalOperation,
    purchaseOrder: type === 'RECEIPT' ? purchaseOrder : null,
  });

  const isTransferApprovalRequired =
    type === 'TRANSFER' && (req.company?.settings?.requireTransferApproval !== false);
  const isAdjustmentApprovalRequired =
    type === 'ADJUSTMENT' &&
    (!hasPermission(req, 'adjustments.approve') || req.company?.settings?.requireAdjustmentApproval === true);
  const requiresApproval = isTransferApprovalRequired || isAdjustmentApprovalRequired;
  const normalizedItems = items.map((item) => ({
    ...item,
    serialNumbers: Array.isArray(item.serialNumbers)
      ? item.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
      : [],
  }));

  let normalizedCustomer = customer || {};
  const effectiveMode = deliveryMode || 'SHIPPING';
  if (type === 'DELIVERY' && (customer || validateDeliveryCustomer)) {
    const hasAnyCustomerData = Boolean(
      validateDeliveryCustomer ||
      customer?.name ||
      customer?.companyName ||
      customer?.phone ||
      customer?.email ||
      customer?.gstin ||
      customer?.address?.street ||
      customer?.address?.pincode ||
      customer?.address?.city ||
      customer?.address?.state
    );
    if (hasAnyCustomerData) {
      const check = normalizeCustomerPayload(customer || {}, {
        requireShipping: Boolean(validateDeliveryCustomer && effectiveMode !== 'PICKUP'),
        requireCustomerName: Boolean(validateDeliveryCustomer),
      });
      if (!check.valid) {
        const firstMsg = Object.values(check.errors)[0] || 'Please fix customer details.';
        throw new AppError(firstMsg, {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          fieldErrors: check.errors,
        });
      }
      normalizedCustomer = check.normalized;
    }
  }

  const resolvedReceiptNumber = type === 'RECEIPT' ? await generateReceiptNumber(req.company._id) : '';
  const resolvedDeliveryNumber =
    type === 'DELIVERY'
      ? (req.body.deliveryNumber
          ? String(req.body.deliveryNumber).trim().toUpperCase()
          : await generateNextDocumentNumber({ companyId: req.company._id, companyDoc: req.company, docType: 'DELIVERY' }))
      : '';

  const operation = new Operation({
    type,
    sourceWarehouse,
    destinationWarehouse,
    originalOperation: type === 'RETURN' ? originalOperation : null,
    returnDisposition: type === 'RETURN' ? (returnDisposition || 'SELLABLE') : null,
    purchaseOrder: type === 'RECEIPT' && purchaseOrder ? purchaseOrder : null,
    receiptNumber: resolvedReceiptNumber,
    deliveryNumber: resolvedDeliveryNumber,
    deliveryDate: type === 'DELIVERY' ? (deliveryDate ? new Date(deliveryDate) : new Date()) : null,
    expectedDeliveryDate: type === 'DELIVERY' && expectedDeliveryDate ? new Date(expectedDeliveryDate) : null,
    deliveryType: type === 'DELIVERY' ? (deliveryType || 'SALES') : 'SALES',
    deliveryMode: type === 'DELIVERY' ? effectiveMode : 'SHIPPING',
    customerReference: customerReference ? String(customerReference).trim() : '',
    isInterState: typeof isInterState === 'boolean' ? isInterState : null,
    shippingCharge: Math.max(0, Number(shippingCharge) || 0),
    otherCharges: Math.max(0, Number(otherCharges) || 0),
    discountTotal: Math.max(0, Number(discountTotal) || 0),
    dispatchDetails: dispatchDetails || {},
    supplier: type === 'RECEIPT' ? resolvedSupplierId : null,
    supplierReference: type === 'RECEIPT' && supplierReference ? String(supplierReference).trim() : '',
    receiptDate: type === 'RECEIPT' ? (receiptDate ? new Date(receiptDate) : new Date()) : null,
    notes: notes ? String(notes).trim() : '',
    idempotencyKey: cleanIdemKey,
    items: normalizedItems,
    customer: normalizedCustomer,
    createdBy: req.user ? req.user._id : null,
    approvalStatus: requiresApproval ? 'PENDING' : 'NOT_REQUIRED',
    company: req.company ? req.company._id : null,
    owner: req.user ? req.user._id : null
  });

  const createdOperation = await operation.save();
  await invalidateByMutation(req, 'OPERATION_CREATED_OR_EDITED');
  await operationChanged(req, createdOperation);
  res.status(201).json(createdOperation);
});

// @desc    Get all operations
// @route   GET /api/v1/inventory/operations
// @access  Private
const getOperations = asyncHandler(async (req, res) => {
  const { type, status, receiptType, supplier, warehouse, startDate, endDate, search } = req.query;
  const query = {};
  if (req.company) {
    query.company = req.company._id;
  }
  if (type) query.type = String(type).toUpperCase();
  if (status && status !== 'ALL') query.status = String(status).toUpperCase();
  if (supplier) query.supplier = supplier;

  if (receiptType === 'PO') {
    query.purchaseOrder = { $ne: null };
  } else if (receiptType === 'DIRECT') {
    query.purchaseOrder = null;
  }

  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt.$lte = end;
    }
  }

  const andClauses = [];
  const scope = getWarehouseScope(req);
  if (scope.isRestricted) {
    andClauses.push({
      $or: [
        { sourceWarehouse: { $in: scope.allowedWarehouseIds } },
        { destinationWarehouse: { $in: scope.allowedWarehouseIds } }
      ]
    });
  }
  if (warehouse) {
    assertWarehouseAccess(scope, warehouse);
    andClauses.push({
      $or: [{ sourceWarehouse: warehouse }, { destinationWarehouse: warehouse }]
    });
  }
  if (search && String(search).trim()) {
    const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { receiptNumber: { $regex: escaped, $options: 'i' } },
        { supplierReference: { $regex: escaped, $options: 'i' } },
        { notes: { $regex: escaped, $options: 'i' } },
      ]
    });
  }
  if (andClauses.length > 0) {
    query.$and = andClauses;
  }

  const hasHighCardinalitySearch = Boolean(search && String(search).trim());
  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'operations',
    group: CACHE_GROUPS.STOCK_OPERATIONS,
    ttlSeconds: 30,
    isCacheable: !hasHighCardinalitySearch,
    relevantPermissions: ['receipts.view', 'deliveries.view', 'transfers.view', 'adjustments.view', 'returns.view'],
    query: { type, status, receiptType, supplier, warehouse, startDate, endDate },
    loader: async () =>
      Operation.find(query)
        .populate('sourceWarehouse', 'name code')
        .populate('destinationWarehouse', 'name code')
        .populate('items.product', 'name sku barcode hsnCode unitOfMeasure prices trackingMode variantAttributes')
        .populate('originalOperation', 'type deliveryNumber sourceWarehouse createdAt')
        .populate({
          path: 'purchaseOrder',
          select: 'poNumber status supplier destinationWarehouse',
          populate: { path: 'supplier', select: 'name code status' },
        })
        .populate('supplier', 'name code status')
        .populate('createdBy', 'name email')
        .populate('validatedBy', 'name email')
        .populate('invoice', 'invoiceNumber status totalAmount')
        .sort({ createdAt: -1 }),
  });
});

// @desc    Get operation by ID
// @route   GET /api/v1/inventory/operations/:id
// @access  Private
const getOperationById = asyncHandler(async (req, res) => {
  const operation = await Operation.findOne({ _id: req.params.id, company: req.company._id })
    .populate('sourceWarehouse', 'name code')
    .populate('destinationWarehouse', 'name code')
    .populate('items.product', 'name sku barcode unitOfMeasure trackingMode variantAttributes costPrice')
    .populate('supplier', 'name code status phone email contactPerson')
    .populate('purchaseOrder', 'poNumber status destinationWarehouse supplier')
    .populate('createdBy', 'name email')
    .populate('validatedBy', 'name email');

  if (!operation) {
    res.status(404);
    throw new Error('Operation not found');
  }

  assertOperationReadAccess(req, operation);
  res.json(operation);
});

// @desc    Update an eligible DRAFT operation (validated/cancelled operations cannot be edited)
// @route   PUT /api/v1/inventory/operations/:id
// @access  Private
const updateOperation = asyncHandler(async (req, res) => {
  const operation = await Operation.findOne({ _id: req.params.id, company: req.company._id });
  if (!operation) {
    res.status(404);
    throw new Error('Operation not found');
  }
  assertOperationWriteAccess(req, operation);

  if (operation.status !== 'DRAFT') {
    res.status(409);
    throw new Error(`Operation in '${operation.status}' status cannot be edited.`);
  }

  const previousWarehouses = [operation.sourceWarehouse, operation.destinationWarehouse];
  const nextDest = req.body.destinationWarehouse || operation.destinationWarehouse;
  const nextSrc = req.body.sourceWarehouse || operation.sourceWarehouse;
  const nextItems = req.body.items || operation.items;

  if (nextSrc) {
    assertWarehouseAccess(getWarehouseScope(req), nextSrc, 'source warehouse');
    await assertWarehouseOperational(nextSrc, req.company._id, { label: 'Source warehouse' });
  }
  if (nextDest) {
    assertWarehouseAccess(getWarehouseScope(req), nextDest, 'destination warehouse');
    await assertWarehouseOperational(nextDest, req.company._id, { label: 'Destination warehouse' });
  }

  await validateOperationDraftInput({
    type: operation.type,
    items: nextItems,
    companyId: req.company._id,
    sourceWarehouse: nextSrc,
    destinationWarehouse: nextDest,
    originalOperation: operation.originalOperation,
    purchaseOrder: operation.purchaseOrder,
  });

  if (req.body.destinationWarehouse && !operation.purchaseOrder) {
    operation.destinationWarehouse = nextDest;
  }
  if (req.body.sourceWarehouse) {
    operation.sourceWarehouse = nextSrc;
  }
  if (req.body.supplier !== undefined && !operation.purchaseOrder && operation.type === 'RECEIPT') {
    if (!req.body.supplier) {
      operation.supplier = null;
    } else {
      const sup = await Supplier.findOne({ _id: req.body.supplier, company: req.company._id }).select('_id').lean();
      if (!sup) {
        res.status(404);
        throw new Error('Supplier not found in active company');
      }
      operation.supplier = sup._id;
    }
  }
  if (req.body.supplierReference !== undefined) {
    operation.supplierReference = String(req.body.supplierReference || '').trim();
  }
  if (req.body.receiptDate !== undefined) {
    operation.receiptDate = req.body.receiptDate ? new Date(req.body.receiptDate) : operation.receiptDate;
  }
  if (req.body.notes !== undefined) {
    operation.notes = String(req.body.notes || '').trim();
  }
  if (req.body.items) {
    operation.items = req.body.items.map((item) => ({
      ...item,
      serialNumbers: Array.isArray(item.serialNumbers)
        ? item.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
        : [],
    }));
  }

  await operation.save();
  await invalidateByMutation(req, 'OPERATION_CREATED_OR_EDITED');
  await operationChanged(req, operation, false, previousWarehouses);
  res.json(operation);
});

// @desc    Validate an operation (process stock movement)
// @route   POST /api/v1/inventory/operations/:id/validate
// @access  Private
const validateOperationController = asyncHandler(async (req, res) => {
  const userId = req.user ? req.user._id : null;
  const userRole = req.membership ? req.membership.role : (req.user ? req.user.role : null);

  const existingOp = await Operation.findOne({ _id: req.params.id, company: req.company._id });
  if (!existingOp) {
    res.status(404);
    throw new Error('Operation not found');
  }
  assertOperationWriteAccess(req, existingOp);

  await Promise.all([
    Stock.createCollection().catch(() => {}),
    StockLayer.createCollection().catch(() => {}),
    StockLedger.createCollection().catch(() => {}),
    SerialUnit.createCollection().catch(() => {}),
    StockLot.createCollection().catch(() => {}),
  ]);

  try {
    const operation = await validateOperation(req.params.id, userId, req.membership || userRole);
    if (operation?.type === 'ADJUSTMENT') {
      await recordCompanyActivity({
        companyId: req.company._id,
        actorUser: req.user,
        actorMembership: req.membership,
        action: 'STOCK_ADJUSTED',
        resourceType: 'Operation',
        resourceId: operation._id,
        requestId: req.requestId || '',
        details: { itemCount: operation.items?.length || 0 },
      });
    }
    await invalidateByMutation(req, 'STOCK_CHANGED');
    if (operation?.purchaseOrder) {
      await invalidateByMutation(req, 'PO_CHANGED');
    }
    await operationChanged(req, operation, true);
    res.json({ message: 'Operation validated successfully', operation });
  } catch (error) {
    if (!error.statusCode && error.name !== 'AppError') {
      error.statusCode = 400;
    }
    throw error;
  }
});

// @desc    Get stock levels
// @route   GET /api/v1/inventory/stock
// @access  Private
const getStock = asyncHandler(async (req, res) => {
  const { warehouse, product, search } = req.query;
  const filter = {};
  if (req.company) filter.company = req.company._id;
  if (product) filter.product = product;

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    filter.warehouse = warehouseFilter;
  }

  if (search) {
    const products = await Product.find({
      company: req.company._id,
      $or: [
        { name: { $regex: search, $options: 'i' } },
        { sku: { $regex: search, $options: 'i' } },
        { barcode: { $regex: search, $options: 'i' } }
      ]
    }).select('_id');
    const productIds = products.map(p => p._id);
    filter.product = { $in: productIds };
  }

  const hasHighCardinalitySearch = Boolean(search && String(search).trim());
  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'stock',
    group: CACHE_GROUPS.INVENTORY,
    ttlSeconds: 15,
    isCacheable: !hasHighCardinalitySearch,
    query: { warehouse, product },
    loader: async () =>
      Stock.find(filter)
        .populate('product', 'name sku barcode prices unitOfMeasure reorderLevel status trackingMode variantAttributes parentProduct')
        .populate('warehouse', 'name location code'),
  });
});

// @desc    Get stock ledger
// @route   GET /api/v1/inventory/ledger
// @access  Private
const getLedger = asyncHandler(async (req, res) => {
  const { warehouse, product, operation } = req.query;
  const filter = {};
  if (req.company) filter.company = req.company._id;
  if (product) filter.product = product;
  if (operation) filter.operation = operation;

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    filter.warehouse = warehouseFilter;
  }

  const ledger = await StockLedger.find(filter)
    .populate('product', 'name sku barcode unitOfMeasure category trackingMode variantAttributes')
    .populate('warehouse', 'name code location')
    .populate('operation', 'type originalOperation returnDisposition purchaseOrder createdAt')
    .populate('purchaseOrder', 'poNumber status supplier')
    .populate('productionRun', 'runNumber status finishedProduct')
    .populate('serviceJob', 'jobNumber status title')
    .populate('user', 'name email role')
    .sort({ createdAt: -1 });
  res.json(ledger);
});

// @desc    Get stock aging
// @route   GET /api/v1/inventory/aging
// @access  Private
const getStockAging = asyncHandler(async (req, res) => {
  const { warehouse, product } = req.query;
  const match = { remainingQuantity: { $gt: 0 } };

  if (req.company) match.company = new mongoose.Types.ObjectId(req.company._id);
  if (product) match.product = new mongoose.Types.ObjectId(product);

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, true);
  if (warehouseFilter !== undefined) {
    match.warehouse = warehouseFilter;
  }

  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'aging',
    group: CACHE_GROUPS.STOCK_AGING,
    ttlSeconds: 120,
    query: { warehouse, product },
    loader: async () => {
      const now = new Date();

      const agingReport = await StockLayer.aggregate([
        { $match: match },
        {
          $project: {
            product: 1,
            warehouse: 1,
            remainingQuantity: 1,
            ageInDays: {
              $divide: [
                { $subtract: [now, '$receivedAt'] },
                1000 * 60 * 60 * 24,
              ],
            },
          },
        },
        {
          $project: {
            product: 1,
            warehouse: 1,
            remainingQuantity: 1,
            ageInDays: 1,
            category: {
              $switch: {
                branches: [
                  { case: { $lte: ['$ageInDays', 30] }, then: '0-30 days' },
                  { case: { $lte: ['$ageInDays', 60] }, then: '31-60 days' },
                  { case: { $lte: ['$ageInDays', 90] }, then: '61-90 days' },
                ],
                default: '90+ days',
              },
            },
          },
        },
        {
          $group: {
            _id: {
              product: '$product',
              warehouse: '$warehouse',
              category: '$category',
            },
            totalQuantity: { $sum: '$remainingQuantity' },
          },
        },
        {
          $sort: {
            '_id.product': 1,
            '_id.warehouse': 1,
            '_id.category': 1,
          },
        },
      ]);

      const populated = await StockLayer.populate(agingReport, [
        { path: '_id.product', select: 'name sku', model: 'Product' },
        { path: '_id.warehouse', select: 'name', model: 'Warehouse' },
      ]);

      return populated.map((item) => ({
        product: item._id.product,
        warehouse: item._id.warehouse,
        category: item._id.category,
        quantity: item.totalQuantity,
      }));
    },
  });
});

const normalizeUnitLabel = (rawUnit) => {
  const clean = String(rawUnit || 'Units').trim();
  if (!clean) return 'Units';
  const low = clean.toLowerCase();
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(low)) return 'kg';
  if (['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'].includes(low)) return 'L';
  if (['pcs', 'pc', 'piece', 'pieces'].includes(low)) return 'pcs';
  if (['carton', 'cartons', 'ctn', 'ctns'].includes(low)) return 'cartons';
  if (['unit', 'units'].includes(low)) return 'Units';
  if (['box', 'boxes'].includes(low)) return 'boxes';
  if (['m', 'meter', 'meters', 'metre', 'metres'].includes(low)) return 'm';
  return clean;
};

const groupQuantitiesByUnit = (rows = []) => {
  const map = new Map();
  for (const r of rows) {
    const unit = normalizeUnitLabel(r.unitOfMeasure || r.product?.unitOfMeasure);
    const qty = Number(r.totalQuantity || 0);
    if (qty === 0) continue;
    if (!map.has(unit)) {
      map.set(unit, { unitOfMeasure: unit, totalQuantity: 0, lineCount: 0 });
    }
    const bucket = map.get(unit);
    bucket.totalQuantity = Number((bucket.totalQuantity + qty).toFixed(4));
    bucket.lineCount += 1;
  }
  return Array.from(map.values()).sort((a, b) => b.totalQuantity - a.totalQuantity);
};

async function computeValuationReport(req) {
  const { warehouse, product, search, category } = req.query;
  const scope = getWarehouseScope(req);
  const companyId = req.company?._id ? new mongoose.Types.ObjectId(req.company._id) : null;

  if (warehouse && !mongoose.Types.ObjectId.isValid(warehouse)) {
    throw new AppError('Invalid warehouse identifier selected.', {
      statusCode: 400,
      code: 'INVALID_WAREHOUSE_ID',
    });
  }
  if (product && !mongoose.Types.ObjectId.isValid(product)) {
    throw new AppError('Invalid product identifier selected.', {
      statusCode: 400,
      code: 'INVALID_PRODUCT_ID',
    });
  }

  let selectedWarehouseDoc = null;
  if (warehouse) {
    assertWarehouseAccess(scope, warehouse);
    selectedWarehouseDoc = await Warehouse.findOne({
      _id: warehouse,
      ...(companyId ? { company: companyId } : {}),
    })
      .select('name code location address isActive isArchived')
      .lean();
    if (!selectedWarehouseDoc) {
      throw new AppError('Selected warehouse was not found in your company.', {
        statusCode: 404,
        code: 'WAREHOUSE_NOT_FOUND',
      });
    }
  }

  const whQuery = {
    ...(companyId ? { company: companyId } : {}),
    isArchived: { $ne: true },
  };
  if (scope.isRestricted) {
    whQuery._id = { $in: scope.allowedWarehouseIds };
  }

  const authorizedWarehouses = await Warehouse.find(whQuery)
    .select('name code location address isActive warehouseType')
    .sort({ name: 1 })
    .lean();

  // Single MongoDB aggregation across authorized warehouses (no N+1)
  const baseMatch = { remainingQuantity: { $gt: 0 } };
  if (companyId) baseMatch.company = companyId;
  if (product) baseMatch.product = new mongoose.Types.ObjectId(product);
  if (scope.isRestricted) {
    baseMatch.warehouse = { $in: scope.allowedWarehouseIds };
  }

  const aggregated = await StockLayer.aggregate([
    { $match: baseMatch },
    { $sort: { receivedAt: 1, _id: 1 } },
    {
      $group: {
        _id: {
          product: '$product',
          warehouse: '$warehouse',
        },
        totalQuantity: { $sum: '$remainingQuantity' },
        totalValue: {
          $sum: {
            $multiply: ['$remainingQuantity', { $ifNull: ['$unitCost', 0] }],
          },
        },
        missingCostLayers: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $eq: ['$costMissing', true] },
                  { $eq: ['$unitCost', null] },
                ],
              },
              1,
              0,
            ],
          },
        },
        layers: {
          $push: {
            _id: '$_id',
            receivedAt: '$receivedAt',
            originalQuantity: '$originalQuantity',
            remainingQuantity: '$remainingQuantity',
            unitCost: { $ifNull: ['$unitCost', 0] },
            costMissing: { $ifNull: ['$costMissing', false] },
            layerValue: {
              $multiply: ['$remainingQuantity', { $ifNull: ['$unitCost', 0] }],
            },
          },
        },
      },
    },
  ]);

  const populated = await StockLayer.populate(aggregated, [
    { path: '_id.product', select: 'name sku category unitOfMeasure costPrice barcode', model: 'Product' },
    { path: '_id.warehouse', select: 'name code location address isActive', model: 'Warehouse' },
  ]);

  const allAuthorizedRows = populated
    .filter((item) => item._id?.product && item._id?.warehouse)
    .map((item) => {
      const qty = Number(Number(item.totalQuantity || 0).toFixed(4));
      const val = Number(Number(item.totalValue || 0).toFixed(2));
      const avgUnitCost = qty > 0 ? Number((val / qty).toFixed(4)) : 0;
      const prodUnit = normalizeUnitLabel(item._id.product.unitOfMeasure);
      const hasMissingCost =
        item.missingCostLayers > 0 ||
        (val === 0 && qty > 0 && item._id.product.costPrice == null && item.layers.every((l) => l.unitCost === 0 && l.costMissing));

      return {
        product: item._id.product,
        warehouse: item._id.warehouse,
        unitOfMeasure: prodUnit,
        totalQuantity: qty,
        totalValue: val,
        avgUnitCost,
        layerCount: item.layers.length,
        hasMissingCost,
        layers: item.layers.map((l) => ({
          _id: l._id,
          receivedAt: l.receivedAt,
          originalQuantity: Number(Number(l.originalQuantity || 0).toFixed(4)),
          remainingQuantity: Number(Number(l.remainingQuantity || 0).toFixed(4)),
          unitCost: Number(Number(l.unitCost || 0).toFixed(4)),
          costMissing: Boolean(l.costMissing),
          layerValue: Number(Number(l.layerValue || 0).toFixed(2)),
        })),
      };
    });

  const authorizedTotalValue = Number(
    allAuthorizedRows.reduce((sum, r) => sum + r.totalValue, 0).toFixed(2)
  );

  // Build warehouse-wise breakdown across all authorized warehouses (including empty ones)
  const whBuckets = new Map();
  for (const wh of authorizedWarehouses) {
    whBuckets.set(String(wh._id), {
      _id: wh._id,
      name: wh.name,
      code: wh.code || '',
      location: wh.location || [wh.address?.city, wh.address?.state].filter(Boolean).join(', '),
      isActive: wh.isActive !== false,
      warehouseType: wh.warehouseType || 'OTHER',
      uniqueProductSet: new Set(),
      rows: [],
      totalValue: 0,
    });
  }

  for (const row of allAuthorizedRows) {
    const wid = String(row.warehouse._id);
    if (!whBuckets.has(wid)) {
      whBuckets.set(wid, {
        _id: row.warehouse._id,
        name: row.warehouse.name,
        code: row.warehouse.code || '',
        location: row.warehouse.location || '',
        isActive: row.warehouse.isActive !== false,
        warehouseType: 'OTHER',
        uniqueProductSet: new Set(),
        rows: [],
        totalValue: 0,
      });
    }
    const bucket = whBuckets.get(wid);
    bucket.uniqueProductSet.add(String(row.product._id));
    bucket.rows.push(row);
    bucket.totalValue = Number((bucket.totalValue + row.totalValue).toFixed(2));
  }

  const warehousesSummary = Array.from(whBuckets.values())
    .map((b) => ({
      _id: b._id,
      name: b.name,
      code: b.code,
      location: b.location,
      isActive: b.isActive,
      warehouseType: b.warehouseType,
      uniqueProductCount: b.uniqueProductSet.size,
      byUnit: groupQuantitiesByUnit(b.rows),
      totalValue: b.totalValue,
      contributionPercent:
        authorizedTotalValue > 0
          ? Number(((b.totalValue / authorizedTotalValue) * 100).toFixed(2))
          : 0,
    }))
    .sort((a, b) => b.totalValue - a.totalValue || a.name.localeCompare(b.name));

  // Filter rows by warehouse / category / search
  const categorySet = new Set();
  for (const r of allAuthorizedRows) {
    if (r.product?.category) categorySet.add(r.product.category);
  }

  let filteredRows = allAuthorizedRows;
  if (warehouse) {
    const whStr = String(warehouse);
    filteredRows = filteredRows.filter((r) => String(r.warehouse._id) === whStr);
  }
  if (category && category !== 'ALL') {
    filteredRows = filteredRows.filter((r) => (r.product?.category || 'Uncategorized') === category);
  }
  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    filteredRows = filteredRows.filter(
      (r) =>
        r.product?.name?.toLowerCase().includes(q) ||
        r.product?.sku?.toLowerCase().includes(q) ||
        r.product?.barcode?.toLowerCase().includes(q)
    );
  }

  const selectedTotalValue = Number(
    filteredRows.reduce((sum, r) => sum + r.totalValue, 0).toFixed(2)
  );
  const uniqueProductIds = new Set(filteredRows.map((r) => String(r.product._id)));

  const enrichedRows = filteredRows
    .map((r) => ({
      ...r,
      percentageOfSelected:
        selectedTotalValue > 0
          ? Number(((r.totalValue / selectedTotalValue) * 100).toFixed(2))
          : 0,
    }))
    .sort((a, b) => b.totalValue - a.totalValue);

  const catMap = new Map();
  for (const r of enrichedRows) {
    const cat = r.product?.category || 'Uncategorized';
    if (!catMap.has(cat)) {
      catMap.set(cat, { category: cat, totalValue: 0, skuSet: new Set() });
    }
    const cb = catMap.get(cat);
    cb.totalValue = Number((cb.totalValue + r.totalValue).toFixed(2));
    cb.skuSet.add(String(r.product._id));
  }
  const categoryBreakdown = Array.from(catMap.values())
    .map((c) => ({
      category: c.category,
      totalValue: c.totalValue,
      uniqueProducts: c.skuSet.size,
      percent:
        selectedTotalValue > 0
          ? Number(((c.totalValue / selectedTotalValue) * 100).toFixed(2))
          : 0,
    }))
    .sort((a, b) => b.totalValue - a.totalValue);

  const warehouseSummaryForSelection = warehouse
    ? warehousesSummary.find((w) => String(w._id) === String(warehouse)) || null
    : null;

  return {
    selectedWarehouse: warehouseSummaryForSelection || selectedWarehouseDoc,
    summary: {
      totalValue: selectedTotalValue,
      authorizedTotalValue,
      contributionPercent: warehouse
        ? authorizedTotalValue > 0
          ? Number((((warehouseSummaryForSelection?.totalValue || 0) / authorizedTotalValue) * 100).toFixed(2))
          : 0
        : 100,
      uniqueProductCount: uniqueProductIds.size,
      warehouseCount: warehouse ? 1 : warehousesSummary.length,
      totalAccessibleWarehouses: warehousesSummary.length,
      byUnit: groupQuantitiesByUnit(enrichedRows),
      missingCostRowCount: enrichedRows.filter((r) => r.hasMissingCost).length,
      zeroCostRowCount: enrichedRows.filter((r) => !r.hasMissingCost && r.totalValue === 0).length,
      valuationMethod: req.company?.settings?.valuationMethod || 'FIFO',
    },
    warehouses: warehousesSummary,
    categoryBreakdown,
    rows: enrichedRows,
    filtersMeta: {
      categories: Array.from(categorySet).sort(),
      isRestricted: scope.isRestricted,
    },
  };
}

// @desc    Get inventory valuation
// @route   GET /api/v1/inventory/valuation
// @access  Private
const getValuation = asyncHandler(async (req, res) => {
  const hasHighCardinalitySearch = Boolean(req.query.search && String(req.query.search).trim());
  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'valuation',
    group: CACHE_GROUPS.STOCK_VALUATION,
    ttlSeconds: 60,
    isCacheable: !hasHighCardinalitySearch,
    query: {
      warehouse: req.query.warehouse,
      product: req.query.product,
      category: req.query.category,
      detailed: req.query.detailed,
    },
    loader: async () => {
      const report = await computeValuationReport(req);
      if (req.query.detailed === 'true') {
        return report;
      }
      // Preserve legacy array contract cleanly while enriching product unit & warehouse metadata
      return report.rows.map((r) => ({
        product: r.product,
        warehouse: r.warehouse,
        unitOfMeasure: r.unitOfMeasure,
        totalQuantity: r.totalQuantity,
        totalValue: r.totalValue,
        avgUnitCost: r.avgUnitCost,
        hasMissingCost: r.hasMissingCost,
      }));
    },
  });
});

// @desc    Export inventory valuation report as PDF
// @route   GET /api/v1/inventory/valuation/pdf
// @access  Private
const getValuationPdf = asyncHandler(async (req, res) => {
  const report = await computeValuationReport(req);
  const buffer = buildValuationPdfBuffer({
    company: req.company,
    summary: report.summary,
    selectedWarehouse: report.selectedWarehouse,
    warehouses: report.warehouses,
    rows: report.rows,
  });

  const whSuffix = report.selectedWarehouse?.code ? `-${report.selectedWarehouse.code}` : '-ALL';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="KarkhanaFlow-Valuation${whSuffix}.pdf"`);
  res.send(buffer);
});

// @desc    Approve an operation
// @route   PUT /api/v1/inventory/operations/:id/approve
// @access  Private
const approveOperation = asyncHandler(async (req, res) => {
  const existing = await Operation.findOne({ _id: req.params.id, company: req.company._id });
  if (!existing) {
    res.status(404);
    throw new Error('Operation not found');
  }
  assertOperationWriteAccess(req, existing);

  const operation = await Operation.findOneAndUpdate(
    { _id: req.params.id, company: req.company._id, approvalStatus: 'PENDING', status: 'DRAFT' },
    { $set: { approvalStatus: 'APPROVED', approvedBy: req.user._id } },
    { new: true }
  );
  if (!operation) {
    res.status(400);
    throw new Error('Operation is not pending approval');
  }

  await recordCompanyActivity({
    companyId: req.company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: operation.type === 'ADJUSTMENT' ? 'STOCK_ADJUSTED' : 'OPERATION_APPROVED',
    resourceType: 'Operation',
    resourceId: operation._id,
    requestId: req.requestId || '',
    details: { operationType: operation.type },
  });

  await invalidateByMutation(req, 'OPERATION_CREATED_OR_EDITED');
  await operationChanged(req, operation);

  res.json({ message: 'Operation approved', operation });
});

// @desc    Reject an operation
// @route   PUT /api/v1/inventory/operations/:id/reject
// @access  Private
const rejectOperation = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const existing = await Operation.findOne({ _id: req.params.id, company: req.company._id });

  if (!existing) {
    res.status(404);
    throw new Error('Operation not found');
  }
  assertOperationWriteAccess(req, existing);

  const operation = await Operation.findOneAndUpdate(
    { _id: req.params.id, company: req.company._id, approvalStatus: 'PENDING', status: 'DRAFT' },
    { $set: { approvalStatus: 'REJECTED', approvedBy: req.user._id, approvalReason: reason, status: 'CANCELLED' } },
    { new: true }
  );
  if (!operation) {
    res.status(400);
    throw new Error('Operation is not pending approval');
  }

  await recordCompanyActivity({
    companyId: req.company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: 'OPERATION_REJECTED',
    resourceType: 'Operation',
    resourceId: operation._id,
    requestId: req.requestId || '',
    reason: reason || '',
    details: { operationType: operation.type },
  });

  await invalidateByMutation(req, 'OPERATION_CREATED_OR_EDITED');
  await operationChanged(req, operation);

  res.json({ message: 'Operation rejected', operation });
});

// @desc    Search serial numbers inside permitted company and warehouses
// @route   GET /api/v1/inventory/serials
// @access  Private
const getSerials = asyncHandler(async (req, res) => {
  const { search, warehouse, product, status, availableOnly } = req.query;
  const scope = getWarehouseScope(req);
  const filter = { company: req.company._id };

  if (product) filter.product = product;
  if (availableOnly === 'true') {
    filter.status = 'IN_STOCK';
  } else if (status && status !== 'ALL') {
    filter.status = status;
  }

  if (warehouse) {
    assertWarehouseAccess(scope, warehouse, 'warehouse');
    filter.currentWarehouse = warehouse;
  } else if (scope.isRestricted) {
    if (availableOnly === 'true' || (status && status !== 'ALL' && status !== 'DELIVERED')) {
      filter.currentWarehouse = { $in: scope.allowedWarehouseIds };
    } else {
      filter.$or = [
        { currentWarehouse: { $in: scope.allowedWarehouseIds } },
        {
          status: 'DELIVERED',
          history: {
            $elemMatch: {
              operationType: 'DELIVERY',
              fromWarehouse: { $in: scope.allowedWarehouseIds },
            },
          },
        },
      ];
    }
  }

  if (search && search.trim()) {
    filter.serialNumber = { $regex: search.trim(), $options: 'i' };
  }

  const hasHighCardinalitySearch = Boolean(search && search.trim());
  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'serials',
    group: CACHE_GROUPS.SERIALS,
    ttlSeconds: 30,
    isCacheable: !hasHighCardinalitySearch,
    query: { warehouse, product, status, availableOnly },
    loader: async () =>
      SerialUnit.find(filter)
        .populate('product', 'name sku trackingMode unitOfMeasure category')
        .populate('currentWarehouse', 'name code location')
        .populate('history.fromWarehouse', 'name code')
        .populate('history.toWarehouse', 'name code')
        .populate('history.performedBy', 'name email')
        .sort({ updatedAt: -1 }),
  });
});

// @desc    Get single serial unit & full movement history
// @route   GET /api/v1/inventory/serials/:serialNumber
// @access  Private
const getSerialByNumber = asyncHandler(async (req, res) => {
  const serialParam = decodeURIComponent(req.params.serialNumber || '').trim();
  const serial = await SerialUnit.findOne({
    company: req.company._id,
    serialNumberNormalized: serialParam.toUpperCase(),
  })
    .populate('product', 'name sku trackingMode unitOfMeasure category')
    .populate('currentWarehouse', 'name code location')
    .populate('history.fromWarehouse', 'name code')
    .populate('history.toWarehouse', 'name code')
    .populate('history.performedBy', 'name email');

  if (!serial) {
    res.status(404);
    throw new Error(`Serial number "${serialParam}" not found`);
  }

  const scope = getWarehouseScope(req);
  if (scope.isRestricted) {
    if (serial.status === 'DELIVERED') {
      const deliveryEvent = [...(serial.history || [])]
        .reverse()
        .find((h) => h.operationType === 'DELIVERY' && h.fromWarehouse);
      const delivWhId = (deliveryEvent?.fromWarehouse?._id || deliveryEvent?.fromWarehouse)?.toString();
      if (!delivWhId || !scope.allowedSet.has(delivWhId)) {
        res.status(403);
        throw new Error('Access denied: You do not have warehouse permission for this serial number');
      }
    } else {
      assertWarehouseAccess(scope, serial.currentWarehouse?._id || serial.currentWarehouse, 'warehouse');
    }
  }

  res.json(serial);
});

// @desc    Get returnable quantities and serials for a validated delivery
// @route   GET /api/v1/inventory/deliveries/:id/returnable
// @access  Private
const getDeliveryReturnable = asyncHandler(async (req, res) => {
  const delivery = await Operation.findOne({
    _id: req.params.id,
    company: req.company._id,
    type: 'DELIVERY',
    status: 'VALIDATED',
  })
    .populate('sourceWarehouse', 'name code')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes');

  if (!delivery) {
    res.status(404);
    throw new Error('Validated delivery operation not found');
  }
  assertOperationReadAccess(req, delivery);

  const [previousReturns, eligibleSerialUnits] = await Promise.all([
    Operation.find({
      company: req.company._id,
      type: 'RETURN',
      status: 'VALIDATED',
      originalOperation: delivery._id,
    }).lean(),
    SerialUnit.find({
      company: req.company._id,
      status: 'DELIVERED',
      lastDeliveryOperation: delivery._id,
    }).select('product serialNumber').lean(),
  ]);

  const returnedMap = new Map();
  const returnedLotMap = new Map();
  for (const prev of previousReturns) {
    for (const item of prev.items || []) {
      const pid = String(item.product);
      returnedMap.set(pid, (returnedMap.get(pid) || 0) + (Number(item.quantity) || 0));
      for (const lot of item.lotAllocations || []) {
        const key = `${pid}::${String(lot.lotNumber).trim().toUpperCase()}`;
        returnedLotMap.set(key, (returnedLotMap.get(key) || 0) + (Number(lot.quantity) || 0));
      }
    }
  }

  const eligibleSerialsByProduct = new Map();
  for (const unit of eligibleSerialUnits) {
    const pid = String(unit.product);
    if (!eligibleSerialsByProduct.has(pid)) eligibleSerialsByProduct.set(pid, []);
    eligibleSerialsByProduct.get(pid).push(unit.serialNumber);
  }

  const returnableItems = delivery.items.map((item) => {
    const pid = String(item.product?._id || item.product);
    const deliveredQuantity = Number(item.quantity) || 0;
    const returnedQuantity = returnedMap.get(pid) || 0;
    const remainingQuantity = Math.max(0, deliveredQuantity - returnedQuantity);
    const returnableLots = (item.lotAllocations || []).map((lot) => {
      const key = `${pid}::${String(lot.lotNumber).trim().toUpperCase()}`;
      const lotDeliv = Number(lot.quantity) || 0;
      const lotRet = returnedLotMap.get(key) || 0;
      return {
        lotNumber: lot.lotNumber,
        expiryDate: lot.expiryDate || null,
        deliveredQuantity: lotDeliv,
        returnedQuantity: lotRet,
        remainingQuantity: Math.max(0, lotDeliv - lotRet),
      };
    });
    return {
      product: item.product,
      deliveredQuantity,
      returnedQuantity,
      remainingQuantity,
      unitCost: item.unitCost || 0,
      trackingMode: item.product?.trackingMode || 'QUANTITY',
      returnableSerials: eligibleSerialsByProduct.get(pid) || [],
      returnableLots,
    };
  });

  res.json({
    delivery: {
      _id: delivery._id,
      sourceWarehouse: delivery.sourceWarehouse,
      customer: delivery.customer,
      validatedAt: delivery.validatedAt,
    },
    items: returnableItems,
  });
});

// @desc    Create and atomically validate a customer return linked to an original delivery
// @route   POST /api/v1/inventory/returns
// @access  Private
const createAndValidateReturn = asyncHandler(async (req, res) => {
  const { originalOperation, destinationWarehouse, returnDisposition = 'SELLABLE', items, customer } = req.body;

  if (!items || items.length === 0) {
    res.status(400);
    throw new Error('Please provide items to return');
  }
  if (!destinationWarehouse) {
    res.status(400);
    throw new Error('Destination return warehouse is required');
  }

  const scope = getWarehouseScope(req);
  assertWarehouseAccess(scope, destinationWarehouse, 'destination warehouse');
  await assertWarehouseOperational(destinationWarehouse, req.company._id, { label: 'Destination warehouse' });

  const userId = req.user ? req.user._id : null;
  const userRole = req.membership ? req.membership.role : (req.user ? req.user.role : null);

  await validateOperationDraftInput({
    type: 'RETURN',
    items,
    companyId: req.company._id,
    destinationWarehouse,
    originalOperation,
  });

  const normalizedItems = items.map((item) => ({
    ...item,
    disposition: item.disposition || returnDisposition,
    serialNumbers: Array.isArray(item.serialNumbers)
      ? item.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
      : [],
  }));

  try {
    const validatedReturn = await runWithTransaction(async (session) => {
      const returnOp = new Operation({
        type: 'RETURN',
        originalOperation,
        destinationWarehouse,
        returnDisposition,
        items: normalizedItems,
        customer: customer || {},
        status: 'DRAFT',
        approvalStatus: 'NOT_REQUIRED',
        createdBy: userId,
        company: req.company._id,
        owner: req.user._id,
      });
      await returnOp.save({ session });
      return await validateOperation(returnOp._id, userId, userRole, { session });
    });

    await Promise.all([
      invalidateByMutation(req, 'STOCK_CHANGED'),
      invalidateByMutation(req, 'INVOICE_CHANGED'),
    ]);
    await operationChanged(req, validatedReturn, true);

    res.status(201).json({
      message: returnDisposition === 'INSPECTION'
        ? 'Customer return recorded and held for inspection'
        : 'Customer return validated into sellable stock',
      operation: validatedReturn,
    });
  } catch (err) {
    res.status(err.statusCode || 400);
    throw new Error(err.message);
  }
});

// @desc    Search stock lots inside permitted company and warehouses (FEFO ordered)
// @route   GET /api/v1/inventory/lots
// @access  Private
const getLots = asyncHandler(async (req, res) => {
  const { search, warehouse, product, includeZero, eligibleOnly } = req.query;
  const scope = getWarehouseScope(req);
  const filter = { company: req.company._id };

  if (product) filter.product = product;
  if (includeZero !== 'true') {
    filter.$or = [{ quantity: { $gt: 0 } }, { inspectionQuantity: { $gt: 0 } }];
  }
  if (eligibleOnly === 'true') {
    const now = new Date();
    const startOfTodayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    filter.quantity = { $gt: 0 };
    filter.$or = [{ expiryDate: null }, { expiryDate: { $gte: startOfTodayUtc } }];
  }

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    filter.warehouse = warehouseFilter;
  } else if (scope.isRestricted) {
    filter.warehouse = { $in: scope.allowedWarehouseIds };
  }

  if (search && search.trim()) {
    filter.lotNumber = { $regex: search.trim(), $options: 'i' };
  }

  const hasHighCardinalitySearch = Boolean(search && search.trim());
  return respondWithCache({
    req,
    res,
    module: 'inventory',
    resource: 'lots',
    group: CACHE_GROUPS.LOTS,
    ttlSeconds: 30,
    isCacheable: !hasHighCardinalitySearch,
    query: { warehouse, product, includeZero, eligibleOnly },
    loader: async () =>
      StockLot.find(filter)
        .populate('product', 'name sku trackingMode unitOfMeasure category')
        .populate('warehouse', 'name code location')
        .populate('history.fromWarehouse', 'name code')
        .populate('history.toWarehouse', 'name code')
        .populate('history.performedBy', 'name email')
        .sort({ expiryDate: 1, receivedAt: 1 }),
  });
});

// @desc    Suggest FEFO lot allocations (earliest eligible expiry first) separate from FIFO accounting
// @route   GET /api/v1/inventory/lots/fefo-suggest
// @access  Private
const getFefoSuggestion = asyncHandler(async (req, res) => {
  const { product, warehouse, quantity = 1 } = req.query;
  if (!product || !warehouse) {
    res.status(400);
    throw new Error('product and warehouse query parameters are required for FEFO suggestion');
  }

  const scope = getWarehouseScope(req);
  assertWarehouseAccess(scope, warehouse, 'warehouse');

  const suggestion = await suggestFefoLots({
    companyId: req.company._id,
    productId: product,
    warehouseId: warehouse,
    requestedQuantity: Number(quantity),
  });

  res.json(suggestion);
});

module.exports = {
  createOperation,
  getOperations,
  getOperationById,
  updateOperation,
  validateOperationController,
  getStock,
  getLedger,
  getStockAging,
  getValuation,
  getValuationPdf,
  approveOperation,
  rejectOperation,
  getSerials,
  getSerialByNumber,
  getLots,
  getFefoSuggestion,
  getDeliveryReturnable,
  createAndValidateReturn
};
