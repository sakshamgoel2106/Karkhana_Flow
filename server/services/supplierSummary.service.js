const mongoose = require('mongoose');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');

const getSupplierFleetSummary = async (companyId) => {
  const [agg] = await Supplier.aggregate([
    { $match: { company: new mongoose.Types.ObjectId(companyId) } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        nonArchivedTotal: {
          $sum: { $cond: [{ $ne: ['$status', 'ARCHIVED'] }, 1, 0] },
        },
        active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
        inactive: { $sum: { $cond: [{ $eq: ['$status', 'INACTIVE'] }, 1, 0] } },
        archived: { $sum: { $cond: [{ $eq: ['$status', 'ARCHIVED'] }, 1, 0] } },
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
 * Computes real purchasing statistics for a supplier, scoped to permitted warehouses.
 */
const getSupplierStatistics = async (supplierId, companyId, allowedWarehouseIds = null) => {
  const match = {
    company: new mongoose.Types.ObjectId(companyId),
    supplier: new mongoose.Types.ObjectId(supplierId),
  };

  if (Array.isArray(allowedWarehouseIds) && allowedWarehouseIds.length > 0) {
    match.destinationWarehouse = {
      $in: allowedWarehouseIds.map((id) => new mongoose.Types.ObjectId(id)),
    };
  }

  const orders = await PurchaseOrder.find(match)
    .select('status items createdAt approvedAt')
    .sort({ createdAt: -1 })
    .lean();

  let totalPurchaseOrders = orders.length;
  let openPurchaseOrders = 0;
  let completedPurchaseOrders = 0;
  let partiallyReceivedPurchaseOrders = 0;
  let cancelledPurchaseOrders = 0;
  let totalOrderedValue = 0;
  let totalReceivedValue = 0;
  let lastPurchaseDate = null;

  for (const po of orders) {
    if (po.status === 'CANCELLED') {
      cancelledPurchaseOrders += 1;
      continue;
    }

    if (!lastPurchaseDate) {
      lastPurchaseDate = po.createdAt;
    }

    if (po.status === 'DRAFT' || po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') {
      openPurchaseOrders += 1;
    }
    if (po.status === 'PARTIALLY_RECEIVED') {
      partiallyReceivedPurchaseOrders += 1;
    }
    if (po.status === 'COMPLETED') {
      completedPurchaseOrders += 1;
    }

    for (const line of po.items || []) {
      const unitCost = Number(line.unitCost || 0);
      totalOrderedValue += (Number(line.orderedQuantity || 0) * unitCost);
      totalReceivedValue += (Number(line.receivedQuantity || 0) * unitCost);
    }
  }

  return {
    totalPurchaseOrders,
    openPurchaseOrders,
    completedPurchaseOrders,
    partiallyReceivedPurchaseOrders,
    cancelledPurchaseOrders,
    totalOrderedValue: Number(totalOrderedValue.toFixed(2)),
    totalReceivedValue: Number(totalReceivedValue.toFixed(2)),
    lastPurchaseDate,
  };
};

module.exports = {
  getSupplierFleetSummary,
  getSupplierStatistics,
};
