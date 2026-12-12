const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const Operation = require('../models/Operation');
const Stock = require('../models/Stock');
const StockLedger = require('../models/StockLedger');
const StockLayer = require('../models/StockLayer');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const SerialUnit = require('../models/SerialUnit');
const StockLot = require('../models/StockLot');
const { validateOperation, validateOperationDraftInput, suggestFefoLots, runWithTransaction } = require('../services/inventory.service');
const {
  getWarehouseScope,
  assertWarehouseAccess,
  applyWarehouseFilter
} = require('../middleware/auth.middleware');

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
  const { type, sourceWarehouse, destinationWarehouse, items, customer, originalOperation, returnDisposition, purchaseOrder, idempotencyKey } = req.body;

  if (!items || items.length === 0) {
    res.status(400);
    throw new Error('Please provide items for the operation');
  }

  const scope = getWarehouseScope(req);
  if (sourceWarehouse) {
    assertWarehouseAccess(scope, sourceWarehouse, 'source warehouse');
    const srcExists = await Warehouse.findOne({ _id: sourceWarehouse, company: req.company._id }).select('_id');
    if (!srcExists) {
      res.status(404);
      throw new Error('Source warehouse not found in active company');
    }
  }
  if (destinationWarehouse) {
    assertWarehouseAccess(scope, destinationWarehouse, 'destination warehouse');
    const destExists = await Warehouse.findOne({ _id: destinationWarehouse, company: req.company._id }).select('_id');
    if (!destExists) {
      res.status(404);
      throw new Error('Destination warehouse not found in active company');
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

  const requiresApproval = type === 'TRANSFER' && (req.company?.settings?.requireTransferApproval !== false);
  const normalizedItems = items.map((item) => ({
    ...item,
    serialNumbers: Array.isArray(item.serialNumbers)
      ? item.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
      : [],
  }));

  const operation = new Operation({
    type,
    sourceWarehouse,
    destinationWarehouse,
    originalOperation: type === 'RETURN' ? originalOperation : null,
    returnDisposition: type === 'RETURN' ? (returnDisposition || 'SELLABLE') : null,
    purchaseOrder: type === 'RECEIPT' && purchaseOrder ? purchaseOrder : null,
    idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : null,
    items: normalizedItems,
    customer: customer || {},
    createdBy: req.user ? req.user._id : null,
    approvalStatus: requiresApproval ? 'PENDING' : 'NOT_REQUIRED',
    company: req.company ? req.company._id : null,
    owner: req.user ? req.user._id : null
  });

  const createdOperation = await operation.save();
  res.status(201).json(createdOperation);
});

// @desc    Get all operations
// @route   GET /api/v1/inventory/operations
// @access  Private
const getOperations = asyncHandler(async (req, res) => {
  const query = {};
  if (req.company) {
    query.company = req.company._id;
  }
  if (req.membership && req.membership.role !== 'COMPANY_ADMIN' && req.membership.warehouseIds?.length > 0) {
    query.$or = [
      { sourceWarehouse: { $in: req.membership.warehouseIds } },
      { destinationWarehouse: { $in: req.membership.warehouseIds } }
    ];
  }
  const operations = await Operation.find(query)
    .populate('sourceWarehouse', 'name code')
    .populate('destinationWarehouse', 'name code')
    .populate('items.product', 'name sku barcode prices trackingMode variantAttributes')
    .populate('originalOperation', 'type sourceWarehouse createdAt')
    .populate('purchaseOrder', 'poNumber status supplier')
    .populate('invoice', 'invoiceNumber status totalAmount')
    .sort({ createdAt: -1 });
  res.json(operations);
});

// @desc    Get operation by ID
// @route   GET /api/v1/inventory/operations/:id
// @access  Private
const getOperationById = asyncHandler(async (req, res) => {
  const operation = await Operation.findOne({ _id: req.params.id, company: req.company._id })
    .populate('sourceWarehouse', 'name')
    .populate('destinationWarehouse', 'name')
    .populate('items.product', 'name sku');

  if (!operation) {
    res.status(404);
    throw new Error('Operation not found');
  }

  assertOperationReadAccess(req, operation);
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

  try {
    const operation = await validateOperation(req.params.id, userId, userRole);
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

  const stock = await Stock.find(filter)
    .populate('product', 'name sku barcode prices unitOfMeasure reorderLevel status trackingMode variantAttributes parentProduct')
    .populate('warehouse', 'name location code');
  res.json(stock);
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
            { $subtract: [now, "$receivedAt"] },
            1000 * 60 * 60 * 24
          ]
        }
      }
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
              { case: { $lte: ["$ageInDays", 30] }, then: "0-30 days" },
              { case: { $lte: ["$ageInDays", 60] }, then: "31-60 days" },
              { case: { $lte: ["$ageInDays", 90] }, then: "61-90 days" }
            ],
            default: "90+ days"
          }
        }
      }
    },
    {
      $group: {
        _id: {
          product: "$product",
          warehouse: "$warehouse",
          category: "$category"
        },
        totalQuantity: { $sum: "$remainingQuantity" }
      }
    }
  ]);
  
  const populated = await StockLayer.populate(agingReport, [
    { path: '_id.product', select: 'name sku', model: 'Product' },
    { path: '_id.warehouse', select: 'name', model: 'Warehouse' }
  ]);

  const result = populated.map(item => ({
    product: item._id.product,
    warehouse: item._id.warehouse,
    category: item._id.category,
    quantity: item.totalQuantity
  }));

  res.json(result);
});

// @desc    Get inventory valuation
// @route   GET /api/v1/inventory/valuation
// @access  Private
const getValuation = asyncHandler(async (req, res) => {
  const { warehouse, product } = req.query;
  const match = { remainingQuantity: { $gt: 0 } };

  if (req.company) match.company = new mongoose.Types.ObjectId(req.company._id);
  if (product) match.product = new mongoose.Types.ObjectId(product);

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, true);
  if (warehouseFilter !== undefined) {
    match.warehouse = warehouseFilter;
  }

  const valuationReport = await StockLayer.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          product: "$product",
          warehouse: "$warehouse"
        },
        totalQuantity: { $sum: "$remainingQuantity" },
        totalValue: { $sum: { $multiply: ["$remainingQuantity", { $ifNull: ["$unitCost", 0] }] } }
      }
    }
  ]);

  const populated = await StockLayer.populate(valuationReport, [
    { path: '_id.product', select: 'name sku category', model: 'Product' },
    { path: '_id.warehouse', select: 'name', model: 'Warehouse' }
  ]);

  const result = populated.map(item => ({
    product: item._id.product,
    warehouse: item._id.warehouse,
    totalQuantity: item.totalQuantity,
    totalValue: item.totalValue
  }));

  res.json(result);
});

// @desc    Get stock forecasting
// @route   GET /api/v1/inventory/forecast
// @access  Private
const getForecast = asyncHandler(async (req, res) => {
  const { warehouse, product, window = 30 } = req.query;
  const match = { operationType: 'DELIVERY' };

  if (req.company) match.company = new mongoose.Types.ObjectId(req.company._id);
  if (product) match.product = new mongoose.Types.ObjectId(product);

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, true);
  if (warehouseFilter !== undefined) {
    match.warehouse = warehouseFilter;
  }

  const windowDays = parseInt(window);
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - windowDays);
  match.createdAt = { $gte: cutoffDate };

  const usageStats = await StockLedger.aggregate([
    { $match: match },
    {
      $group: {
        _id: { product: "$product", warehouse: "$warehouse" },
        totalUsage: { $sum: { $abs: "$quantityChange" } }
      }
    }
  ]);

  const stockFilter = { company: req.company._id };
  if (warehouseFilter !== undefined) stockFilter.warehouse = warehouseFilter;
  if (product) stockFilter.product = new mongoose.Types.ObjectId(product);

  const currentStocks = await Stock.find(stockFilter).populate('product', 'name sku').populate('warehouse', 'name');

  const result = currentStocks.map(stock => {
    const stat = usageStats.find(s => 
      s._id.product.toString() === stock.product._id.toString() && 
      s._id.warehouse.toString() === stock.warehouse._id.toString()
    );
    
    const totalUsage = stat ? stat.totalUsage : 0;
    const averageDailyUsage = totalUsage / windowDays;
    const availableStock = stock.quantity - (stock.reservedQuantity || 0);
    
    let estimatedDaysRemaining = null;
    let status = "Insufficient data";
    
    if (averageDailyUsage > 0) {
      estimatedDaysRemaining = availableStock / averageDailyUsage;
      if (estimatedDaysRemaining <= 7) status = "Critical";
      else if (estimatedDaysRemaining <= 30) status = "Warning";
      else status = "Healthy";
    } else if (availableStock === 0) {
      status = "Stock out";
      estimatedDaysRemaining = 0;
    }

    return {
      product: stock.product,
      warehouse: stock.warehouse,
      currentStock: stock.quantity,
      reservedStock: stock.reservedQuantity || 0,
      availableStock,
      totalUsageInWindow: totalUsage,
      averageDailyUsage,
      estimatedDaysRemaining,
      status,
      windowDays
    };
  });

  res.json(result);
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

  const serials = await SerialUnit.find(filter)
    .populate('product', 'name sku trackingMode unitOfMeasure category')
    .populate('currentWarehouse', 'name code location')
    .populate('history.fromWarehouse', 'name code')
    .populate('history.toWarehouse', 'name code')
    .populate('history.performedBy', 'name email')
    .sort({ updatedAt: -1 });

  res.json(serials);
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
  const whExists = await Warehouse.findOne({ _id: destinationWarehouse, company: req.company._id }).select('_id');
  if (!whExists) {
    res.status(404);
    throw new Error('Destination warehouse not found in active company');
  }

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

  const lots = await StockLot.find(filter)
    .populate('product', 'name sku trackingMode unitOfMeasure category')
    .populate('warehouse', 'name code location')
    .populate('history.fromWarehouse', 'name code')
    .populate('history.toWarehouse', 'name code')
    .populate('history.performedBy', 'name email')
    .sort({ expiryDate: 1, receivedAt: 1 });

  res.json(lots);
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
  validateOperationController,
  getStock,
  getLedger,
  getStockAging,
  getValuation,
  getForecast,
  approveOperation,
  rejectOperation,
  getSerials,
  getSerialByNumber,
  getLots,
  getFefoSuggestion,
  getDeliveryReturnable,
  createAndValidateReturn
};
