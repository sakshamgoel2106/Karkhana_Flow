const mongoose = require('mongoose');
const Stock = require('../models/Stock');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');
const StockLayer = require('../models/StockLayer');
const Product = require('../models/Product');
const SerialUnit = require('../models/SerialUnit');
const StockLot = require('../models/StockLot');
const PurchaseOrder = require('../models/PurchaseOrder');
const { getEffectiveTrackingMode } = require('../config/industryPresets');
const { AppError } = require('../utils/appError');
const intelligenceCache = require('./intelligenceCache.service');

const supportsTransactions = () => {
  const topologyType = mongoose.connection.client?.topology?.description?.type || '';
  return (
    topologyType.includes('ReplicaSet') ||
    topologyType === 'Sharded' ||
    Boolean(mongoose.connection.client?.s?.options?.replicaSet)
  );
};

/**
 * Ensures atomicity when processing stock or linked workflow changes.
 * - If options.session is provided, reuses the caller's active transaction session.
 * - Otherwise starts a MongoDB replica-set transaction and fails BEFORE any write
 *   if MongoDB cannot provide transactions (never silently degrades to non-transactional writes).
 */
const runWithTransaction = async (logic, options = {}) => {
  if (options.session) {
    return await logic(options.session);
  }

  if (mongoose.connection.readyState !== 1 || !supportsTransactions()) {
    throw new AppError(
      'MongoDB replica set transactions are required for this operation, but the current database connection does not support transactions.',
      { statusCode: 503, code: 'REPLICA_SET_REQUIRED', expose: true }
    );
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const result = await logic(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session.inTransaction()) {
      try { await session.abortTransaction(); } catch (e) {}
    }
    throw error;
  } finally {
    try { await session.endSession(); } catch (e) {}
  }
};

const _updateStock = async (product, warehouse, quantityChange, session, company, owner, options = {}) => {
  const { checkAvailable = false } = options;
  const stockQuery = { product, warehouse };
  if (company) stockQuery.company = company;

  let stock = await Stock.findOne(stockQuery).session(session);
  let previousQuantity = 0;

  if (!stock) {
    if (quantityChange < 0) {
      throw new AppError('Insufficient available stock: Only 0 units are available to dispatch.', {
        statusCode: 400,
        code: 'INSUFFICIENT_STOCK',
        fieldErrors: { items: 'Only 0 units are available to dispatch.' },
      });
    }
    stock = new Stock({
      product,
      warehouse,
      quantity: quantityChange,
      reservedQuantity: 0,
      company: company || null,
      owner: owner || null
    });
    await stock.save({ session });
    return { previousQuantity: 0, newQuantity: quantityChange, company: stock.company };
  }

  previousQuantity = stock.quantity;
  const reserved = stock.reservedQuantity || 0;
  const available = Math.max(0, previousQuantity - reserved);
  const newQuantity = previousQuantity + quantityChange;

  if (quantityChange < 0 && checkAvailable && Math.abs(quantityChange) > available) {
    const unitWord = available === 1 ? 'unit' : 'units';
    const msg = `Insufficient available stock: Only ${available} ${unitWord} ${available === 1 ? 'is' : 'are'} available to dispatch (On-Hand: ${previousQuantity}, Reserved: ${reserved}, Requested: ${Math.abs(quantityChange)}).`;
    throw new AppError(msg, {
      statusCode: 400,
      code: 'INSUFFICIENT_STOCK',
      fieldErrors: { items: `Only ${available} ${unitWord} ${available === 1 ? 'is' : 'are'} available to dispatch.` },
    });
  }

  if (newQuantity < 0) {
    const unitWord = previousQuantity === 1 ? 'unit' : 'units';
    throw new AppError(`Insufficient available stock: Only ${previousQuantity} ${unitWord} ${previousQuantity === 1 ? 'is' : 'are'} on hand.`, {
      statusCode: 400,
      code: 'INSUFFICIENT_STOCK',
      fieldErrors: { items: `Only ${previousQuantity} ${unitWord} on hand.` },
    });
  }

  stock.quantity = newQuantity;
  await stock.save({ session });

  return { previousQuantity, newQuantity, company: stock.company };
};

const _createLedgerEntry = async (data, session) => {
  const ledger = new StockLedger(data);
  await ledger.save({ session });
};

const _adjustInspectionStock = async (product, warehouse, inspectionDelta, session, company, owner) => {
  const stockQuery = { product, warehouse };
  if (company) stockQuery.company = company;

  let stock = await Stock.findOne(stockQuery).session(session);
  if (!stock) {
    if (inspectionDelta < 0) {
      throw new Error(`Insufficient inspection stock for product ${product} in warehouse ${warehouse}`);
    }
    stock = new Stock({
      product,
      warehouse,
      quantity: 0,
      reservedQuantity: 0,
      inspectionQuantity: inspectionDelta,
      company: company || null,
      owner: owner || null,
    });
    await stock.save({ session });
    return {
      sellableQuantity: 0,
      previousInspectionQuantity: 0,
      newInspectionQuantity: inspectionDelta,
    };
  }

  const previousInspectionQuantity = stock.inspectionQuantity || 0;
  const newInspectionQuantity = previousInspectionQuantity + inspectionDelta;
  if (newInspectionQuantity < 0) {
    throw new Error(`Insufficient inspection stock for product ${product} in warehouse ${warehouse}`);
  }
  stock.inspectionQuantity = newInspectionQuantity;
  await stock.save({ session });

  return {
    sellableQuantity: stock.quantity || 0,
    previousInspectionQuantity,
    newInspectionQuantity,
  };
};

const _normalizeSerialList = (item, product, type, seenAcrossOperation) => {
  const trackingMode = getEffectiveTrackingMode(product);
  const rawSerials = Array.isArray(item.serialNumbers) ? item.serialNumbers : [];
  const cleanSerials = rawSerials.map((s) => String(s ?? '').trim());

  if (trackingMode !== 'SERIAL') {
    if (cleanSerials.some(Boolean)) {
      const err = new Error(`Serial numbers are only allowed for serial-tracked products (${product?.name || product?._id})`);
      err.statusCode = 400;
      throw err;
    }
    return null;
  }

  if (type === 'ADJUSTMENT') {
    return cleanSerials.filter(Boolean);
  }

  const qty = Number(item.quantity);
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new AppError(
      `Serial-tracked product "${product?.name || item.product}" requires a positive whole-number quantity matching the number of unique serials.`,
      {
        statusCode: 400,
        code: 'SERIAL_WHOLE_NUMBER_REQUIRED',
        fieldErrors: { items: 'Serial-tracked quantities must be positive whole numbers.' },
      }
    );
  }

  if (cleanSerials.length !== qty || cleanSerials.some((s) => !s)) {
    throw new AppError(
      `Serial-tracked product "${product?.name || item.product}" requires exactly ${qty} non-empty serial number(s) (received ${cleanSerials.filter(Boolean).length}).`,
      {
        statusCode: 400,
        code: 'SERIAL_COUNT_MISMATCH',
        fieldErrors: { serialNumbers: `Provide exactly ${qty} unique serial number(s).` },
      }
    );
  }

  const seenInItem = new Set();
  for (const sn of cleanSerials) {
    const norm = sn.toUpperCase();
    if (seenInItem.has(norm) || seenAcrossOperation.has(norm)) {
      const err = new Error(`Duplicate serial number "${sn}" within operation`);
      err.statusCode = 400;
      throw err;
    }
    seenInItem.add(norm);
    seenAcrossOperation.add(norm);
  }

  return cleanSerials;
};

const _isLotExpired = (expiryDate, asOf = new Date()) => {
  if (!expiryDate) return false;
  const parsed = new Date(expiryDate);
  if (isNaN(parsed.getTime())) return false;
  const startOfTodayUtc = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  return parsed.getTime() < startOfTodayUtc;
};

const _sameCalendarDate = (d1, d2) => {
  if (!d1 && !d2) return true;
  if (!d1 || !d2) return false;
  return new Date(d1).toISOString().slice(0, 10) === new Date(d2).toISOString().slice(0, 10);
};

/**
 * Computes physical picking suggestions using FEFO (earliest non-expired expiryDate first).
 * Completely independent of accounting valuation (which consumes FIFO StockLayers by receivedAt).
 */
const suggestFefoLots = async ({
  companyId,
  productId,
  warehouseId,
  requestedQuantity = 1,
  asOf = new Date(),
  session = null,
}) => {
  const query = {
    ...(companyId ? { company: companyId } : {}),
    product: productId,
    warehouse: warehouseId,
    quantity: { $gt: 0 },
  };
  const allLots = await StockLot.find(query)
    .sort({ expiryDate: 1, receivedAt: 1, createdAt: 1 })
    .session(session)
    .lean();

  const expiredLots = [];
  const eligibleLots = [];
  for (const lot of allLots) {
    if (_isLotExpired(lot.expiryDate, asOf)) {
      expiredLots.push(lot);
    } else {
      eligibleLots.push(lot);
    }
  }

  eligibleLots.sort((a, b) => {
    const expA = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
    const expB = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
    if (expA !== expB) return expA - expB;
    return new Date(a.receivedAt || 0).getTime() - new Date(b.receivedAt || 0).getTime();
  });

  const targetQty = Math.max(0, Number(requestedQuantity) || 0);
  let remaining = targetQty;
  const suggestedAllocations = [];

  for (const lot of eligibleLots) {
    if (remaining <= 0) break;
    const take = Math.min(lot.quantity, remaining);
    if (take > 0) {
      suggestedAllocations.push({
        lotNumber: lot.lotNumber,
        expiryDate: lot.expiryDate,
        quantity: take,
        availableQuantity: lot.quantity,
        receivedAt: lot.receivedAt,
      });
      remaining -= take;
    }
  }

  const totalEligibleQuantity = eligibleLots.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const pickedSummary = suggestedAllocations
    .map((a) => `${a.lotNumber} (exp ${a.expiryDate ? new Date(a.expiryDate).toISOString().slice(0, 10) : 'none'}, qty ${a.quantity})`)
    .join(' + ');

  return {
    suggestedAllocations,
    eligibleLots,
    expiredLots,
    totalEligibleQuantity,
    shortfall: Math.max(0, remaining),
    physicalPickingRule: 'FEFO',
    accountingValuationMethod: 'FIFO',
    explanation: suggestedAllocations.length > 0
      ? `FEFO physical pick selected earliest eligible expiry first: ${pickedSummary}.${expiredLots.length > 0 ? ` Excluded ${expiredLots.length} expired lot(s).` : ''} Financial valuation separately consumes oldest FIFO receipt cost layers.`
      : 'No non-expired stock lots available for FEFO dispatch at this warehouse.',
  };
};

const _normalizeLotAllocations = (item, product, type) => {
  const trackingMode = getEffectiveTrackingMode(product);
  const rawList = Array.isArray(item.lotAllocations) && item.lotAllocations.length > 0
    ? item.lotAllocations
    : item.lotNumber
    ? [{ lotNumber: item.lotNumber, expiryDate: item.expiryDate, quantity: item.quantity }]
    : [];

  if (trackingMode !== 'LOT_BATCH') {
    if (rawList.length > 0) {
      const err = new Error(`Lot / expiry details can only be supplied for lot/batch-tracked products (${product?.name || product?._id})`);
      err.statusCode = 400;
      throw err;
    }
    return null;
  }

  if (type === 'ADJUSTMENT') {
    return [];
  }

  if (rawList.length === 0) {
    if (type === 'RECEIPT') {
      const err = new Error(`Lot/batch-tracked product "${product?.name || item.product}" requires supplier lot number and expiry date on receipt`);
      err.statusCode = 400;
      throw err;
    }
    // For DELIVERY, TRANSFER, or single-lot RETURN, return null so caller can apply FEFO or delivery-lot matching
    return null;
  }

  const qty = Number(item.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error(`Quantity must be greater than zero for lot-tracked product "${product?.name || item.product}"`);
    err.statusCode = 400;
    throw err;
  }

  const seenLots = new Set();
  const normalized = [];
  let sum = 0;

  for (const raw of rawList) {
    const lotNumber = String(raw?.lotNumber || '').trim();
    const lotQty = Number(raw?.quantity);
    if (!lotNumber) {
      const err = new Error(`Each lot allocation for "${product?.name || item.product}" requires a supplier lotNumber`);
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(lotQty) || lotQty <= 0) {
      const err = new Error(`Lot "${lotNumber}" quantity must be greater than zero`);
      err.statusCode = 400;
      throw err;
    }
    const norm = lotNumber.toUpperCase();
    if (seenLots.has(norm)) {
      const err = new Error(`Duplicate lot number "${lotNumber}" within the same line item`);
      err.statusCode = 400;
      throw err;
    }
    seenLots.add(norm);

    let parsedExpiry = null;
    if (raw?.expiryDate) {
      parsedExpiry = new Date(raw.expiryDate);
      if (isNaN(parsedExpiry.getTime())) {
        const err = new Error(`Invalid expiry date for lot "${lotNumber}"`);
        err.statusCode = 400;
        throw err;
      }
    } else if (type === 'RECEIPT') {
      const err = new Error(`Expiry date is required when receiving lot "${lotNumber}"`);
      err.statusCode = 400;
      throw err;
    }

    sum += lotQty;
    normalized.push({
      lotNumber,
      expiryDate: parsedExpiry,
      quantity: lotQty,
    });
  }

  if (Math.abs(sum - qty) > 1e-6) {
    const err = new Error(
      `Lot allocation total (${sum}) must match item quantity (${qty}) for "${product?.name || item.product}"`
    );
    err.statusCode = 400;
    throw err;
  }

  return normalized;
};

const _loadReturnContext = async (operation, companyId, session = null) => {
  if (!operation.originalOperation) {
    const err = new Error('Customer return must reference originalOperation (the original validated delivery)');
    err.statusCode = 400;
    throw err;
  }
  const origQuery = { _id: operation.originalOperation };
  if (companyId) origQuery.company = companyId;
  const originalDelivery = await Operation.findOne(origQuery).session(session);
  if (!originalDelivery || originalDelivery.type !== 'DELIVERY' || originalDelivery.status !== 'VALIDATED') {
    const err = new Error('Original delivery operation not found or has not been validated');
    err.statusCode = 400;
    throw err;
  }

  const prevReturnQuery = {
    type: 'RETURN',
    status: 'VALIDATED',
    originalOperation: originalDelivery._id,
  };
  if (companyId) prevReturnQuery.company = companyId;
  if (operation._id) prevReturnQuery._id = { $ne: operation._id };

  const previousReturns = await Operation.find(prevReturnQuery).session(session);
  const deliveredByProduct = new Map();
  const unitCostByProduct = new Map();
  const deliveredSerialsByProduct = new Map();
  const deliveredLotsByKey = new Map();
  const deliveredLotMetaByKey = new Map();
  const deliveredLotsByProduct = new Map();

  for (const item of originalDelivery.items || []) {
    const pid = String(item.product);
    deliveredByProduct.set(pid, (deliveredByProduct.get(pid) || 0) + (Number(item.quantity) || 0));
    if (!unitCostByProduct.has(pid)) {
      unitCostByProduct.set(pid, Number(item.unitCost) || 0);
    }
    const existingSet = deliveredSerialsByProduct.get(pid) || new Set();
    for (const sn of item.serialNumbers || []) {
      existingSet.add(String(sn).trim().toUpperCase());
    }
    deliveredSerialsByProduct.set(pid, existingSet);

    const lotMapForProd = deliveredLotsByProduct.get(pid) || new Map();
    for (const lot of item.lotAllocations || []) {
      const norm = String(lot.lotNumber).trim().toUpperCase();
      const key = `${pid}::${norm}`;
      deliveredLotsByKey.set(key, (deliveredLotsByKey.get(key) || 0) + (Number(lot.quantity) || 0));
      if (!deliveredLotMetaByKey.has(key)) {
        deliveredLotMetaByKey.set(key, { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate || null });
      }
      const prevProdLot = lotMapForProd.get(norm) || { lotNumber: lot.lotNumber, expiryDate: lot.expiryDate || null, deliveredQuantity: 0 };
      prevProdLot.deliveredQuantity += Number(lot.quantity) || 0;
      lotMapForProd.set(norm, prevProdLot);
    }
    deliveredLotsByProduct.set(pid, lotMapForProd);
  }

  const returnedByProduct = new Map();
  const returnedLotsByKey = new Map();
  for (const prev of previousReturns) {
    for (const item of prev.items || []) {
      const pid = String(item.product);
      returnedByProduct.set(pid, (returnedByProduct.get(pid) || 0) + (Number(item.quantity) || 0));
      for (const lot of item.lotAllocations || []) {
        const key = `${pid}::${String(lot.lotNumber).trim().toUpperCase()}`;
        returnedLotsByKey.set(key, (returnedLotsByKey.get(key) || 0) + (Number(lot.quantity) || 0));
      }
    }
  }

  return {
    originalDelivery,
    deliveredByProduct,
    returnedByProduct,
    unitCostByProduct,
    deliveredSerialsByProduct,
    deliveredLotsByKey,
    returnedLotsByKey,
    deliveredLotMetaByKey,
    deliveredLotsByProduct,
  };
};

const _resolvePurchaseOrderLine = (poDoc, item) => {
  if (!poDoc) return null;
  if (item.purchaseOrderItemId) {
    const line = poDoc.items.find((l) => String(l._id) === String(item.purchaseOrderItemId));
    if (!line) {
      const err = new Error(`Purchase order line '${item.purchaseOrderItemId}' not found on PO ${poDoc.poNumber}`);
      err.statusCode = 400;
      throw err;
    }
    if (String(line.product) !== String(item.product)) {
      const err = new Error(`Receipt product does not match PO line '${item.purchaseOrderItemId}'`);
      err.statusCode = 400;
      throw err;
    }
    return line;
  }

  const candidates = poDoc.items.filter((l) => String(l.product) === String(item.product));
  if (candidates.length === 0) {
    const err = new Error(`Product ${item.product} is not part of PO ${poDoc.poNumber}`);
    err.statusCode = 400;
    throw err;
  }
  const openCandidate = candidates.find(
    (l) => (l.orderedQuantity - l.receivedQuantity - (l.cancelledQuantity || 0)) > 0
  );
  return openCandidate || candidates[0];
};

const _loadPurchaseOrderContext = async (purchaseOrderId, companyId, destinationWarehouse, items, session = null) => {
  const poQuery = { _id: purchaseOrderId };
  if (companyId) poQuery.company = companyId;
  const poDoc = await PurchaseOrder.findOne(poQuery).session(session);
  if (!poDoc) {
    const err = new Error('Linked purchase order not found in active company');
    err.statusCode = 404;
    throw err;
  }
  if (!['APPROVED', 'PARTIALLY_RECEIVED'].includes(poDoc.status)) {
    const err = new Error(
      `Cannot receive stock against purchase order ${poDoc.poNumber} in '${poDoc.status}' status`
    );
    err.statusCode = poDoc.status === 'DRAFT' ? 400 : 409;
    throw err;
  }
  if (destinationWarehouse && String(destinationWarehouse) !== String(poDoc.destinationWarehouse)) {
    const err = new Error(`Receipt destination warehouse must match PO destination warehouse`);
    err.statusCode = 400;
    throw err;
  }

  const incomingByLineId = new Map();
  for (const item of items) {
    const line = _resolvePurchaseOrderLine(poDoc, item);
    const key = String(line._id);
    const qty = Number(item.quantity) || 0;
    if (qty <= 0) {
      const err = new Error('Receipt item quantity must be greater than zero');
      err.statusCode = 400;
      throw err;
    }
    const nextClaim = (incomingByLineId.get(key) || 0) + qty;
    const outstanding = Math.max(0, line.orderedQuantity - line.receivedQuantity - (line.cancelledQuantity || 0));
    if (nextClaim > outstanding) {
      const err = new Error(
        `Cannot receive ${nextClaim} unit(s) for PO ${poDoc.poNumber}; only ${outstanding} outstanding unit(s) remain on this line`
      );
      err.statusCode = 409;
      throw err;
    }
    incomingByLineId.set(key, nextClaim);
  }

  return poDoc;
};

/**
 * Pre-validates serial, lot, return, and purchase-order links on draft creation before persistence.
 */
const validateOperationDraftInput = async ({
  type,
  items,
  companyId,
  sourceWarehouse,
  destinationWarehouse,
  originalOperation,
  purchaseOrder,
}) => {
  const productIds = [...new Set(items.map((i) => String(i.product)))];
  const products = await Product.find({
    _id: { $in: productIds },
    ...(companyId ? { company: companyId } : {}),
  }).lean();
  const productMap = new Map(products.map((p) => [String(p._id), p]));

  let returnCtx = null;
  if (type === 'RETURN') {
    if (!destinationWarehouse) {
      const err = new Error('Destination warehouse is required for customer return');
      err.statusCode = 400;
      throw err;
    }
    returnCtx = await _loadReturnContext({ originalOperation, items }, companyId, null);
  }

  if (type === 'RECEIPT' && purchaseOrder) {
    await _loadPurchaseOrderContext(purchaseOrder, companyId, destinationWarehouse, items, null);
  }

  const seenAcrossOp = new Set();
  const requestedReturnByProduct = new Map();

  for (const item of items) {
    const product = productMap.get(String(item.product));
    const trackingMode = getEffectiveTrackingMode(product);
    const cleanSerials = _normalizeSerialList(item, product, type, seenAcrossOp);
    const cleanLots = _normalizeLotAllocations(item, product, type);

    if (trackingMode === 'LOT_BATCH') {
      if (type === 'RECEIPT' && cleanLots) {
        for (const alloc of cleanLots) {
          const existingLot = await StockLot.findOne({
            company: companyId,
            product: item.product,
            lotNumberNormalized: alloc.lotNumber.toUpperCase(),
          }).select('lotNumber expiryDate').lean();
          if (existingLot && !_sameCalendarDate(existingLot.expiryDate, alloc.expiryDate)) {
            const err = new Error(
              `Lot "${alloc.lotNumber}" already exists with expiry ${existingLot.expiryDate?.toISOString().slice(0, 10) || 'none'}`
            );
            err.statusCode = 400;
            throw err;
          }
        }
      } else if (type === 'DELIVERY' || type === 'TRANSFER') {
        if (!cleanLots) {
          const fefo = await suggestFefoLots({
            companyId,
            productId: item.product,
            warehouseId: sourceWarehouse,
            requestedQuantity: item.quantity,
          });
          if (fefo.shortfall > 0) {
            const err = new Error(
              `Insufficient non-expired lot stock for "${product?.name || item.product}" at source warehouse (Eligible available: ${fefo.totalEligibleQuantity}, Requested: ${item.quantity})`
            );
            err.statusCode = 400;
            throw err;
          }
        } else {
          const norms = cleanLots.map((l) => l.lotNumber.toUpperCase());
          const sourceLots = await StockLot.find({
            company: companyId,
            product: item.product,
            warehouse: sourceWarehouse,
            lotNumberNormalized: { $in: norms },
          }).lean();
          const lotByNorm = new Map(sourceLots.map((l) => [l.lotNumberNormalized, l]));
          for (const alloc of cleanLots) {
            const lotDoc = lotByNorm.get(alloc.lotNumber.toUpperCase());
            if (!lotDoc || lotDoc.quantity < alloc.quantity) {
              const err = new Error(
                `Insufficient quantity in lot "${alloc.lotNumber}" at source warehouse (Available: ${lotDoc?.quantity || 0}, Requested: ${alloc.quantity})`
              );
              err.statusCode = 400;
              throw err;
            }
            if (type === 'DELIVERY' && _isLotExpired(lotDoc.expiryDate)) {
              const err = new Error(
                `Lot "${lotDoc.lotNumber}" expired on ${new Date(lotDoc.expiryDate).toISOString().slice(0, 10)} and cannot be dispatched`
              );
              err.statusCode = 400;
              throw err;
            }
          }
        }
      } else if (type === 'RETURN' && returnCtx) {
        const pid = String(item.product);
        const prodLots = returnCtx.deliveredLotsByProduct.get(pid);
        if (cleanLots) {
          for (const alloc of cleanLots) {
            const key = `${pid}::${alloc.lotNumber.toUpperCase()}`;
            const delivQty = returnCtx.deliveredLotsByKey.get(key) || 0;
            const prevRet = returnCtx.returnedLotsByKey.get(key) || 0;
            if (delivQty === 0) {
              const err = new Error(`Lot "${alloc.lotNumber}" was not delivered on the linked delivery`);
              err.statusCode = 400;
              throw err;
            }
            if (prevRet + alloc.quantity > delivQty) {
              const err = new Error(
                `Return quantity (${alloc.quantity}) exceeds remaining returnable quantity (${Math.max(0, delivQty - prevRet)}) for lot "${alloc.lotNumber}"`
              );
              err.statusCode = 400;
              throw err;
            }
          }
        } else if (!prodLots || prodLots.size > 1) {
          const err = new Error(`Specify lot number(s) when returning multi-lot product "${product?.name || pid}"`);
          err.statusCode = 400;
          throw err;
        }
      }
    }

    if (type === 'RETURN' && returnCtx) {
      const pid = String(item.product);
      const deliveredQty = returnCtx.deliveredByProduct.get(pid) || 0;
      const prevReturned = returnCtx.returnedByProduct.get(pid) || 0;
      const nextTotal = (requestedReturnByProduct.get(pid) || 0) + Number(item.quantity || 0);
      requestedReturnByProduct.set(pid, nextTotal);
      if (deliveredQty === 0) {
        const err = new Error(`Product "${product?.name || pid}" was not part of the original delivery`);
        err.statusCode = 400;
        throw err;
      }
      if (prevReturned + nextTotal > deliveredQty) {
        const err = new Error(
          `Cannot return ${nextTotal} unit(s) of "${product?.name || pid}". Only ${Math.max(0, deliveredQty - prevReturned)} returnable unit(s) remain from delivery`
        );
        err.statusCode = 400;
        throw err;
      }
    }

    if (!cleanSerials || cleanSerials.length === 0) continue;
    const norms = cleanSerials.map((s) => s.toUpperCase());

    if (type === 'RECEIPT') {
      const duplicates = await SerialUnit.find({
        company: companyId,
        serialNumberNormalized: { $in: norms },
      }).select('serialNumber').lean();
      if (duplicates.length > 0) {
        const err = new Error(
          `Duplicate serial number(s) already exist in company inventory: ${duplicates.map((d) => d.serialNumber).join(', ')}`
        );
        err.statusCode = 409;
        throw err;
      }
    } else if (type === 'DELIVERY' || type === 'TRANSFER') {
      const available = await SerialUnit.find({
        company: companyId,
        product: item.product,
        serialNumberNormalized: { $in: norms },
        status: 'IN_STOCK',
        currentWarehouse: sourceWarehouse,
      }).select('serialNumberNormalized').lean();
      const foundSet = new Set(available.map((a) => a.serialNumberNormalized));
      const missing = cleanSerials.filter((s) => !foundSet.has(s.toUpperCase()));
      if (missing.length > 0) {
        const err = new Error(
          `Serial number(s) not available at source warehouse: ${missing.join(', ')}`
        );
        err.statusCode = 400;
        throw err;
      }
    } else if (type === 'RETURN' && returnCtx) {
      const deliveredSet = returnCtx.deliveredSerialsByProduct.get(String(item.product)) || new Set();
      const wrongSerials = cleanSerials.filter((s) => !deliveredSet.has(s.toUpperCase()));
      if (wrongSerials.length > 0) {
        const err = new Error(
          `Serial number(s) were not part of the original delivery: ${wrongSerials.join(', ')}`
        );
        err.statusCode = 400;
        throw err;
      }
      const eligible = await SerialUnit.find({
        company: companyId,
        product: item.product,
        serialNumberNormalized: { $in: norms },
        status: 'DELIVERED',
        lastDeliveryOperation: returnCtx.originalDelivery._id,
      }).select('serialNumberNormalized').lean();
      const eligibleSet = new Set(eligible.map((e) => e.serialNumberNormalized));
      const ineligible = cleanSerials.filter((s) => !eligibleSet.has(s.toUpperCase()));
      if (ineligible.length > 0) {
        const err = new Error(
          `Serial number(s) cannot be returned (already returned or not currently delivered on this order): ${ineligible.join(', ')}`
        );
        err.statusCode = 409;
        throw err;
      }
    }
  }
};

// --- FIFO LAYER HELPERS ---
const _consumeFIFO = async (product, warehouse, quantityToConsume, session, company = null) => {
  let remaining = quantityToConsume;
  let totalCost = 0;
  const layerQuery = {
    product,
    warehouse,
    remainingQuantity: { $gt: 0 }
  };
  if (company) layerQuery.company = company;

  const layers = await StockLayer.find(layerQuery).sort({ receivedAt: 1 }).session(session);

  for (const layer of layers) {
    if (remaining <= 0) break;
    const available = layer.remainingQuantity;
    let taken = 0;
    if (available <= remaining) {
      taken = available;
      layer.remainingQuantity = 0;
      remaining -= available;
    } else {
      taken = remaining;
      layer.remainingQuantity -= remaining;
      remaining = 0;
    }
    totalCost += taken * (Number(layer.unitCost) || 0);
    await layer.save({ session });
  }

  return {
    totalCost,
    unitCost: quantityToConsume > 0 ? totalCost / quantityToConsume : 0,
  };
};

const _transferFIFO = async (product, sourceWarehouse, destWarehouse, quantityToTransfer, operation, session) => {
  let remaining = quantityToTransfer;
  const layerQuery = {
    product,
    warehouse: sourceWarehouse,
    remainingQuantity: { $gt: 0 }
  };
  if (operation.company) layerQuery.company = operation.company;

  const layers = await StockLayer.find(layerQuery).sort({ receivedAt: 1 }).session(session);

  for (const layer of layers) {
    if (remaining <= 0) break;
    const available = layer.remainingQuantity;
    let taken = 0;

    if (available <= remaining) {
      taken = available;
      layer.remainingQuantity = 0;
      remaining -= available;
    } else {
      taken = remaining;
      layer.remainingQuantity -= remaining;
      remaining = 0;
    }
    await layer.save({ session });

    if (taken > 0) {
      const destLayer = new StockLayer({
        company: operation.company || layer.company,
        owner: operation.owner || layer.owner,
        product,
        warehouse: destWarehouse,
        operation: operation._id,
        originalQuantity: taken,
        remainingQuantity: taken,
        unitCost: layer.unitCost,
        receivedAt: layer.receivedAt // Preserve original FIFO aging
      });
      await destLayer.save({ session });
    }
  }
};

/**
 * Validates and posts an inventory operation atomically.
 * Accepts optional options.session so linked workflows (reservations, audits, invoices)
 * execute inside a single shared MongoDB transaction.
 */
const validateOperation = async (operationId, userId, userRole = null, options = {}) => {
  const { session: externalSession = null } = options;

  const validatedOp = await runWithTransaction(async (session) => {
    const canApprove = userRole === 'COMPANY_ADMIN' || userRole === 'ADMIN' || userRole === 'MANAGER';
    const allowedApprovalStatuses = canApprove
      ? ['NOT_REQUIRED', 'APPROVED', 'PENDING']
      : ['NOT_REQUIRED', 'APPROVED'];

    const validatedAt = new Date();
    const updateSet = {
      status: 'VALIDATED',
      validatedAt
    };

    // Atomically claim the DRAFT operation so concurrent confirmations cannot double-post
    const operation = await Operation.findOneAndUpdate(
      {
        _id: operationId,
        status: 'DRAFT',
        approvalStatus: { $in: allowedApprovalStatuses }
      },
      { $set: updateSet },
      { new: true, session }
    );

    if (!operation) {
      const existing = await Operation.findById(operationId).session(session);
      if (!existing) {
        const err = new Error('Operation not found');
        err.statusCode = 404;
        throw err;
      }
      if (existing.status === 'VALIDATED') {
        throw new Error('Operation is already validated');
      }
      if (existing.status === 'CANCELLED' || existing.approvalStatus === 'REJECTED') {
        throw new Error('Cannot validate a cancelled or rejected operation');
      }
      if (existing.approvalStatus === 'PENDING' && !canApprove) {
        const err = new Error('Transfer requires Company Admin or Manager approval before validation');
        err.statusCode = 403;
        throw err;
      }
      throw new Error('Operation cannot be validated in its current state');
    }

    if (operation.approvalStatus === 'PENDING' && canApprove) {
      operation.approvalStatus = 'APPROVED';
      operation.approvedBy = userId;
      await operation.save({ session });
    }

    const { type, items, sourceWarehouse, destinationWarehouse } = operation;
    const opCompany = operation.company;
    const opOwner = operation.owner || userId;

    const productIds = [...new Set(items.map((i) => String(i.product)))];
    const products = await Product.find({ _id: { $in: productIds } }).session(session);
    const productMap = new Map(products.map((p) => [String(p._id), p]));

    let returnCtx = null;
    if (type === 'RETURN') {
      if (!destinationWarehouse) {
        throw new Error('Destination warehouse is required for customer return');
      }
      returnCtx = await _loadReturnContext(operation, opCompany, session);
    }

    let poDoc = null;
    if (type === 'RECEIPT' && operation.purchaseOrder) {
      poDoc = await _loadPurchaseOrderContext(
        operation.purchaseOrder,
        opCompany,
        destinationWarehouse,
        items,
        session
      );
    }

    const seenAcrossOperation = new Set();
    const returnedQtyInThisOp = new Map();
    const returnedLotQtyInThisOp = new Map();
    let receiptLayerSeq = 0;
    let operationItemsModified = false;

    for (const item of items) {
      const product = productMap.get(String(item.product));
      const trackingMode = getEffectiveTrackingMode(product);
      const cleanSerials = _normalizeSerialList(item, product, type, seenAcrossOperation);
      const isSerial = Boolean(cleanSerials);
      const norms = cleanSerials ? cleanSerials.map((s) => s.toUpperCase()) : [];
      const cleanLots = _normalizeLotAllocations(item, product, type);
      const isLotBatch = trackingMode === 'LOT_BATCH';

      if (type === 'RECEIPT') {
        if (item.quantity <= 0) {
          throw new Error('Receipt item quantity must be greater than zero');
        }
        if (isSerial) {
          const duplicates = await SerialUnit.find({
            company: opCompany,
            serialNumberNormalized: { $in: norms },
          }).select('serialNumber').session(session);
          if (duplicates.length > 0) {
            const err = new Error(
              `Duplicate serial number(s) already exist in company inventory: ${duplicates.map((d) => d.serialNumber).join(', ')}`
            );
            err.statusCode = 409;
            throw err;
          }

          await SerialUnit.insertMany(
            cleanSerials.map((sn) => ({
              company: opCompany,
              owner: opOwner,
              product: item.product,
              serialNumber: sn,
              serialNumberNormalized: sn.toUpperCase(),
              status: 'IN_STOCK',
              currentWarehouse: destinationWarehouse,
              unitCost: item.unitCost || 0,
              receivedAt: validatedAt,
              lastOperation: operation._id,
              history: [{
                operation: operation._id,
                operationType: 'RECEIPT',
                action: 'RECEIVED',
                toWarehouse: destinationWarehouse,
                performedBy: userId,
                timestamp: validatedAt,
              }],
            })),
            { session }
          );
        }

        const receiptLayersToCreate = [];
        if (isLotBatch && cleanLots) {
          for (const alloc of cleanLots) {
            const allocTimestamp = new Date(validatedAt.getTime() + receiptLayerSeq++);
            const norm = alloc.lotNumber.toUpperCase();
            const existingOtherLot = await StockLot.findOne({
              company: opCompany,
              product: item.product,
              lotNumberNormalized: norm,
            }).select('lotNumber expiryDate').session(session);

            if (existingOtherLot && !_sameCalendarDate(existingOtherLot.expiryDate, alloc.expiryDate)) {
              const err = new Error(
                `Lot "${alloc.lotNumber}" already exists with expiry ${existingOtherLot.expiryDate?.toISOString().slice(0, 10) || 'none'}`
              );
              err.statusCode = 400;
              throw err;
            }

            let lotDoc = await StockLot.findOne({
              company: opCompany,
              product: item.product,
              warehouse: destinationWarehouse,
              lotNumberNormalized: norm,
            }).session(session);

            if (!lotDoc) {
              lotDoc = new StockLot({
                company: opCompany,
                owner: opOwner,
                product: item.product,
                warehouse: destinationWarehouse,
                lotNumber: alloc.lotNumber,
                lotNumberNormalized: norm,
                expiryDate: alloc.expiryDate,
                quantity: alloc.quantity,
                receivedAt: allocTimestamp,
                lastOperation: operation._id,
                history: [],
              });
            } else {
              lotDoc.quantity += alloc.quantity;
              lotDoc.lastOperation = operation._id;
            }
            lotDoc.history.push({
              operation: operation._id,
              operationType: 'RECEIPT',
              action: 'RECEIVED',
              quantity: alloc.quantity,
              toWarehouse: destinationWarehouse,
              performedBy: userId,
              timestamp: allocTimestamp,
            });
            await lotDoc.save({ session });

            receiptLayersToCreate.push({
              quantity: alloc.quantity,
              receivedAt: allocTimestamp,
            });
          }
          item.lotAllocations = cleanLots;
          operationItemsModified = true;
        } else {
          receiptLayersToCreate.push({
            quantity: item.quantity,
            receivedAt: new Date(validatedAt.getTime() + receiptLayerSeq++),
          });
        }

        const { previousQuantity, newQuantity } = await _updateStock(
          item.product,
          destinationWarehouse,
          item.quantity,
          session,
          opCompany,
          opOwner
        );

        let matchedPoLine = null;
        if (poDoc) {
          matchedPoLine = _resolvePurchaseOrderLine(poDoc, item);
          const outstanding = Math.max(
            0,
            matchedPoLine.orderedQuantity - matchedPoLine.receivedQuantity - (matchedPoLine.cancelledQuantity || 0)
          );
          if (item.quantity > outstanding) {
            const err = new Error(
              `Cannot receive ${item.quantity} unit(s) for PO ${poDoc.poNumber}; only ${outstanding} outstanding unit(s) remain`
            );
            err.statusCode = 409;
            throw err;
          }
          matchedPoLine.receivedQuantity += Number(item.quantity);
          if (!item.purchaseOrderItemId || String(item.purchaseOrderItemId) !== String(matchedPoLine._id)) {
            item.purchaseOrderItemId = matchedPoLine._id;
            operationItemsModified = true;
          }
          if ((!item.unitCost || item.unitCost <= 0) && matchedPoLine.unitCost > 0) {
            item.unitCost = matchedPoLine.unitCost;
            operationItemsModified = true;
          }
        }

        const effectiveUnitCost = item.unitCost || matchedPoLine?.unitCost || 0;

        for (const layerSpec of receiptLayersToCreate) {
          const newLayer = new StockLayer({
            company: opCompany,
            owner: opOwner,
            product: item.product,
            warehouse: destinationWarehouse,
            operation: operation._id,
            originalQuantity: layerSpec.quantity,
            remainingQuantity: layerSpec.quantity,
            unitCost: effectiveUnitCost,
            receivedAt: layerSpec.receivedAt,
          });
          await newLayer.save({ session });
        }

        await _createLedgerEntry({
          company: opCompany,
          owner: opOwner,
          operation: operation._id,
          purchaseOrder: poDoc ? poDoc._id : null,
          purchaseOrderItemId: item.purchaseOrderItemId || null,
          operationType: type,
          product: item.product,
          warehouse: destinationWarehouse,
          quantityChange: item.quantity,
          previousQuantity,
          newQuantity,
          serialNumbers: cleanSerials || [],
          lotAllocations: isLotBatch ? cleanLots : [],
          user: userId
        }, session);
      } else if (type === 'DELIVERY') {
        if (item.quantity <= 0) {
          throw new Error('Delivery item quantity must be greater than zero');
        }
        const { previousQuantity, newQuantity } = await _updateStock(
          item.product,
          sourceWarehouse,
          -item.quantity,
          session,
          opCompany,
          opOwner,
          { checkAvailable: true }
        );

        if (isSerial) {
          const units = await SerialUnit.find({
            company: opCompany,
            product: item.product,
            serialNumberNormalized: { $in: norms },
            status: 'IN_STOCK',
            currentWarehouse: sourceWarehouse,
          }).session(session);
          const foundSet = new Set(units.map((u) => u.serialNumberNormalized));
          const missing = cleanSerials.filter((sn) => !foundSet.has(sn.toUpperCase()));
          if (missing.length > 0) {
            throw new Error(`Unavailable serial number(s) at source warehouse: ${missing.join(', ')}`);
          }
          for (const unit of units) {
            unit.status = 'DELIVERED';
            unit.currentWarehouse = null;
            unit.lastOperation = operation._id;
            unit.lastDeliveryOperation = operation._id;
            unit.history.push({
              operation: operation._id,
              operationType: 'DELIVERY',
              action: 'DELIVERED',
              fromWarehouse: sourceWarehouse,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await unit.save({ session });
          }
        }

        let deliveredLots = [];
        if (isLotBatch) {
          let resolvedAllocs = cleanLots;
          if (!resolvedAllocs) {
            const fefo = await suggestFefoLots({
              companyId: opCompany,
              productId: item.product,
              warehouseId: sourceWarehouse,
              requestedQuantity: item.quantity,
              asOf: validatedAt,
              session,
            });
            if (fefo.shortfall > 0) {
              throw new Error(
                `Insufficient non-expired lot stock for "${product?.name || item.product}" at source warehouse`
              );
            }
            resolvedAllocs = fefo.suggestedAllocations.map((a) => ({
              lotNumber: a.lotNumber,
              expiryDate: a.expiryDate,
              quantity: a.quantity,
            }));
          }

          const lotNorms = resolvedAllocs.map((a) => a.lotNumber.toUpperCase());
          const lotDocs = await StockLot.find({
            company: opCompany,
            product: item.product,
            warehouse: sourceWarehouse,
            lotNumberNormalized: { $in: lotNorms },
          }).session(session);
          const lotMap = new Map(lotDocs.map((l) => [l.lotNumberNormalized, l]));

          deliveredLots = [];
          for (const alloc of resolvedAllocs) {
            const lotDoc = lotMap.get(alloc.lotNumber.toUpperCase());
            if (!lotDoc || lotDoc.quantity < alloc.quantity) {
              throw new Error(
                `Insufficient quantity in lot "${alloc.lotNumber}" at source warehouse (Available: ${lotDoc?.quantity || 0}, Requested: ${alloc.quantity})`
              );
            }
            if (_isLotExpired(lotDoc.expiryDate, validatedAt)) {
              throw new Error(
                `Lot "${lotDoc.lotNumber}" expired on ${new Date(lotDoc.expiryDate).toISOString().slice(0, 10)} and cannot be dispatched`
              );
            }
            lotDoc.quantity -= alloc.quantity;
            lotDoc.lastOperation = operation._id;
            lotDoc.history.push({
              operation: operation._id,
              operationType: 'DELIVERY',
              action: 'DELIVERED',
              quantity: alloc.quantity,
              fromWarehouse: sourceWarehouse,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await lotDoc.save({ session });
            deliveredLots.push({
              lotNumber: lotDoc.lotNumber,
              expiryDate: lotDoc.expiryDate,
              quantity: alloc.quantity,
            });
          }

          item.lotAllocations = deliveredLots;
          operationItemsModified = true;
        }

        // Accounting valuation strictly follows FIFO (StockLayer receivedAt ASC),
        // keeping financial valuation independent of FEFO physical lot picking.
        await _consumeFIFO(item.product, sourceWarehouse, item.quantity, session, opCompany);

        await _createLedgerEntry({
          company: opCompany,
          owner: opOwner,
          operation: operation._id,
          operationType: type,
          product: item.product,
          warehouse: sourceWarehouse,
          quantityChange: -item.quantity,
          previousQuantity,
          newQuantity,
          serialNumbers: cleanSerials || [],
          lotAllocations: deliveredLots,
          user: userId
        }, session);
      } else if (type === 'TRANSFER') {
        if (item.quantity <= 0) {
          throw new Error('Transfer item quantity must be greater than zero');
        }
        if (sourceWarehouse.toString() === destinationWarehouse.toString()) {
          throw new Error('Source and destination warehouses must be different');
        }

        const sourceUpdate = await _updateStock(
          item.product,
          sourceWarehouse,
          -item.quantity,
          session,
          opCompany,
          opOwner,
          { checkAvailable: true }
        );

        const destUpdate = await _updateStock(
          item.product,
          destinationWarehouse,
          item.quantity,
          session,
          opCompany,
          opOwner
        );

        if (isSerial) {
          const units = await SerialUnit.find({
            company: opCompany,
            product: item.product,
            serialNumberNormalized: { $in: norms },
            status: 'IN_STOCK',
            currentWarehouse: sourceWarehouse,
          }).session(session);
          const foundSet = new Set(units.map((u) => u.serialNumberNormalized));
          const missing = cleanSerials.filter((sn) => !foundSet.has(sn.toUpperCase()));
          if (missing.length > 0) {
            throw new Error(`Unavailable serial number(s) at source warehouse for transfer: ${missing.join(', ')}`);
          }
          for (const unit of units) {
            unit.currentWarehouse = destinationWarehouse;
            unit.lastOperation = operation._id;
            unit.history.push({
              operation: operation._id,
              operationType: 'TRANSFER',
              action: 'TRANSFERRED',
              fromWarehouse: sourceWarehouse,
              toWarehouse: destinationWarehouse,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await unit.save({ session });
          }
        }

        let transferredLots = [];
        if (isLotBatch) {
          let resolvedAllocs = cleanLots;
          if (!resolvedAllocs) {
            const fefo = await suggestFefoLots({
              companyId: opCompany,
              productId: item.product,
              warehouseId: sourceWarehouse,
              requestedQuantity: item.quantity,
              asOf: validatedAt,
              session,
            });
            if (fefo.shortfall > 0) {
              throw new Error(
                `Insufficient non-expired lot stock for "${product?.name || item.product}" at source warehouse for transfer`
              );
            }
            resolvedAllocs = fefo.suggestedAllocations.map((a) => ({
              lotNumber: a.lotNumber,
              expiryDate: a.expiryDate,
              quantity: a.quantity,
            }));
          }

          const lotNorms = resolvedAllocs.map((a) => a.lotNumber.toUpperCase());
          const srcLotDocs = await StockLot.find({
            company: opCompany,
            product: item.product,
            warehouse: sourceWarehouse,
            lotNumberNormalized: { $in: lotNorms },
          }).session(session);
          const srcLotMap = new Map(srcLotDocs.map((l) => [l.lotNumberNormalized, l]));

          for (const alloc of resolvedAllocs) {
            const norm = alloc.lotNumber.toUpperCase();
            const srcLot = srcLotMap.get(norm);
            if (!srcLot || srcLot.quantity < alloc.quantity) {
              throw new Error(
                `Insufficient quantity in lot "${alloc.lotNumber}" at source warehouse for transfer`
              );
            }

            srcLot.quantity -= alloc.quantity;
            srcLot.lastOperation = operation._id;
            srcLot.history.push({
              operation: operation._id,
              operationType: 'TRANSFER',
              action: 'TRANSFERRED_OUT',
              quantity: alloc.quantity,
              fromWarehouse: sourceWarehouse,
              toWarehouse: destinationWarehouse,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await srcLot.save({ session });

            let destLot = await StockLot.findOne({
              company: opCompany,
              product: item.product,
              warehouse: destinationWarehouse,
              lotNumberNormalized: norm,
            }).session(session);

            if (!destLot) {
              destLot = new StockLot({
                company: opCompany,
                owner: opOwner,
                product: item.product,
                warehouse: destinationWarehouse,
                lotNumber: srcLot.lotNumber,
                lotNumberNormalized: norm,
                expiryDate: srcLot.expiryDate,
                quantity: alloc.quantity,
                receivedAt: srcLot.receivedAt, // Preserve lot origin age & identity across warehouses
                lastOperation: operation._id,
                history: [],
              });
            } else {
              destLot.quantity += alloc.quantity;
              destLot.lastOperation = operation._id;
            }
            destLot.history.push({
              operation: operation._id,
              operationType: 'TRANSFER',
              action: 'TRANSFERRED_IN',
              quantity: alloc.quantity,
              fromWarehouse: sourceWarehouse,
              toWarehouse: destinationWarehouse,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await destLot.save({ session });

            transferredLots.push({
              lotNumber: srcLot.lotNumber,
              expiryDate: srcLot.expiryDate,
              quantity: alloc.quantity,
            });
          }

          item.lotAllocations = transferredLots;
          operationItemsModified = true;
        }

        await _transferFIFO(item.product, sourceWarehouse, destinationWarehouse, item.quantity, operation, session);

        await _createLedgerEntry({
          company: opCompany,
          owner: opOwner,
          operation: operation._id,
          operationType: type,
          product: item.product,
          warehouse: sourceWarehouse,
          quantityChange: -item.quantity,
          previousQuantity: sourceUpdate.previousQuantity,
          newQuantity: sourceUpdate.newQuantity,
          serialNumbers: cleanSerials || [],
          lotAllocations: transferredLots,
          user: userId
        }, session);

        await _createLedgerEntry({
          company: opCompany,
          owner: opOwner,
          operation: operation._id,
          operationType: type,
          product: item.product,
          warehouse: destinationWarehouse,
          quantityChange: item.quantity,
          previousQuantity: destUpdate.previousQuantity,
          newQuantity: destUpdate.newQuantity,
          serialNumbers: cleanSerials || [],
          lotAllocations: transferredLots,
          user: userId
        }, session);
      } else if (type === 'RETURN') {
        if (item.quantity <= 0) {
          throw new Error('Return item quantity must be greater than zero');
        }
        const pid = String(item.product);
        const deliveredQty = returnCtx.deliveredByProduct.get(pid) || 0;
        const prevReturned = returnCtx.returnedByProduct.get(pid) || 0;
        const nextTotal = (returnedQtyInThisOp.get(pid) || 0) + Number(item.quantity);
        returnedQtyInThisOp.set(pid, nextTotal);
        if (prevReturned + nextTotal > deliveredQty) {
          throw new Error(
            `Return quantity exceeds delivered quantity for product ${product?.name || pid} (Remaining returnable: ${Math.max(0, deliveredQty - prevReturned)})`
          );
        }

        const disposition = item.disposition || operation.returnDisposition || 'SELLABLE';
        if (disposition !== 'SELLABLE' && disposition !== 'INSPECTION') {
          throw new Error(`Invalid return disposition '${disposition}'`);
        }

        if (isSerial) {
          const deliveredSet = returnCtx.deliveredSerialsByProduct.get(pid) || new Set();
          const notDeliveredHere = cleanSerials.filter((sn) => !deliveredSet.has(sn.toUpperCase()));
          if (notDeliveredHere.length > 0) {
            throw new Error(`Serial number(s) were not delivered on the linked delivery: ${notDeliveredHere.join(', ')}`);
          }
          const units = await SerialUnit.find({
            company: opCompany,
            product: item.product,
            serialNumberNormalized: { $in: norms },
            status: 'DELIVERED',
            lastDeliveryOperation: returnCtx.originalDelivery._id,
          }).session(session);
          const foundSet = new Set(units.map((u) => u.serialNumberNormalized));
          const ineligible = cleanSerials.filter((sn) => !foundSet.has(sn.toUpperCase()));
          if (ineligible.length > 0) {
            const err = new Error(`Serial number(s) are not eligible for return: ${ineligible.join(', ')}`);
            err.statusCode = 409;
            throw err;
          }
          for (const unit of units) {
            unit.status = disposition === 'INSPECTION' ? 'IN_INSPECTION' : 'IN_STOCK';
            unit.currentWarehouse = destinationWarehouse;
            unit.lastOperation = operation._id;
            unit.lastDeliveryOperation = null;
            unit.history.push({
              operation: operation._id,
              operationType: 'RETURN',
              action: disposition === 'INSPECTION' ? 'RETURNED_INSPECTION' : 'RETURNED_SELLABLE',
              toWarehouse: destinationWarehouse,
              disposition,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await unit.save({ session });
          }
        }

        let returnedLots = [];
        if (isLotBatch) {
          let resolvedAllocs = cleanLots;
          const prodDeliveredLots = returnCtx.deliveredLotsByProduct.get(pid);
          if (!resolvedAllocs) {
            if (prodDeliveredLots && prodDeliveredLots.size === 1) {
              const onlyLot = [...prodDeliveredLots.values()][0];
              resolvedAllocs = [{ lotNumber: onlyLot.lotNumber, expiryDate: onlyLot.expiryDate, quantity: item.quantity }];
            } else {
              throw new Error(`Lot number(s) must be specified when returning "${product?.name || pid}"`);
            }
          }

          for (const alloc of resolvedAllocs) {
            const norm = alloc.lotNumber.toUpperCase();
            const key = `${pid}::${norm}`;
            const delivLotQty = returnCtx.deliveredLotsByKey.get(key) || 0;
            const prevLotRet = returnCtx.returnedLotsByKey.get(key) || 0;
            const thisOpLotRet = (returnedLotQtyInThisOp.get(key) || 0) + alloc.quantity;
            returnedLotQtyInThisOp.set(key, thisOpLotRet);
            if (delivLotQty === 0) {
              throw new Error(`Lot "${alloc.lotNumber}" was not delivered on the linked delivery`);
            }
            if (prevLotRet + thisOpLotRet > delivLotQty) {
              throw new Error(
                `Return quantity for lot "${alloc.lotNumber}" exceeds remaining returnable quantity (${Math.max(0, delivLotQty - prevLotRet)})`
              );
            }

            const origMeta = returnCtx.deliveredLotMetaByKey.get(key);
            let lotDoc = await StockLot.findOne({
              company: opCompany,
              product: item.product,
              warehouse: destinationWarehouse,
              lotNumberNormalized: norm,
            }).session(session);

            const resolvedExpiry = origMeta?.expiryDate || alloc.expiryDate || lotDoc?.expiryDate || null;
            if (!lotDoc) {
              lotDoc = new StockLot({
                company: opCompany,
                owner: opOwner,
                product: item.product,
                warehouse: destinationWarehouse,
                lotNumber: origMeta?.lotNumber || alloc.lotNumber,
                lotNumberNormalized: norm,
                expiryDate: resolvedExpiry,
                quantity: disposition === 'SELLABLE' ? alloc.quantity : 0,
                inspectionQuantity: disposition === 'INSPECTION' ? alloc.quantity : 0,
                receivedAt: validatedAt,
                lastOperation: operation._id,
                history: [],
              });
            } else {
              if (disposition === 'SELLABLE') {
                lotDoc.quantity += alloc.quantity;
              } else {
                lotDoc.inspectionQuantity = (lotDoc.inspectionQuantity || 0) + alloc.quantity;
              }
              lotDoc.lastOperation = operation._id;
            }
            lotDoc.history.push({
              operation: operation._id,
              operationType: 'RETURN',
              action: disposition === 'INSPECTION' ? 'RETURNED_INSPECTION' : 'RETURNED_SELLABLE',
              quantity: alloc.quantity,
              toWarehouse: destinationWarehouse,
              disposition,
              performedBy: userId,
              timestamp: validatedAt,
            });
            await lotDoc.save({ session });

            returnedLots.push({
              lotNumber: lotDoc.lotNumber,
              expiryDate: lotDoc.expiryDate,
              quantity: alloc.quantity,
            });
          }

          item.lotAllocations = returnedLots;
          operationItemsModified = true;
        }

        if (disposition === 'SELLABLE') {
          const { previousQuantity, newQuantity } = await _updateStock(
            item.product,
            destinationWarehouse,
            item.quantity,
            session,
            opCompany,
            opOwner
          );

          const layerCost = item.unitCost || returnCtx.unitCostByProduct.get(pid) || product?.costPrice || 0;
          const returnLayer = new StockLayer({
            company: opCompany,
            owner: opOwner,
            product: item.product,
            warehouse: destinationWarehouse,
            operation: operation._id,
            originalQuantity: item.quantity,
            remainingQuantity: item.quantity,
            unitCost: layerCost,
            receivedAt: validatedAt,
          });
          await returnLayer.save({ session });

          await _createLedgerEntry({
            company: opCompany,
            owner: opOwner,
            operation: operation._id,
            operationType: 'RETURN',
            product: item.product,
            warehouse: destinationWarehouse,
            quantityChange: item.quantity,
            previousQuantity,
            newQuantity,
            disposition: 'SELLABLE',
            serialNumbers: cleanSerials || [],
            lotAllocations: returnedLots,
            user: userId,
          }, session);
        } else {
          const { sellableQuantity } = await _adjustInspectionStock(
            item.product,
            destinationWarehouse,
            item.quantity,
            session,
            opCompany,
            opOwner
          );

          await _createLedgerEntry({
            company: opCompany,
            owner: opOwner,
            operation: operation._id,
            operationType: 'RETURN',
            product: item.product,
            warehouse: destinationWarehouse,
            quantityChange: 0,
            previousQuantity: sellableQuantity,
            newQuantity: sellableQuantity,
            inspectionDelta: item.quantity,
            disposition: 'INSPECTION',
            serialNumbers: cleanSerials || [],
            lotAllocations: returnedLots,
            user: userId,
          }, session);
        }
      } else if (type === 'ADJUSTMENT') {
        const stockQuery = { product: item.product, warehouse: destinationWarehouse };
        if (opCompany) stockQuery.company = opCompany;

        const stock = await Stock.findOne(stockQuery).session(session);
        const currentQty = stock ? stock.quantity : 0;
        const delta = item.quantity - currentQty;

        if ((isSerial || isLotBatch) && delta !== 0) {
          throw new Error(
            `${isSerial ? 'Serial' : 'Lot/batch'}-tracked product "${product?.name || item.product}" cannot change quantity via bulk adjustment. Use Receipt, Delivery, Transfer, or Return.`
          );
        }

        const { previousQuantity, newQuantity } = await _updateStock(
          item.product,
          destinationWarehouse,
          delta,
          session,
          opCompany,
          opOwner
        );

        if (delta > 0) {
          const newLayer = new StockLayer({
            company: opCompany,
            owner: opOwner,
            product: item.product,
            warehouse: destinationWarehouse,
            operation: operation._id,
            originalQuantity: delta,
            remainingQuantity: delta,
            unitCost: item.unitCost || 0,
            receivedAt: new Date()
          });
          await newLayer.save({ session });
        } else if (delta < 0) {
          await _consumeFIFO(item.product, destinationWarehouse, Math.abs(delta), session, opCompany);
        }

        if (delta !== 0) {
          await _createLedgerEntry({
            company: opCompany,
            owner: opOwner,
            operation: operation._id,
            operationType: type,
            product: item.product,
            warehouse: destinationWarehouse,
            quantityChange: delta,
            previousQuantity,
            newQuantity,
            user: userId
          }, session);
        }
      }
    }

    if (poDoc) {
      const alreadyLinked = (poDoc.linkedOperations || []).some((id) => String(id) === String(operation._id));
      if (!alreadyLinked) {
        poDoc.linkedOperations.push(operation._id);
      }
      const allDone = poDoc.items.every(
        (line) => Math.max(0, line.orderedQuantity - line.receivedQuantity - (line.cancelledQuantity || 0)) <= 0
      );
      poDoc.status = allDone ? 'COMPLETED' : 'PARTIALLY_RECEIVED';
      if (allDone) {
        poDoc.completedAt = validatedAt;
      }
      await poDoc.save({ session });
    }

    if (operationItemsModified) {
      await operation.save({ session });
    }

    return operation;
  }, { session: externalSession });

  // Invalidate cache after commit (or immediately if running in caller's session)
  try {
    if (validatedOp?.company) {
      intelligenceCache.invalidateCompany(validatedOp.company);
    } else {
      intelligenceCache.invalidate();
    }
  } catch (e) {}

  return validatedOp;
};

/**
 * Reusable transaction-safe stock consumption helper for Production Runs & Service Jobs.
 * Enforces ATP availability (onHand - reserved), SERIAL availability, FEFO/explicit LOT_BATCH rules,
 * FIFO cost layer consumption, and immutable StockLedger writing.
 */
const consumeTrackedItemInSession = async ({
  company,
  owner,
  userId,
  warehouseId,
  productDoc,
  quantity,
  serialNumbers = [],
  lotAllocations = [],
  operationId = null,
  operationType,
  action,
  nextSerialStatus = 'CONSUMED',
  consumedByProductionRun = null,
  issuedToServiceJob = null,
  ledgerRefs = {},
  note = '',
  timestamp = new Date(),
  seenAcrossOperation = new Set(),
  session,
}) => {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error(`Quantity must be positive for product "${productDoc?.name || productDoc?._id}"`);
    err.statusCode = 400;
    throw err;
  }

  const itemSpec = {
    product: productDoc._id,
    quantity: qty,
    serialNumbers,
    lotAllocations,
  };

  const trackingMode = getEffectiveTrackingMode(productDoc);
  const cleanSerials = _normalizeSerialList(itemSpec, productDoc, 'DELIVERY', seenAcrossOperation);
  const isSerial = Boolean(cleanSerials);
  const cleanLots = _normalizeLotAllocations(itemSpec, productDoc, 'DELIVERY');
  const isLotBatch = trackingMode === 'LOT_BATCH';

  let stockUpdate;
  try {
    stockUpdate = await _updateStock(
      productDoc._id,
      warehouseId,
      -qty,
      session,
      company,
      owner,
      { checkAvailable: true }
    );
  } catch (stockErr) {
    stockErr.statusCode = stockErr.statusCode || 400;
    throw stockErr;
  }

  if (isSerial) {
    const norms = cleanSerials.map((s) => s.toUpperCase());
    const units = await SerialUnit.find({
      company,
      product: productDoc._id,
      serialNumberNormalized: { $in: norms },
      status: 'IN_STOCK',
      currentWarehouse: warehouseId,
    }).session(session);
    const foundSet = new Set(units.map((u) => u.serialNumberNormalized));
    const missing = cleanSerials.filter((sn) => !foundSet.has(sn.toUpperCase()));
    if (missing.length > 0) {
      const err = new Error(
        `Unavailable serial number(s) at warehouse for "${productDoc.name}": ${missing.join(', ')}`
      );
      err.statusCode = 400;
      throw err;
    }

    for (const unit of units) {
      unit.status = nextSerialStatus;
      unit.currentWarehouse = null;
      unit.lastOperation = operationId || null;
      if (consumedByProductionRun) unit.consumedByProductionRun = consumedByProductionRun;
      if (issuedToServiceJob) unit.issuedToServiceJob = issuedToServiceJob;
      unit.history.push({
        operation: operationId || null,
        operationType,
        action,
        fromWarehouse: warehouseId,
        performedBy: userId,
        note,
        timestamp,
      });
      await unit.save({ session });
    }
  }

  let consumedLots = [];
  if (isLotBatch) {
    let resolvedAllocs = cleanLots;
    if (!resolvedAllocs) {
      const fefo = await suggestFefoLots({
        companyId: company,
        productId: productDoc._id,
        warehouseId,
        requestedQuantity: qty,
        asOf: timestamp,
        session,
      });
      if (fefo.shortfall > 0) {
        const err = new Error(
          `Insufficient non-expired lot stock for "${productDoc?.name || productDoc._id}" at warehouse`
        );
        err.statusCode = 400;
        throw err;
      }
      resolvedAllocs = fefo.suggestedAllocations.map((a) => ({
        lotNumber: a.lotNumber,
        expiryDate: a.expiryDate,
        quantity: a.quantity,
      }));
    }

    const lotNorms = resolvedAllocs.map((a) => a.lotNumber.toUpperCase());
    const lotDocs = await StockLot.find({
      company,
      product: productDoc._id,
      warehouse: warehouseId,
      lotNumberNormalized: { $in: lotNorms },
    }).session(session);
    const lotMap = new Map(lotDocs.map((l) => [l.lotNumberNormalized, l]));

    consumedLots = [];
    for (const alloc of resolvedAllocs) {
      const lotDoc = lotMap.get(alloc.lotNumber.toUpperCase());
      if (!lotDoc || lotDoc.quantity < alloc.quantity) {
        const err = new Error(
          `Insufficient quantity in lot "${alloc.lotNumber}" for "${productDoc.name}" (Available: ${lotDoc?.quantity || 0}, Requested: ${alloc.quantity})`
        );
        err.statusCode = 400;
        throw err;
      }
      if (_isLotExpired(lotDoc.expiryDate, timestamp)) {
        const err = new Error(
          `Lot "${lotDoc.lotNumber}" expired on ${new Date(lotDoc.expiryDate).toISOString().slice(0, 10)} and cannot be consumed`
        );
        err.statusCode = 400;
        throw err;
      }
      lotDoc.quantity -= alloc.quantity;
      lotDoc.lastOperation = operationId || null;
      lotDoc.history.push({
        operation: operationId || null,
        operationType,
        action,
        quantity: alloc.quantity,
        fromWarehouse: warehouseId,
        performedBy: userId,
        note,
        timestamp,
      });
      await lotDoc.save({ session });
      consumedLots.push({
        lotNumber: lotDoc.lotNumber,
        expiryDate: lotDoc.expiryDate,
        quantity: alloc.quantity,
      });
    }
  }

  const fifoResult = await _consumeFIFO(productDoc._id, warehouseId, qty, session, company);

  await _createLedgerEntry({
    company,
    owner: owner || userId,
    operation: operationId || null,
    operationType,
    product: productDoc._id,
    warehouse: warehouseId,
    quantityChange: -qty,
    previousQuantity: stockUpdate.previousQuantity,
    newQuantity: stockUpdate.newQuantity,
    serialNumbers: cleanSerials || [],
    lotAllocations: consumedLots,
    user: userId,
    notes: note || '',
    ...ledgerRefs,
  }, session);

  return {
    previousQuantity: stockUpdate.previousQuantity,
    newQuantity: stockUpdate.newQuantity,
    totalCost: fifoResult.totalCost,
    unitCost: fifoResult.unitCost,
    serialNumbers: cleanSerials || [],
    lotAllocations: consumedLots,
  };
};

/**
 * Reusable transaction-safe stock receipt helper for Production Output & Service Returns.
 */
const receiveTrackedItemInSession = async ({
  company,
  owner,
  userId,
  warehouseId,
  productDoc,
  quantity,
  unitCost = 0,
  serialNumbers = [],
  lotAllocations = [],
  lotNumber = null,
  expiryDate = null,
  operationId = null,
  operationType,
  action,
  reactivateServiceJobId = null,
  ledgerRefs = {},
  note = '',
  timestamp = new Date(),
  seenAcrossOperation = new Set(),
  session,
}) => {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error(`Quantity must be positive for product "${productDoc?.name || productDoc?._id}"`);
    err.statusCode = 400;
    throw err;
  }

  const itemSpec = {
    product: productDoc._id,
    quantity: qty,
    serialNumbers,
    lotAllocations,
    lotNumber,
    expiryDate,
  };

  const trackingMode = getEffectiveTrackingMode(productDoc);
  const cleanSerials = _normalizeSerialList(itemSpec, productDoc, 'RECEIPT', seenAcrossOperation);
  const isSerial = Boolean(cleanSerials);
  const cleanLots = _normalizeLotAllocations(itemSpec, productDoc, 'RECEIPT');
  const isLotBatch = trackingMode === 'LOT_BATCH';

  if (isSerial) {
    const norms = cleanSerials.map((s) => s.toUpperCase());
    if (reactivateServiceJobId) {
      const issuedUnits = await SerialUnit.find({
        company,
        product: productDoc._id,
        serialNumberNormalized: { $in: norms },
        status: 'ISSUED',
        issuedToServiceJob: reactivateServiceJobId,
      }).session(session);
      const foundSet = new Set(issuedUnits.map((u) => u.serialNumberNormalized));
      const invalid = cleanSerials.filter((sn) => !foundSet.has(sn.toUpperCase()));
      if (invalid.length > 0) {
        const err = new Error(
          `Serial number(s) are not currently issued on this service job: ${invalid.join(', ')}`
        );
        err.statusCode = 400;
        throw err;
      }
      for (const unit of issuedUnits) {
        unit.status = 'IN_STOCK';
        unit.currentWarehouse = warehouseId;
        unit.issuedToServiceJob = null;
        unit.lastOperation = operationId || null;
        unit.history.push({
          operation: operationId || null,
          operationType,
          action,
          toWarehouse: warehouseId,
          performedBy: userId,
          note,
          timestamp,
        });
        await unit.save({ session });
      }
    } else {
      const duplicates = await SerialUnit.find({
        company,
        serialNumberNormalized: { $in: norms },
      }).select('serialNumber').session(session);
      if (duplicates.length > 0) {
        const err = new Error(
          `Duplicate serial number(s) already exist in company inventory: ${duplicates.map((d) => d.serialNumber).join(', ')}`
        );
        err.statusCode = 409;
        throw err;
      }

      await SerialUnit.insertMany(
        cleanSerials.map((sn) => ({
          company,
          owner: owner || userId,
          product: productDoc._id,
          serialNumber: sn,
          serialNumberNormalized: sn.toUpperCase(),
          status: 'IN_STOCK',
          currentWarehouse: warehouseId,
          unitCost: Number(unitCost) || 0,
          receivedAt: timestamp,
          lastOperation: operationId || null,
          history: [{
            operation: operationId || null,
            operationType,
            action,
            toWarehouse: warehouseId,
            performedBy: userId,
            note,
            timestamp,
          }],
        })),
        { session }
      );
    }
  }

  const layersToCreate = [];
  if (isLotBatch && cleanLots) {
    let seq = 0;
    for (const alloc of cleanLots) {
      const allocTs = new Date(timestamp.getTime() + seq++);
      const norm = alloc.lotNumber.toUpperCase();
      const existingOther = await StockLot.findOne({
        company,
        product: productDoc._id,
        lotNumberNormalized: norm,
      }).select('lotNumber expiryDate').session(session);

      if (existingOther && !_sameCalendarDate(existingOther.expiryDate, alloc.expiryDate)) {
        const err = new Error(
          `Lot "${alloc.lotNumber}" already exists with expiry ${existingOther.expiryDate?.toISOString().slice(0, 10) || 'none'}`
        );
        err.statusCode = 400;
        throw err;
      }

      let lotDoc = await StockLot.findOne({
        company,
        product: productDoc._id,
        warehouse: warehouseId,
        lotNumberNormalized: norm,
      }).session(session);

      if (!lotDoc) {
        lotDoc = new StockLot({
          company,
          owner: owner || userId,
          product: productDoc._id,
          warehouse: warehouseId,
          lotNumber: alloc.lotNumber,
          lotNumberNormalized: norm,
          expiryDate: alloc.expiryDate,
          quantity: alloc.quantity,
          receivedAt: allocTs,
          lastOperation: operationId || null,
          history: [],
        });
      } else {
        lotDoc.quantity += alloc.quantity;
        lotDoc.lastOperation = operationId || null;
      }
      lotDoc.history.push({
        operation: operationId || null,
        operationType,
        action,
        quantity: alloc.quantity,
        toWarehouse: warehouseId,
        performedBy: userId,
        note,
        timestamp: allocTs,
      });
      await lotDoc.save({ session });

      layersToCreate.push({ quantity: alloc.quantity, receivedAt: allocTs });
    }
  } else {
    layersToCreate.push({ quantity: qty, receivedAt: timestamp });
  }

  const stockUpdate = await _updateStock(
    productDoc._id,
    warehouseId,
    qty,
    session,
    company,
    owner
  );

  for (const layerSpec of layersToCreate) {
    const layer = new StockLayer({
      company,
      owner: owner || userId,
      product: productDoc._id,
      warehouse: warehouseId,
      operation: operationId || null,
      originalQuantity: layerSpec.quantity,
      remainingQuantity: layerSpec.quantity,
      unitCost: Number(unitCost) || 0,
      receivedAt: layerSpec.receivedAt,
    });
    await layer.save({ session });
  }

  await _createLedgerEntry({
    company,
    owner: owner || userId,
    operation: operationId || null,
    operationType,
    product: productDoc._id,
    warehouse: warehouseId,
    quantityChange: qty,
    previousQuantity: stockUpdate.previousQuantity,
    newQuantity: stockUpdate.newQuantity,
    serialNumbers: cleanSerials || [],
    lotAllocations: isLotBatch && cleanLots ? cleanLots : [],
    user: userId,
    notes: note || '',
    ...ledgerRefs,
  }, session);

  return {
    previousQuantity: stockUpdate.previousQuantity,
    newQuantity: stockUpdate.newQuantity,
    serialNumbers: cleanSerials || [],
    lotAllocations: isLotBatch && cleanLots ? cleanLots : [],
  };
};

module.exports = {
  supportsTransactions,
  runWithTransaction,
  validateOperation,
  validateOperationDraftInput,
  suggestFefoLots,
  consumeTrackedItemInSession,
  receiveTrackedItemInSession,
  _updateStock,
  _consumeFIFO
};
