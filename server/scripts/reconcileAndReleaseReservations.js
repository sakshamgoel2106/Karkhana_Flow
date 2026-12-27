/**
 * Reservation Reconciliation & Safe Migration Script
 *
 * Inspects legacy Reservation records and Stock.reservedQuantity values without touching physical
 * Stock.quantity. Supports Dry-Run by default, company/warehouse scoping, before/after reporting,
 * idempotent execution, transactions, and rollback metadata.
 *
 * Usage:
 *   node scripts/reconcileAndReleaseReservations.js                        # Dry-run across all companies
 *   node scripts/reconcileAndReleaseReservations.js --company <id|code>    # Scope to one company
 *   node scripts/reconcileAndReleaseReservations.js --warehouse <id>       # Scope to one warehouse
 *   node scripts/reconcileAndReleaseReservations.js --apply --release-expired --reconcile-orphans
 *   node scripts/reconcileAndReleaseReservations.js --apply --force-release-active
 */

const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const Company = require('../models/Company');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const Operation = require('../models/Operation');
const Reservation = require('../models/Reservation');
const { runWithTransaction } = require('../services/inventory.service');

async function inspectReservationsReport({ companyId = null, warehouseId = null, now = new Date() } = {}) {
  const resFilter = {};
  const stockFilter = { reservedQuantity: { $gt: 0 } };
  if (companyId) {
    const cid = new mongoose.Types.ObjectId(companyId);
    resFilter.company = cid;
    stockFilter.company = cid;
  }
  if (warehouseId) {
    const wid = new mongoose.Types.ObjectId(warehouseId);
    resFilter.warehouse = wid;
    stockFilter.warehouse = wid;
  }

  const [reservations, stocksWithReserved, pendingDeliveries] = await Promise.all([
    Reservation.find(resFilter)
      .populate('product', 'name sku')
      .populate('warehouse', 'name code')
      .populate({ path: 'fulfilledOperation', select: 'type status deliveryNumber', strictPopulate: false })
      .lean(),
    Stock.find(stockFilter)
      .populate('product', 'name sku')
      .populate('warehouse', 'name code')
      .lean(),
    Operation.find({
      ...(companyId ? { company: companyId } : {}),
      ...(warehouseId ? { sourceWarehouse: warehouseId } : {}),
      type: 'DELIVERY',
      status: 'DRAFT',
    })
      .select('sourceWarehouse items deliveryNumber createdAt')
      .lean(),
  ]);

  const activeByKey = new Map();
  const stockByKey = new Map();
  for (const s of stocksWithReserved) {
    const pid = String(s.product?._id || s.product);
    const wid = String(s.warehouse?._id || s.warehouse);
    stockByKey.set(`${pid}::${wid}`, s);
  }

  const activeReservations = [];
  const partiallyFulfilledReservations = [];
  const expiredActiveReservations = [];
  const linkedToDeliveries = [];
  const inconsistentBalances = [];
  const warehouseImpact = new Map();
  const companyImpact = new Map();

  const touchWarehouse = (compId, whDoc, deltaQty = 0, kind = 'stock') => {
    const cid = String(compId || 'UNSCOPED');
    const wid = String(whDoc?._id || whDoc || 'UNKNOWN');
    if (!warehouseImpact.has(wid)) {
      warehouseImpact.set(wid, {
        companyId: cid,
        warehouseId: wid,
        warehouseName: whDoc?.name || wid,
        warehouseCode: whDoc?.code || '',
        activeCount: 0,
        expiredActiveCount: 0,
        beforeReservedUnits: 0,
        expectedActiveUnits: 0,
      });
    }
    const wEntry = warehouseImpact.get(wid);
    if (kind === 'active') wEntry.activeCount += 1;
    if (kind === 'expired') wEntry.expiredActiveCount += 1;
    if (kind === 'expected') wEntry.expectedActiveUnits += deltaQty;
    if (kind === 'beforeStock') wEntry.beforeReservedUnits += deltaQty;

    if (!companyImpact.has(cid)) {
      companyImpact.set(cid, {
        companyId: cid,
        activeReservations: 0,
        expiredActiveReservations: 0,
        beforeReservedUnits: 0,
        expectedActiveUnits: 0,
      });
    }
    const cEntry = companyImpact.get(cid);
    if (kind === 'active') cEntry.activeReservations += 1;
    if (kind === 'expired') cEntry.expiredActiveReservations += 1;
    if (kind === 'expected') cEntry.expectedActiveUnits += deltaQty;
    if (kind === 'beforeStock') cEntry.beforeReservedUnits += deltaQty;
  };

  for (const r of reservations) {
    const pid = String(r.product?._id || r.product);
    const wid = String(r.warehouse?._id || r.warehouse);
    const key = `${pid}::${wid}`;
    const remaining = Math.max(0, (Number(r.quantity) || 0) - (Number(r.fulfilledQuantity) || 0));

    if ((r.fulfilledQuantity || 0) > 0 && r.status === 'ACTIVE') {
      partiallyFulfilledReservations.push({
        reservationId: r._id,
        company: r.company,
        warehouse: r.warehouse?.name || wid,
        product: r.product?.sku || pid,
        quantity: r.quantity,
        fulfilledQuantity: r.fulfilledQuantity,
        remainingQuantity: remaining,
        orderReference: r.orderReference,
      });
    }

    if (r.fulfilledOperation) {
      linkedToDeliveries.push({
        reservationId: r._id,
        status: r.status,
        operationId: r.fulfilledOperation?._id || r.fulfilledOperation,
        operationStatus: r.fulfilledOperation?.status,
      });
    }

    if (r.status === 'ACTIVE') {
      activeByKey.set(key, (activeByKey.get(key) || 0) + remaining);
      touchWarehouse(r.company, r.warehouse, remaining, 'active');
      touchWarehouse(r.company, r.warehouse, remaining, 'expected');

      const isExpired = r.expiresAt && new Date(r.expiresAt) < now;
      if (isExpired) {
        touchWarehouse(r.company, r.warehouse, 0, 'expired');
        expiredActiveReservations.push({
          reservationId: r._id,
          company: r.company,
          warehouse: r.warehouse?.name || wid,
          product: r.product?.sku || pid,
          remainingQuantity: remaining,
          expiresAt: r.expiresAt,
          orderReference: r.orderReference,
        });
      }

      activeReservations.push({
        reservationId: r._id,
        company: r.company,
        warehouseId: wid,
        warehouseName: r.warehouse?.name || wid,
        productId: pid,
        sku: r.product?.sku || pid,
        remainingQuantity: remaining,
        isExpired: Boolean(isExpired),
        orderReference: r.orderReference,
      });
    }
  }

  for (const s of stocksWithReserved) {
    const pid = String(s.product?._id || s.product);
    const wid = String(s.warehouse?._id || s.warehouse);
    const key = `${pid}::${wid}`;
    touchWarehouse(s.company, s.warehouse, s.reservedQuantity || 0, 'beforeStock');

    const expectedActive = activeByKey.get(key) || 0;
    const stockReserved = Number(s.reservedQuantity) || 0;
    if (Math.abs(stockReserved - expectedActive) > 1e-6 || stockReserved > (Number(s.quantity) || 0)) {
      inconsistentBalances.push({
        stockId: s._id,
        company: s.company,
        warehouseId: wid,
        warehouseName: s.warehouse?.name || wid,
        productId: pid,
        sku: s.product?.sku || pid,
        physicalQuantity: s.quantity,
        stockReservedQuantity: stockReserved,
        activeReservationSum: expectedActive,
        orphanDelta: Number((stockReserved - expectedActive).toFixed(4)),
      });
    }
  }

  for (const [key, activeSum] of activeByKey.entries()) {
    if (!stockByKey.has(key) && activeSum > 0) {
      inconsistentBalances.push({
        key,
        issue: 'ACTIVE_RESERVATION_WITHOUT_STOCK_RESERVED_QTY',
        activeReservationSum: activeSum,
        stockReservedQuantity: 0,
      });
    }
  }

  return {
    generatedAt: now.toISOString(),
    scope: { companyId: companyId || 'ALL', warehouseId: warehouseId || 'ALL' },
    summary: {
      totalReservationsScanned: reservations.length,
      activeReservationsCount: activeReservations.length,
      partiallyFulfilledCount: partiallyFulfilledReservations.length,
      expiredActiveCount: expiredActiveReservations.length,
      linkedToDeliveriesCount: linkedToDeliveries.length,
      stocksWithReservedCount: stocksWithReserved.length,
      inconsistentBalanceCount: inconsistentBalances.length,
      pendingDraftDeliveriesCount: pendingDeliveries.length,
    },
    companyImpact: Array.from(companyImpact.values()),
    warehouseImpact: Array.from(warehouseImpact.values()),
    activeReservations,
    partiallyFulfilledReservations,
    expiredActiveReservations,
    linkedToDeliveries,
    inconsistentBalances,
  };
}

/**
 * Safe reservation reconciliation execution.
 * Dry-run by default. Never modifies Stock.quantity.
 * Unresolved active commitments are preserved unless releaseForceActive=true is explicitly passed.
 */
async function executeReservationMigration({
  companyId = null,
  warehouseId = null,
  apply = false,
  releaseExpired = true,
  reconcileOrphans = true,
  forceReleaseActive = false,
  now = new Date(),
} = {}) {
  const beforeReport = await inspectReservationsReport({ companyId, warehouseId, now });

  if (!apply) {
    return {
      mode: 'DRY_RUN',
      appliedChanges: false,
      beforeReport,
      afterReport: beforeReport,
      auditLog: [],
      rollbackManifest: [],
      note: 'Dry-run complete. Re-run with --apply to release expired/orphaned balances safely.',
    };
  }

  const auditLog = [];
  const rollbackManifest = [];

  const runUpdates = async (session) => {
    const resFilter = { status: 'ACTIVE' };
    if (companyId) resFilter.company = companyId;
    if (warehouseId) resFilter.warehouse = warehouseId;

    const activeDocs = await Reservation.find(resFilter).session(session);
    for (const resDoc of activeDocs) {
      const isExpired = Boolean(resDoc.expiresAt && new Date(resDoc.expiresAt) < now);
      if ((isExpired && releaseExpired) || forceReleaseActive) {
        const remaining = Math.max(0, (Number(resDoc.quantity) || 0) - (Number(resDoc.fulfilledQuantity) || 0));
        const stockDoc = await Stock.findOne({
          company: resDoc.company,
          product: resDoc.product,
          warehouse: resDoc.warehouse,
        }).session(session);

        const prevResStatus = resDoc.status;
        const prevStockReserved = stockDoc ? stockDoc.reservedQuantity : 0;

        resDoc.status = isExpired ? 'EXPIRED' : 'CANCELLED';
        await resDoc.save({ session });

        if (stockDoc && remaining > 0) {
          stockDoc.reservedQuantity = Math.max(0, (stockDoc.reservedQuantity || 0) - remaining);
          await stockDoc.save({ session });
        }

        auditLog.push({
          action: isExpired ? 'EXPIRE_AND_RELEASE' : 'FORCE_CANCEL_AND_RELEASE',
          reservationId: resDoc._id,
          company: resDoc.company,
          warehouse: resDoc.warehouse,
          product: resDoc.product,
          releasedQuantity: remaining,
        });
        rollbackManifest.push({
          reservationId: resDoc._id,
          previousReservationStatus: prevResStatus,
          stockId: stockDoc?._id || null,
          previousStockReservedQuantity: prevStockReserved,
        });
      }
    }

    if (reconcileOrphans) {
      const stockFilter = { reservedQuantity: { $gt: 0 } };
      if (companyId) stockFilter.company = companyId;
      if (warehouseId) stockFilter.warehouse = warehouseId;

      const stocks = await Stock.find(stockFilter).session(session);
      for (const stockDoc of stocks) {
        const remainingActives = await Reservation.find({
          company: stockDoc.company,
          product: stockDoc.product,
          warehouse: stockDoc.warehouse,
          status: 'ACTIVE',
        })
          .select('quantity fulfilledQuantity')
          .session(session)
          .lean();

        const expected = remainingActives.reduce(
          (sum, r) => sum + Math.max(0, (Number(r.quantity) || 0) - (Number(r.fulfilledQuantity) || 0)),
          0
        );

        const clampedExpected = Math.min(expected, stockDoc.quantity);
        if (Math.abs((stockDoc.reservedQuantity || 0) - clampedExpected) > 1e-6) {
          const prevReserved = stockDoc.reservedQuantity;
          stockDoc.reservedQuantity = clampedExpected;
          await stockDoc.save({ session });
          auditLog.push({
            action: 'RECONCILE_ORPHAN_RESERVED_QTY',
            stockId: stockDoc._id,
            company: stockDoc.company,
            warehouse: stockDoc.warehouse,
            product: stockDoc.product,
            beforeReservedQuantity: prevReserved,
            afterReservedQuantity: clampedExpected,
            physicalQuantityUnchanged: stockDoc.quantity,
          });
          rollbackManifest.push({
            stockId: stockDoc._id,
            previousStockReservedQuantity: prevReserved,
          });
        }
      }
    }
  };

  await runWithTransaction(async (session) => {
    await runUpdates(session);
  });

  const afterReport = await inspectReservationsReport({ companyId, warehouseId, now });

  return {
    mode: 'APPLIED',
    appliedChanges: auditLog.length > 0,
    beforeReport,
    afterReport,
    auditLog,
    rollbackManifest,
  };
}

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const apply = args.includes('--apply');
    const releaseExpired = !args.includes('--keep-expired');
    const reconcileOrphans = !args.includes('--skip-orphans');
    const forceReleaseActive = args.includes('--force-release-active');
    const compArgIdx = args.indexOf('--company');
    const whArgIdx = args.indexOf('--warehouse');
    const companyArg = compArgIdx !== -1 ? args[compArgIdx + 1] : null;
    const warehouseId = whArgIdx !== -1 ? args[whArgIdx + 1] : null;

    if (!process.env.MONGO_URI) {
      console.error('MONGO_URI is required to run migration against a database.');
      process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);
    try {
      let companyId = null;
      if (companyArg) {
        if (mongoose.Types.ObjectId.isValid(companyArg)) {
          companyId = companyArg;
        } else {
          const found = await Company.findOne({ code: String(companyArg).toUpperCase() }).select('_id');
          if (!found) throw new Error(`Company '${companyArg}' not found.`);
          companyId = found._id;
        }
      }

      const result = await executeReservationMigration({
        companyId,
        warehouseId,
        apply,
        releaseExpired,
        reconcileOrphans,
        forceReleaseActive,
      });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Reservation migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  inspectReservationsReport,
  executeReservationMigration,
};
