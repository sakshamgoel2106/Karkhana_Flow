const mongoose = require('mongoose');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const Operation = require('../models/Operation');
const PurchaseOrder = require('../models/PurchaseOrder');
const Audit = require('../models/Audit');
const Membership = require('../models/Membership');
const { AppError } = require('../utils/appError');

const isWarehousePermittedForUser = (user, warehouseId) => {
  if (!warehouseId) return true;
  if (!Array.isArray(user?.allowedWarehouseIds) || user.allowedWarehouseIds.length === 0) {
    return true;
  }
  const target = warehouseId.toString();
  return user.allowedWarehouseIds.some((id) => id.toString() === target);
};

/**
 * Ensures a warehouse exists within the company, is active, and is not archived.
 * Used before permitting stock-mutating or operational workflows.
 */
const assertWarehouseOperational = async (
  warehouseId,
  companyId,
  { session = null, label = 'Warehouse', user = null } = {}
) => {
  if (!warehouseId) {
    throw new AppError(`${label} is required.`, {
      statusCode: 400,
      code: 'WAREHOUSE_REQUIRED',
      fieldErrors: { warehouse: `${label} is required.` },
    });
  }

  if (user && !isWarehousePermittedForUser(user, warehouseId)) {
    throw new AppError(`You do not have permission to access this ${label.toLowerCase()}.`, {
      statusCode: 403,
      code: 'WAREHOUSE_FORBIDDEN',
    });
  }

  const query = Warehouse.findOne({ _id: warehouseId, company: companyId });
  if (session) query.session(session);
  const warehouse = await query;

  if (!warehouse) {
    throw new AppError(`${label} was not found in your company.`, {
      statusCode: 404,
      code: 'WAREHOUSE_NOT_FOUND',
    });
  }

  if (warehouse.isArchived) {
    throw new AppError(
      `${label} "${warehouse.name}" is archived. Restore and activate it before recording stock movements.`,
      {
        statusCode: 400,
        code: 'WAREHOUSE_ARCHIVED',
      }
    );
  }

  if (warehouse.isActive === false) {
    throw new AppError(
      `${label} "${warehouse.name}" is inactive. Activate it before creating or processing stock operations.`,
      {
        statusCode: 400,
        code: 'WAREHOUSE_INACTIVE',
      }
    );
  }

  return warehouse;
};

/**
 * Validates that an assigned warehouse manager is an ACTIVE member of the same company
 * and holds warehouse permissions compatible with this warehouse.
 */
const assertValidWarehouseManager = async ({ managerId, companyId, warehouseId = null }) => {
  if (!managerId) return null;

  if (!mongoose.Types.ObjectId.isValid(managerId)) {
    throw new AppError('Selected warehouse manager is invalid.', {
      statusCode: 400,
      code: 'INVALID_MANAGER',
      fieldErrors: { manager: 'Selected warehouse manager is invalid.' },
    });
  }

  const membership = await Membership.findOne({
    companyId,
    userId: managerId,
    status: 'ACTIVE',
  }).populate('userId', 'name email isActive');

  if (!membership || !membership.userId) {
    throw new AppError('Warehouse manager must be an active member of this company.', {
      statusCode: 400,
      code: 'INVALID_MANAGER_MEMBERSHIP',
      fieldErrors: { manager: 'Selected manager must be an active member of this company.' },
    });
  }

  const scopedWarehouses = (membership.warehouseIds || []).map((id) => id.toString());
  if (scopedWarehouses.length > 0) {
    if (!warehouseId || !scopedWarehouses.includes(warehouseId.toString())) {
      throw new AppError(
        'Selected member is restricted to specific warehouses and does not have permission for this warehouse.',
        {
          statusCode: 400,
          code: 'MANAGER_WAREHOUSE_FORBIDDEN',
          fieldErrors: { manager: 'This member is not permitted to access this warehouse.' },
        }
      );
    }
  }

  return membership.userId;
};

/**
 * Aggregates every open dependency and live balance tied to a warehouse
 * prior to deactivation or archival.
 */
const checkWarehouseDependencies = async (warehouseId, companyId, session = null) => {
  const whObjectId = new mongoose.Types.ObjectId(warehouseId);
  const compObjectId = new mongoose.Types.ObjectId(companyId);

  const attachSession = (q) => (session ? q.session(session) : q);

  const [
    stockTotalsAgg,
    draftOperations,
    openPurchaseOrderCount,
    pendingAuditCount,
  ] = await Promise.all([
    attachSession(
      Stock.aggregate([
        { $match: { company: compObjectId, warehouse: whObjectId } },
        {
          $group: {
            _id: null,
            physicalUnits: { $sum: '$quantity' },
            reservedUnits: { $sum: '$reservedQuantity' },
            inspectionUnits: { $sum: '$inspectionQuantity' },
            skuRowsWithBalance: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $gt: ['$quantity', 0] },
                      { $gt: ['$reservedQuantity', 0] },
                      { $gt: ['$inspectionQuantity', 0] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ])
    ),
    attachSession(
      Operation.find({
        company: compObjectId,
        status: 'DRAFT',
        $or: [{ sourceWarehouse: whObjectId }, { destinationWarehouse: whObjectId }],
      })
        .select('type sourceWarehouse destinationWarehouse approvalStatus')
        .lean()
    ),
    attachSession(
      PurchaseOrder.countDocuments({
        company: compObjectId,
        destinationWarehouse: whObjectId,
        status: { $in: ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'] },
      })
    ),
    attachSession(
      Audit.countDocuments({
        company: compObjectId,
        warehouse: whObjectId,
        status: { $in: ['DRAFT', 'PENDING_REVIEW', 'RECOUNT_REQUIRED'] },
      })
    ),
  ]);

  const stockStats = stockTotalsAgg[0] || {
    physicalUnits: 0,
    reservedUnits: 0,
    inspectionUnits: 0,
    skuRowsWithBalance: 0,
  };

  let pendingIncomingTransfers = 0;
  let pendingOutgoingTransfers = 0;
  let otherDraftOperations = 0;

  for (const op of draftOperations) {
    if (op.type === 'TRANSFER') {
      if (op.destinationWarehouse?.toString() === warehouseId.toString()) {
        pendingIncomingTransfers += 1;
      }
      if (op.sourceWarehouse?.toString() === warehouseId.toString()) {
        pendingOutgoingTransfers += 1;
      }
    } else {
      otherDraftOperations += 1;
    }
  }

  const pendingTransfers = pendingIncomingTransfers + pendingOutgoingTransfers;
  const totalStockUnits = Number(
    (
      (stockStats.physicalUnits || 0) +
      (stockStats.inspectionUnits || 0)
    ).toFixed(4)
  );

  const counts = {
    physicalUnits: stockStats.physicalUnits || 0,
    reservedUnits: stockStats.reservedUnits || 0,
    inspectionUnits: stockStats.inspectionUnits || 0,
    skuRowsWithBalance: stockStats.skuRowsWithBalance || 0,
    pendingIncomingTransfers,
    pendingOutgoingTransfers,
    pendingTransfers,
    draftOperations: otherDraftOperations,
    openPurchaseOrders: openPurchaseOrderCount,
    pendingAudits: pendingAuditCount,
  };

  const reasons = [];
  const resolutionLinks = [];

  if (counts.physicalUnits > 0 || counts.skuRowsWithBalance > 0) {
    reasons.push(`${counts.physicalUnits} units of stock`);
    resolutionLinks.push({ label: 'View Stock Overview', to: `/stock-overview?warehouse=${warehouseId}` });
  }
  if (counts.reservedUnits > 0) {
    reasons.push(`${counts.reservedUnits} legacy committed reserved units`);
    resolutionLinks.push({ label: 'View Stock Overview', to: `/stock-overview?warehouse=${warehouseId}` });
  }
  if (counts.inspectionUnits > 0) {
    reasons.push(`${counts.inspectionUnits} units in inspection hold`);
  }
  if (counts.pendingTransfers > 0) {
    reasons.push(`${counts.pendingTransfers} pending transfer${counts.pendingTransfers === 1 ? '' : 's'}`);
    resolutionLinks.push({ label: 'Manage Transfers', to: '/transfers' });
  }
  if (counts.draftOperations > 0) {
    reasons.push(`${counts.draftOperations} draft stock operation${counts.draftOperations === 1 ? '' : 's'}`);
    resolutionLinks.push({ label: 'View Deliveries & Receipts', to: '/deliveries' });
  }
  if (counts.openPurchaseOrders > 0) {
    reasons.push(`${counts.openPurchaseOrders} open purchase order${counts.openPurchaseOrders === 1 ? '' : 's'}`);
    resolutionLinks.push({ label: 'View Purchase Orders', to: '/purchase-orders' });
  }
  if (counts.pendingAudits > 0) {
    reasons.push(`${counts.pendingAudits} pending stock count${counts.pendingAudits === 1 ? '' : 's'}`);
    resolutionLinks.push({ label: 'Review Stock Counts', to: '/audits' });
  }

  const blocked =
    counts.physicalUnits > 0 ||
    counts.reservedUnits > 0 ||
    counts.inspectionUnits > 0 ||
    counts.skuRowsWithBalance > 0 ||
    counts.pendingTransfers > 0 ||
    counts.draftOperations > 0 ||
    counts.openPurchaseOrders > 0 ||
    counts.pendingAudits > 0;

  return {
    blocked,
    totalStockUnits,
    counts,
    reasons,
    resolutionLinks,
    buildMessage: (actionVerb = 'archived') => {
      if (!blocked) return null;
      if (reasons.length === 1) {
        return `This warehouse cannot be ${actionVerb} because it contains ${reasons[0]}.`;
      }
      const last = reasons[reasons.length - 1];
      const head = reasons.slice(0, -1).join(', ');
      return `This warehouse cannot be ${actionVerb} because it contains ${head} and ${last}.`;
    },
  };
};

module.exports = {
  isWarehousePermittedForUser,
  assertWarehouseOperational,
  assertValidWarehouseManager,
  checkWarehouseDependencies,
};
