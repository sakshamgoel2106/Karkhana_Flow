const mongoose = require('mongoose');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');
const PurchaseOrder = require('../models/PurchaseOrder');
const Audit = require('../models/Audit');

const getWarehouseFleetSummary = async (companyId, allowedWarehouseIds = null) => {
  const match = { company: new mongoose.Types.ObjectId(companyId) };
  if (Array.isArray(allowedWarehouseIds) && allowedWarehouseIds.length > 0) {
    match._id = { $in: allowedWarehouseIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }

  const [agg] = await Warehouse.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        nonArchivedTotal: {
          $sum: { $cond: [{ $ne: ['$isArchived', true] }, 1, 0] },
        },
        active: {
          $sum: {
            $cond: [
              { $and: [{ $ne: ['$isArchived', true] }, { $eq: ['$isActive', true] }] },
              1,
              0,
            ],
          },
        },
        inactive: {
          $sum: {
            $cond: [
              { $and: [{ $ne: ['$isArchived', true] }, { $eq: ['$isActive', false] }] },
              1,
              0,
            ],
          },
        },
        archived: {
          $sum: { $cond: [{ $eq: ['$isArchived', true] }, 1, 0] },
        },
      },
    },
  ]);

  return (
    agg || {
      total: 0,
      nonArchivedTotal: 0,
      active: 0,
      inactive: 0,
      archived: 0,
    }
  );
};

/**
 * Computes real inventory, FIFO valuation, UoM-grouped quantities, pending operations,
 * and recent stock movements for a single warehouse.
 */
const getWarehouseSummary = async (warehouseId, companyId, { includeValuation = true } = {}) => {
  const whObjectId = new mongoose.Types.ObjectId(warehouseId);
  const compObjectId = new mongoose.Types.ObjectId(companyId);

  const [
    stockRows,
    valuationAgg,
    pendingIncomingTransfers,
    pendingOutgoingTransfers,
    openPurchaseOrders,
    pendingAudits,
    recentLedger,
  ] = await Promise.all([
    Stock.find({
      company: compObjectId,
      warehouse: whObjectId,
      $or: [
        { quantity: { $gt: 0 } },
        { reservedQuantity: { $gt: 0 } },
        { inspectionQuantity: { $gt: 0 } },
      ],
    })
      .populate('product', 'name sku unitOfMeasure reorderLevel status trackingMode')
      .lean(),
    includeValuation
      ? StockLayer.aggregate([
          {
            $match: {
              company: compObjectId,
              warehouse: whObjectId,
              remainingQuantity: { $gt: 0 },
            },
          },
          {
            $group: {
              _id: null,
              totalValue: { $sum: { $multiply: ['$remainingQuantity', '$unitCost'] } },
              layerCount: { $sum: 1 },
            },
          },
        ])
      : Promise.resolve([]),
    Operation.countDocuments({
      company: compObjectId,
      destinationWarehouse: whObjectId,
      type: 'TRANSFER',
      status: 'DRAFT',
    }),
    Operation.countDocuments({
      company: compObjectId,
      sourceWarehouse: whObjectId,
      type: 'TRANSFER',
      status: 'DRAFT',
    }),
    PurchaseOrder.countDocuments({
      company: compObjectId,
      destinationWarehouse: whObjectId,
      status: { $in: ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'] },
    }),
    Audit.countDocuments({
      company: compObjectId,
      warehouse: whObjectId,
      status: { $in: ['DRAFT', 'PENDING_REVIEW', 'RECOUNT_REQUIRED'] },
    }),
    StockLedger.find({
      company: compObjectId,
      warehouse: whObjectId,
    })
      .sort({ createdAt: -1 })
      .limit(15)
      .populate('product', 'name sku unitOfMeasure')
      .populate('user', 'name email')
      .populate('operation', 'type status')
      .lean(),
  ]);

  const uomMap = new Map();
  let uniqueSkus = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;

  for (const row of stockRows) {
    if (!row.product) continue;
    const onHand = Number(row.quantity || 0);
    const reserved = Number(row.reservedQuantity || 0);
    const inspection = Number(row.inspectionQuantity || 0);
    const available = Math.max(0, onHand - reserved);

    if (onHand > 0 || reserved > 0 || inspection > 0) {
      uniqueSkus += 1;
    }

    const reorderLevel = Number(row.product.reorderLevel || 0);
    if (available <= 0 && (onHand > 0 || inspection > 0 || reorderLevel > 0)) {
      outOfStockProducts += 1;
    } else if (reorderLevel > 0 && available <= reorderLevel) {
      lowStockProducts += 1;
    }

    const uom = row.product.unitOfMeasure || 'Units';
    if (!uomMap.has(uom)) {
      uomMap.set(uom, {
        unitOfMeasure: uom,
        skuCount: 0,
        onHand: 0,
        available: 0,
        reserved: 0,
        inspection: 0,
      });
    }
    const bucket = uomMap.get(uom);
    bucket.skuCount += 1;
    bucket.onHand = Number((bucket.onHand + onHand).toFixed(4));
    bucket.available = Number((bucket.available + available).toFixed(4));
    bucket.reserved = Number((bucket.reserved + reserved).toFixed(4));
    bucket.inspection = Number((bucket.inspection + inspection).toFixed(4));
  }

  const valuationResult = valuationAgg[0] || { totalValue: 0, layerCount: 0 };

  return {
    uniqueSkus,
    lowStockProducts,
    outOfStockProducts,
    inventoryValuation: includeValuation ? Number((valuationResult.totalValue || 0).toFixed(2)) : null,
    valuationLayerCount: includeValuation ? valuationResult.layerCount || 0 : null,
    quantityByUnit: Array.from(uomMap.values()),
    pendingTransfers: {
      incoming: pendingIncomingTransfers,
      outgoing: pendingOutgoingTransfers,
      total: pendingIncomingTransfers + pendingOutgoingTransfers,
    },
    openDependencies: {
      openPurchaseOrders,
      pendingAudits,
    },
    recentActivity: recentLedger,
  };
};

module.exports = {
  getWarehouseFleetSummary,
  getWarehouseSummary,
};
