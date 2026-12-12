const asyncHandler = require('express-async-handler');
const PurchaseOrder = require('../models/PurchaseOrder');
const Supplier = require('../models/Supplier');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Operation = require('../models/Operation');
const StockLedger = require('../models/StockLedger');
const StockLayer = require('../models/StockLayer');
const {
  validateOperation,
  validateOperationDraftInput,
  runWithTransaction,
} = require('../services/inventory.service');
const {
  assertWarehouseAccess,
  applyWarehouseFilter,
} = require('../middleware/auth.middleware');

const generatePoNumber = async (companyId) => {
  const year = new Date().getFullYear();
  const prefix = `PO-${year}-`;
  const lastPo = await PurchaseOrder.findOne({
    company: companyId,
    poNumber: { $regex: `^${prefix}` },
  })
    .sort({ createdAt: -1 })
    .select('poNumber');

  let seq = 1;
  if (lastPo?.poNumber) {
    const parts = lastPo.poNumber.split('-');
    const lastNum = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastNum)) seq = lastNum + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
};

const serializePo = (poDoc) => {
  const obj = poDoc.toObject ? poDoc.toObject() : { ...poDoc };
  let totalOrdered = 0;
  let totalReceived = 0;
  let totalCancelled = 0;
  let totalOutstanding = 0;

  obj.items = (obj.items || []).map((line) => {
    const ordered = Number(line.orderedQuantity) || 0;
    const received = Number(line.receivedQuantity) || 0;
    const cancelled = Number(line.cancelledQuantity) || 0;
    const outstanding = Math.max(0, ordered - received - cancelled);
    totalOrdered += ordered;
    totalReceived += received;
    totalCancelled += cancelled;
    totalOutstanding += outstanding;
    return { ...line, outstandingQuantity: outstanding };
  });

  return {
    ...obj,
    summary: {
      totalOrdered,
      totalReceived,
      totalCancelled,
      totalOutstanding,
    },
  };
};

// @desc    List company purchase orders scoped by permitted warehouses
// @route   GET /api/v1/purchase-orders
// @access  Private
const getPurchaseOrders = asyncHandler(async (req, res) => {
  const { status, supplier, warehouse, search } = req.query;
  const filter = { company: req.company._id };
  if (status && status !== 'ALL') filter.status = status;
  if (supplier) filter.supplier = supplier;

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    filter.destinationWarehouse = warehouseFilter;
  }
  if (search && search.trim()) {
    filter.poNumber = { $regex: search.trim(), $options: 'i' };
  }

  const orders = await PurchaseOrder.find(filter)
    .populate('supplier', 'name code contactPerson phone email status')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes')
    .populate('linkedOperations', 'type status validatedAt createdAt items')
    .sort({ createdAt: -1 });

  res.json(orders.map(serializePo));
});

// @desc    Get single purchase order + linked StockLedger entries
// @route   GET /api/v1/purchase-orders/:id
// @access  Private
const getPurchaseOrderById = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, company: req.company._id })
    .populate('supplier', 'name code contactPerson phone email gstin address status')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes')
    .populate('linkedOperations', 'type status validatedAt createdAt items');

  if (!po) {
    res.status(404);
    throw new Error('Purchase order not found');
  }
  assertWarehouseAccess(req, po.destinationWarehouse?._id || po.destinationWarehouse, 'destination warehouse');

  const ledgerEntries = await StockLedger.find({
    company: req.company._id,
    purchaseOrder: po._id,
  })
    .populate('product', 'name sku barcode')
    .populate('warehouse', 'name code')
    .sort({ createdAt: -1 });

  res.json({
    ...serializePo(po),
    ledgerEntries,
  });
});

// @desc    Create a new purchase order in DRAFT state
// @route   POST /api/v1/purchase-orders
// @access  Private (COMPANY_ADMIN, MANAGER)
const createPurchaseOrder = asyncHandler(async (req, res) => {
  const { supplier, destinationWarehouse, items, expectedDeliveryDate, notes, poNumber } = req.body;

  if (!supplier) {
    res.status(400);
    throw new Error('Supplier is required');
  }
  if (!destinationWarehouse) {
    res.status(400);
    throw new Error('Destination warehouse is required');
  }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Purchase order requires at least one line item');
  }

  assertWarehouseAccess(req, destinationWarehouse, 'destination warehouse');

  const [supplierDoc, warehouseDoc] = await Promise.all([
    Supplier.findOne({ _id: supplier, company: req.company._id }),
    Warehouse.findOne({ _id: destinationWarehouse, company: req.company._id }),
  ]);
  if (!supplierDoc) {
    res.status(404);
    throw new Error('Supplier not found in active company');
  }
  if (supplierDoc.status === 'ARCHIVED') {
    res.status(400);
    throw new Error('Cannot create a purchase order for an archived supplier');
  }
  if (!warehouseDoc) {
    res.status(404);
    throw new Error('Destination warehouse not found in active company');
  }

  const productIds = [...new Set(items.map((i) => String(i.product || '')))].filter(Boolean);
  const prodCount = await Product.countDocuments({ _id: { $in: productIds }, company: req.company._id });
  if (prodCount !== productIds.length) {
    res.status(404);
    throw new Error('One or more products were not found in active company');
  }

  const normalizedItems = items.map((i) => {
    const qty = Number(i.orderedQuantity ?? i.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      res.status(400);
      throw new Error('Each purchase order line requires a positive orderedQuantity');
    }
    return {
      product: i.product,
      orderedQuantity: qty,
      receivedQuantity: 0,
      cancelledQuantity: 0,
      unitCost: Number(i.unitCost || 0),
    };
  });

  const resolvedPoNumber = poNumber
    ? String(poNumber).trim().toUpperCase()
    : await generatePoNumber(req.company._id);

  const existingPo = await PurchaseOrder.findOne({ company: req.company._id, poNumber: resolvedPoNumber });
  if (existingPo) {
    res.status(400);
    throw new Error(`Purchase order number '${resolvedPoNumber}' already exists`);
  }

  const po = await PurchaseOrder.create({
    company: req.company._id,
    owner: req.user._id,
    poNumber: resolvedPoNumber,
    supplier: supplierDoc._id,
    destinationWarehouse: warehouseDoc._id,
    status: 'DRAFT',
    items: normalizedItems,
    expectedDeliveryDate: expectedDeliveryDate ? new Date(expectedDeliveryDate) : null,
    notes: notes || '',
    createdBy: req.user._id,
  });

  const populated = await PurchaseOrder.findById(po._id)
    .populate('supplier', 'name code contactPerson')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes');

  res.status(201).json(serializePo(populated));
});

// @desc    Update draft purchase order
// @route   PUT /api/v1/purchase-orders/:id
// @access  Private (COMPANY_ADMIN, MANAGER)
const updatePurchaseOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, company: req.company._id });
  if (!po) {
    res.status(404);
    throw new Error('Purchase order not found');
  }
  assertWarehouseAccess(req, po.destinationWarehouse, 'destination warehouse');

  if (po.status !== 'DRAFT') {
    res.status(409);
    throw new Error(`Purchase order in '${po.status}' state cannot be edited`);
  }

  const { supplier, destinationWarehouse, items, expectedDeliveryDate, notes } = req.body;
  if (destinationWarehouse) {
    assertWarehouseAccess(req, destinationWarehouse, 'destination warehouse');
    const whExists = await Warehouse.findOne({ _id: destinationWarehouse, company: req.company._id }).select('_id');
    if (!whExists) {
      res.status(404);
      throw new Error('Destination warehouse not found in active company');
    }
    po.destinationWarehouse = whExists._id;
  }
  if (supplier) {
    const supExists = await Supplier.findOne({ _id: supplier, company: req.company._id, status: 'ACTIVE' }).select('_id');
    if (!supExists) {
      res.status(400);
      throw new Error('Valid active supplier is required');
    }
    po.supplier = supExists._id;
  }
  if (items !== undefined) {
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400);
      throw new Error('Purchase order requires at least one line item');
    }
    const productIds = [...new Set(items.map((i) => String(i.product || '')))].filter(Boolean);
    const prodCount = await Product.countDocuments({ _id: { $in: productIds }, company: req.company._id });
    if (prodCount !== productIds.length) {
      res.status(404);
      throw new Error('One or more products were not found in active company');
    }
    po.items = items.map((i) => ({
      product: i.product,
      orderedQuantity: Number(i.orderedQuantity ?? i.quantity),
      receivedQuantity: 0,
      cancelledQuantity: 0,
      unitCost: Number(i.unitCost || 0),
    }));
  }
  if (expectedDeliveryDate !== undefined) {
    po.expectedDeliveryDate = expectedDeliveryDate ? new Date(expectedDeliveryDate) : null;
  }
  if (notes !== undefined) po.notes = notes;

  await po.save();
  const populated = await PurchaseOrder.findById(po._id)
    .populate('supplier', 'name code contactPerson')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes');
  res.json(serializePo(populated));
});

// @desc    Approve a DRAFT purchase order
// @route   PUT /api/v1/purchase-orders/:id/approve
// @access  Private (COMPANY_ADMIN, MANAGER)
const approvePurchaseOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, company: req.company._id });
  if (!po) {
    res.status(404);
    throw new Error('Purchase order not found');
  }
  assertWarehouseAccess(req, po.destinationWarehouse, 'destination warehouse');

  if (po.status !== 'DRAFT') {
    res.status(409);
    throw new Error(`Only DRAFT purchase orders can be approved (current status: ${po.status})`);
  }

  po.status = 'APPROVED';
  po.approvedBy = req.user._id;
  po.approvedAt = new Date();
  await po.save();

  const populated = await PurchaseOrder.findById(po._id)
    .populate('supplier', 'name code contactPerson')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes');
  res.json(serializePo(populated));
});

// @desc    Cancel purchase order (or cancel remaining unreceived quantity if PARTIALLY_RECEIVED)
// @route   PUT /api/v1/purchase-orders/:id/cancel
// @access  Private (COMPANY_ADMIN, MANAGER)
const cancelPurchaseOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, company: req.company._id });
  if (!po) {
    res.status(404);
    throw new Error('Purchase order not found');
  }
  assertWarehouseAccess(req, po.destinationWarehouse, 'destination warehouse');

  if (!['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'].includes(po.status)) {
    res.status(409);
    throw new Error(`Purchase order in '${po.status}' status cannot be cancelled`);
  }

  for (const line of po.items) {
    const remaining = Math.max(0, line.orderedQuantity - line.receivedQuantity - (line.cancelledQuantity || 0));
    line.cancelledQuantity = (line.cancelledQuantity || 0) + remaining;
  }

  po.status = 'CANCELLED';
  po.cancelledBy = req.user._id;
  po.cancelledAt = new Date();
  po.cancelReason = req.body?.reason ? String(req.body.reason).trim() : '';
  await po.save();

  const populated = await PurchaseOrder.findById(po._id)
    .populate('supplier', 'name code contactPerson')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes');
  res.json(serializePo(populated));
});

// @desc    Receive partial or full stock against an APPROVED / PARTIALLY_RECEIVED purchase order
// @route   POST /api/v1/purchase-orders/:id/receive
// @access  Private
const receivePurchaseOrder = asyncHandler(async (req, res) => {
  const { items, idempotencyKey } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Provide at least one item line to receive');
  }

  const po = await PurchaseOrder.findOne({ _id: req.params.id, company: req.company._id });
  if (!po) {
    res.status(404);
    throw new Error('Purchase order not found');
  }
  assertWarehouseAccess(req, po.destinationWarehouse, 'destination warehouse');

  const cleanKey = idempotencyKey ? String(idempotencyKey).trim() : '';
  if (cleanKey) {
    const existingReceipt = await Operation.findOne({
      company: req.company._id,
      purchaseOrder: po._id,
      idempotencyKey: cleanKey,
    }).select('_id status');
    if (existingReceipt) {
      res.status(409);
      throw new Error(`Duplicate receipt submission blocked (idempotencyKey '${cleanKey}' already processed)`);
    }
  }

  await validateOperationDraftInput({
    type: 'RECEIPT',
    items,
    companyId: req.company._id,
    destinationWarehouse: po.destinationWarehouse,
    purchaseOrder: po._id,
  });

  const userId = req.user._id;
  const userRole = req.membership ? req.membership.role : req.user.role;
  const normalizedItems = items.map((item) => ({
    ...item,
    serialNumbers: Array.isArray(item.serialNumbers)
      ? item.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
      : [],
  }));

  await Promise.all([
    Operation.createCollection().catch(() => {}),
    StockLedger.createCollection().catch(() => {}),
    StockLayer.createCollection().catch(() => {}),
  ]);

  let validatedOp;
  try {
    validatedOp = await runWithTransaction(async (session) => {
      const receiptOp = new Operation({
        type: 'RECEIPT',
        destinationWarehouse: po.destinationWarehouse,
        purchaseOrder: po._id,
        idempotencyKey: cleanKey || null,
        items: normalizedItems,
        status: 'DRAFT',
        approvalStatus: 'NOT_REQUIRED',
        createdBy: userId,
        company: req.company._id,
        owner: userId,
      });
      await receiptOp.save({ session });
      return await validateOperation(receiptOp._id, userId, userRole, { session });
    });
  } catch (err) {
    if (err?.code === 11000) {
      res.status(409);
      throw new Error('Duplicate receipt submission blocked');
    }
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }

  const updatedPo = await PurchaseOrder.findById(po._id)
    .populate('supplier', 'name code contactPerson')
    .populate('destinationWarehouse', 'name code location')
    .populate('items.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes')
    .populate('linkedOperations', 'type status validatedAt createdAt items');

  res.status(201).json({
    message: `Receipt posted against PO ${updatedPo.poNumber} (${updatedPo.status})`,
    operation: validatedOp,
    purchaseOrder: serializePo(updatedPo),
  });
});

module.exports = {
  getPurchaseOrders,
  getPurchaseOrderById,
  createPurchaseOrder,
  updatePurchaseOrder,
  approvePurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
};
