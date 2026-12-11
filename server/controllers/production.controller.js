const asyncHandler = require('express-async-handler');
const BillOfMaterial = require('../models/BillOfMaterial');
const ProductionRun = require('../models/ProductionRun');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const SerialUnit = require('../models/SerialUnit');
const StockLot = require('../models/StockLot');
const intelligenceCache = require('../services/intelligenceCache.service');
const {
  runWithTransaction,
  consumeTrackedItemInSession,
  receiveTrackedItemInSession,
} = require('../services/inventory.service');
const { assertWarehouseAccess, getWarehouseScope } = require('../middleware/auth.middleware');

const generateBomCode = async (companyId) => {
  const existing = await BillOfMaterial.find({ company: companyId })
    .select('code')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  let maxSeq = existing.length;
  for (const row of existing) {
    const m = /^BOM-(\d+)$/i.exec(row.code || '');
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  return `BOM-${String(maxSeq + 1).padStart(4, '0')}`;
};

const generateRunNumber = async (companyId) => {
  const year = new Date().getFullYear();
  const prefix = `PRD-${year}-`;
  const lastRun = await ProductionRun.findOne({
    company: companyId,
    runNumber: { $regex: `^${prefix}` },
  })
    .sort({ createdAt: -1 })
    .select('runNumber')
    .lean();

  let seq = 1;
  if (lastRun?.runNumber) {
    const num = parseInt(lastRun.runNumber.replace(prefix, ''), 10);
    if (!isNaN(num)) seq = num + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
};

const populateBomQuery = (query) =>
  query
    .populate('finishedProduct', 'name sku barcode trackingMode unitOfMeasure costPrice prices variantAttributes')
    .populate('components.product', 'name sku barcode trackingMode unitOfMeasure costPrice prices variantAttributes');

const populateRunQuery = (query) =>
  query
    .populate('bom', 'code name outputQuantity')
    .populate('finishedProduct', 'name sku barcode trackingMode unitOfMeasure variantAttributes')
    .populate('rawMaterialWarehouse', 'name code location')
    .populate('finishedGoodsWarehouse', 'name code location')
    .populate('materials.product', 'name sku barcode trackingMode unitOfMeasure variantAttributes')
    .populate('createdBy', 'name email role')
    .populate('executedBy', 'name email role');

const validateBomComponents = async (companyId, finishedProductId, components) => {
  if (!Array.isArray(components) || components.length === 0) {
    const err = new Error('At least one raw material component is required');
    err.statusCode = 400;
    throw err;
  }

  const finishedDoc = await Product.findOne({ _id: finishedProductId, company: companyId }).select('_id name');
  if (!finishedDoc) {
    const err = new Error('Finished product not found in active company');
    err.statusCode = 404;
    throw err;
  }

  const seenProducts = new Set();
  const componentIds = [];
  const normalized = [];

  for (const raw of components) {
    const productId = String(raw?.product || '');
    const qty = Number(raw?.quantityPerBatch);
    const wastagePct = Number(raw?.expectedWastagePercent || 0);
    if (!productId) {
      const err = new Error('Each BOM component requires a valid product');
      err.statusCode = 400;
      throw err;
    }
    if (productId === String(finishedDoc._id)) {
      const err = new Error('Finished product cannot be listed as its own raw material component');
      err.statusCode = 400;
      throw err;
    }
    if (seenProducts.has(productId)) {
      const err = new Error('Duplicate raw material product in BOM components');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      const err = new Error('Each component quantityPerBatch must be greater than zero');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(wastagePct) || wastagePct < 0 || wastagePct > 100) {
      const err = new Error('Expected wastage percent must be between 0 and 100');
      err.statusCode = 400;
      throw err;
    }
    seenProducts.add(productId);
    componentIds.push(productId);
    normalized.push({
      product: productId,
      quantityPerBatch: qty,
      expectedWastagePercent: wastagePct,
      notes: raw?.notes ? String(raw.notes).trim() : '',
    });
  }

  const count = await Product.countDocuments({ _id: { $in: componentIds }, company: companyId });
  if (count !== componentIds.length) {
    const err = new Error('One or more raw material products were not found in active company');
    err.statusCode = 404;
    throw err;
  }

  return normalized;
};

// --- BOM ENDPOINTS ---

const getBoms = asyncHandler(async (req, res) => {
  const { status, finishedProduct, search } = req.query;
  const filter = { company: req.company._id };
  if (status) filter.status = status;
  if (finishedProduct) filter.finishedProduct = finishedProduct;
  if (search && String(search).trim()) {
    const regex = new RegExp(String(search).trim(), 'i');
    filter.$or = [{ name: regex }, { code: regex }];
  }

  const boms = await populateBomQuery(
    BillOfMaterial.find(filter).sort({ createdAt: -1 })
  );
  res.json(boms);
});

const createBom = asyncHandler(async (req, res) => {
  const { code, name, finishedProduct, outputQuantity = 1, components, notes } = req.body;
  if (!name || !String(name).trim()) {
    res.status(400);
    throw new Error('Bill of materials name is required');
  }
  const outQty = Number(outputQuantity);
  if (!Number.isFinite(outQty) || outQty <= 0) {
    res.status(400);
    throw new Error('BOM outputQuantity must be greater than zero');
  }

  const normalizedComponents = await validateBomComponents(req.company._id, finishedProduct, components);
  const resolvedCode = code ? String(code).trim().toUpperCase() : await generateBomCode(req.company._id);

  const duplicate = await BillOfMaterial.findOne({ company: req.company._id, code: resolvedCode }).select('_id');
  if (duplicate) {
    res.status(400);
    throw new Error(`BOM code '${resolvedCode}' already exists in this company`);
  }

  const bom = await BillOfMaterial.create({
    company: req.company._id,
    owner: req.user._id,
    code: resolvedCode,
    name: String(name).trim(),
    finishedProduct,
    outputQuantity: outQty,
    components: normalizedComponents,
    notes: notes ? String(notes).trim() : '',
  });

  const populated = await populateBomQuery(BillOfMaterial.findById(bom._id));
  res.status(201).json(populated);
});

const updateBom = asyncHandler(async (req, res) => {
  const bom = await BillOfMaterial.findOne({ _id: req.params.id, company: req.company._id });
  if (!bom) {
    res.status(404);
    throw new Error('Bill of materials not found');
  }

  const { name, outputQuantity, components, status, notes } = req.body;
  if (name !== undefined) {
    if (!String(name).trim()) {
      res.status(400);
      throw new Error('BOM name cannot be empty');
    }
    bom.name = String(name).trim();
  }
  if (outputQuantity !== undefined) {
    const outQty = Number(outputQuantity);
    if (!Number.isFinite(outQty) || outQty <= 0) {
      res.status(400);
      throw new Error('BOM outputQuantity must be greater than zero');
    }
    bom.outputQuantity = outQty;
  }
  if (components !== undefined) {
    bom.components = await validateBomComponents(req.company._id, bom.finishedProduct, components);
  }
  if (status !== undefined) {
    if (!['ACTIVE', 'ARCHIVED'].includes(status)) {
      res.status(400);
      throw new Error('Invalid BOM status');
    }
    bom.status = status;
  }
  if (notes !== undefined) {
    bom.notes = String(notes || '').trim();
  }

  await bom.save();
  const populated = await populateBomQuery(BillOfMaterial.findById(bom._id));
  res.json(populated);
});

const deleteBom = asyncHandler(async (req, res) => {
  const bom = await BillOfMaterial.findOne({ _id: req.params.id, company: req.company._id });
  if (!bom) {
    res.status(404);
    throw new Error('Bill of materials not found');
  }

  const linkedCount = await ProductionRun.countDocuments({ company: req.company._id, bom: bom._id });
  if (linkedCount > 0) {
    res.status(400);
    throw new Error(`Cannot delete BOM linked to ${linkedCount} production run(s). Archive it instead.`);
  }

  await bom.deleteOne();
  res.json({ message: 'Bill of materials deleted' });
});

// --- PRODUCTION RUN ENDPOINTS ---

const getProductionRuns = asyncHandler(async (req, res) => {
  const { status, bom, warehouse } = req.query;
  const filter = { company: req.company._id };
  if (status) filter.status = status;
  if (bom) filter.bom = bom;

  const { isRestricted, allowedWarehouseIds } = getWarehouseScope(req);
  if (isRestricted) {
    filter.rawMaterialWarehouse = { $in: allowedWarehouseIds };
    filter.finishedGoodsWarehouse = { $in: allowedWarehouseIds };
  }
  if (warehouse) {
    assertWarehouseAccess(req, warehouse, 'warehouse');
    filter.$or = [
      { rawMaterialWarehouse: warehouse },
      { finishedGoodsWarehouse: warehouse },
    ];
  }

  const runs = await populateRunQuery(
    ProductionRun.find(filter).sort({ createdAt: -1 })
  );
  res.json(runs);
});

const getProductionRunById = asyncHandler(async (req, res) => {
  const run = await populateRunQuery(
    ProductionRun.findOne({ _id: req.params.id, company: req.company._id })
  );
  if (!run) {
    res.status(404);
    throw new Error('Production run not found');
  }
  assertWarehouseAccess(req, run.rawMaterialWarehouse?._id || run.rawMaterialWarehouse, 'raw material warehouse');
  assertWarehouseAccess(req, run.finishedGoodsWarehouse?._id || run.finishedGoodsWarehouse, 'finished goods warehouse');

  const ledgerEntries = await StockLedger.find({ company: req.company._id, productionRun: run._id })
    .populate('product', 'name sku trackingMode unitOfMeasure')
    .populate('warehouse', 'name code')
    .populate('user', 'name email')
    .sort({ createdAt: 1 })
    .lean();

  res.json({
    ...run.toObject(),
    ledgerEntries,
  });
});

const createProductionRun = asyncHandler(async (req, res) => {
  const {
    bom: bomId,
    rawMaterialWarehouse,
    finishedGoodsWarehouse,
    plannedOutputQuantity,
    actualOutputQuantity,
    materials: customMaterials,
    finishedGoods = {},
    runNumber,
    notes,
  } = req.body;

  if (!bomId || !rawMaterialWarehouse || !finishedGoodsWarehouse) {
    res.status(400);
    throw new Error('BOM, rawMaterialWarehouse, and finishedGoodsWarehouse are required');
  }

  assertWarehouseAccess(req, rawMaterialWarehouse, 'raw material warehouse');
  assertWarehouseAccess(req, finishedGoodsWarehouse, 'finished goods warehouse');

  const [bomDoc, rawWh, fgWh] = await Promise.all([
    BillOfMaterial.findOne({ _id: bomId, company: req.company._id }),
    Warehouse.findOne({ _id: rawMaterialWarehouse, company: req.company._id }).select('_id'),
    Warehouse.findOne({ _id: finishedGoodsWarehouse, company: req.company._id }).select('_id'),
  ]);

  if (!bomDoc) {
    res.status(404);
    throw new Error('Bill of materials not found in active company');
  }
  if (bomDoc.status !== 'ACTIVE') {
    res.status(400);
    throw new Error('Cannot start a production run from an archived BOM');
  }
  if (!rawWh || !fgWh) {
    res.status(404);
    throw new Error('Selected warehouse not found in active company');
  }

  const plannedOut = Number(plannedOutputQuantity || bomDoc.outputQuantity);
  const actualOut = Number(actualOutputQuantity || plannedOut);
  if (!Number.isFinite(plannedOut) || plannedOut <= 0 || !Number.isFinite(actualOut) || actualOut <= 0) {
    res.status(400);
    throw new Error('Output quantities must be greater than zero');
  }

  const scaleFactor = plannedOut / bomDoc.outputQuantity;
  const customMap = new Map(
    (Array.isArray(customMaterials) ? customMaterials : []).map((m) => [String(m.product), m])
  );

  const normalizedMaterials = bomDoc.components.map((comp) => {
    const custom = customMap.get(String(comp.product));
    const plannedQty = Number((comp.quantityPerBatch * scaleFactor).toFixed(4));
    const defaultWaste = Number(((plannedQty * (comp.expectedWastagePercent || 0)) / 100).toFixed(4));
    const consumedQty = custom?.consumedQuantity !== undefined ? Number(custom.consumedQuantity) : plannedQty;
    const wastageQty = custom?.wastageQuantity !== undefined ? Number(custom.wastageQuantity) : defaultWaste;

    if (!Number.isFinite(consumedQty) || consumedQty < 0 || !Number.isFinite(wastageQty) || wastageQty < 0) {
      const err = new Error('Consumed and wastage quantities cannot be negative');
      err.statusCode = 400;
      throw err;
    }
    if (consumedQty + wastageQty <= 0) {
      const err = new Error('Each material line must consume or scrap a positive quantity');
      err.statusCode = 400;
      throw err;
    }

    return {
      product: comp.product,
      plannedQuantity: plannedQty,
      consumedQuantity: consumedQty,
      wastageQuantity: wastageQty,
      totalDeductedQuantity: consumedQty + wastageQty,
      serialNumbers: Array.isArray(custom?.serialNumbers) ? custom.serialNumbers : [],
      wastageSerialNumbers: Array.isArray(custom?.wastageSerialNumbers) ? custom.wastageSerialNumbers : [],
      lotAllocations: Array.isArray(custom?.lotAllocations) ? custom.lotAllocations : [],
      wastageLotAllocations: Array.isArray(custom?.wastageLotAllocations) ? custom.wastageLotAllocations : [],
    };
  });

  const resolvedRunNumber = runNumber
    ? String(runNumber).trim().toUpperCase()
    : await generateRunNumber(req.company._id);

  const duplicateRun = await ProductionRun.findOne({ company: req.company._id, runNumber: resolvedRunNumber }).select('_id');
  if (duplicateRun) {
    res.status(400);
    throw new Error(`Production run number '${resolvedRunNumber}' already exists`);
  }

  const run = await ProductionRun.create({
    company: req.company._id,
    owner: req.user._id,
    runNumber: resolvedRunNumber,
    bom: bomDoc._id,
    finishedProduct: bomDoc.finishedProduct,
    rawMaterialWarehouse: rawWh._id,
    finishedGoodsWarehouse: fgWh._id,
    status: 'DRAFT',
    plannedOutputQuantity: plannedOut,
    actualOutputQuantity: actualOut,
    materials: normalizedMaterials,
    finishedGoods: {
      unitCost: Number(finishedGoods?.unitCost) || 0,
      serialNumbers: Array.isArray(finishedGoods?.serialNumbers) ? finishedGoods.serialNumbers : [],
      lotNumber: finishedGoods?.lotNumber || null,
      expiryDate: finishedGoods?.expiryDate ? new Date(finishedGoods.expiryDate) : null,
      lotAllocations: Array.isArray(finishedGoods?.lotAllocations) ? finishedGoods.lotAllocations : [],
    },
    notes: notes ? String(notes).trim() : '',
    createdBy: req.user._id,
  });

  const populated = await populateRunQuery(ProductionRun.findById(run._id));
  res.status(201).json(populated);
});

const executeProductionRun = asyncHandler(async (req, res) => {
  const existingCheck = await ProductionRun.findOne({ _id: req.params.id, company: req.company._id });
  if (!existingCheck) {
    res.status(404);
    throw new Error('Production run not found');
  }
  assertWarehouseAccess(req, existingCheck.rawMaterialWarehouse, 'raw material warehouse');
  assertWarehouseAccess(req, existingCheck.finishedGoodsWarehouse, 'finished goods warehouse');

  if (existingCheck.status !== 'DRAFT') {
    res.status(409);
    throw new Error(`Production run is already '${existingCheck.status}' and cannot be executed again`);
  }

  // Ensure collections exist prior to replica-set transaction start
  await Promise.all([
    ProductionRun.createCollection().catch(() => {}),
    Stock.createCollection().catch(() => {}),
    StockLayer.createCollection().catch(() => {}),
    StockLedger.createCollection().catch(() => {}),
    SerialUnit.createCollection().catch(() => {}),
    StockLot.createCollection().catch(() => {}),
  ]);

  const payload = req.body || {};

  let executedRun;
  try {
    executedRun = await runWithTransaction(async (session) => {
    const executedAt = new Date();
    const run = await ProductionRun.findOneAndUpdate(
      { _id: req.params.id, company: req.company._id, status: 'DRAFT' },
      {
        $set: {
          status: 'COMPLETED',
          executedBy: req.user._id,
          completedAt: executedAt,
        },
      },
      { new: true, session }
    );

    if (!run) {
      const err = new Error('Production run was already executed or cannot be executed in its current state');
      err.statusCode = 409;
      throw err;
    }

    if (payload.actualOutputQuantity !== undefined) {
      const outQty = Number(payload.actualOutputQuantity);
      if (!Number.isFinite(outQty) || outQty <= 0) {
        const err = new Error('actualOutputQuantity must be greater than zero');
        err.statusCode = 400;
        throw err;
      }
      run.actualOutputQuantity = outQty;
    }

    if (Array.isArray(payload.materials)) {
      const overrideMap = new Map(payload.materials.map((m) => [String(m.product), m]));
      for (const matLine of run.materials) {
        const ov = overrideMap.get(String(matLine.product));
        if (!ov) continue;
        if (ov.consumedQuantity !== undefined) matLine.consumedQuantity = Number(ov.consumedQuantity);
        if (ov.wastageQuantity !== undefined) matLine.wastageQuantity = Number(ov.wastageQuantity);
        if (ov.serialNumbers !== undefined) matLine.serialNumbers = ov.serialNumbers;
        if (ov.wastageSerialNumbers !== undefined) matLine.wastageSerialNumbers = ov.wastageSerialNumbers;
        if (ov.lotAllocations !== undefined) matLine.lotAllocations = ov.lotAllocations;
        if (ov.wastageLotAllocations !== undefined) matLine.wastageLotAllocations = ov.wastageLotAllocations;
      }
    }

    if (payload.finishedGoods) {
      const fg = payload.finishedGoods;
      if (fg.unitCost !== undefined) run.finishedGoods.unitCost = Number(fg.unitCost) || 0;
      if (fg.serialNumbers !== undefined) run.finishedGoods.serialNumbers = fg.serialNumbers;
      if (fg.lotNumber !== undefined) run.finishedGoods.lotNumber = fg.lotNumber || null;
      if (fg.expiryDate !== undefined) run.finishedGoods.expiryDate = fg.expiryDate ? new Date(fg.expiryDate) : null;
      if (fg.lotAllocations !== undefined) run.finishedGoods.lotAllocations = fg.lotAllocations;
    }

    const productIds = [
      String(run.finishedProduct),
      ...run.materials.map((m) => String(m.product)),
    ];
    const products = await Product.find({ _id: { $in: [...new Set(productIds)] }, company: req.company._id }).session(session);
    const productMap = new Map(products.map((p) => [String(p._id), p]));

    const finishedProductDoc = productMap.get(String(run.finishedProduct));
    if (!finishedProductDoc) {
      const err = new Error('Finished product not found in active company');
      err.statusCode = 404;
      throw err;
    }

    const seenAcrossRun = new Set();
    let totalMaterialCost = 0;

    // Step 1 & 2 (atomic inside transaction): Consume raw materials + record wastage
    for (const matLine of run.materials) {
      const matProductDoc = productMap.get(String(matLine.product));
      if (!matProductDoc) {
        const err = new Error('Raw material product not found in active company');
        err.statusCode = 404;
        throw err;
      }

      const consumedQty = Number(matLine.consumedQuantity || 0);
      const wastageQty = Number(matLine.wastageQuantity || 0);
      if (consumedQty < 0 || wastageQty < 0 || consumedQty + wastageQty <= 0) {
        const err = new Error(`Material "${matProductDoc.name}" must have non-negative consumed/wastage quantities with positive total`);
        err.statusCode = 400;
        throw err;
      }

      let lineFifoCost = 0;
      if (consumedQty > 0) {
        const consumedRes = await consumeTrackedItemInSession({
          company: req.company._id,
          owner: run.owner || req.user._id,
          userId: req.user._id,
          warehouseId: run.rawMaterialWarehouse,
          productDoc: matProductDoc,
          quantity: consumedQty,
          serialNumbers: matLine.serialNumbers,
          lotAllocations: matLine.lotAllocations,
          operationType: 'PRODUCTION_CONSUME',
          action: 'CONSUMED_IN_PRODUCTION',
          nextSerialStatus: 'CONSUMED',
          consumedByProductionRun: run._id,
          ledgerRefs: { productionRun: run._id },
          note: `Consumed in production run ${run.runNumber}`,
          timestamp: executedAt,
          seenAcrossOperation: seenAcrossRun,
          session,
        });
        matLine.serialNumbers = consumedRes.serialNumbers;
        matLine.lotAllocations = consumedRes.lotAllocations;
        lineFifoCost += consumedRes.totalCost;
      }

      if (wastageQty > 0) {
        const wastageRes = await consumeTrackedItemInSession({
          company: req.company._id,
          owner: run.owner || req.user._id,
          userId: req.user._id,
          warehouseId: run.rawMaterialWarehouse,
          productDoc: matProductDoc,
          quantity: wastageQty,
          serialNumbers: matLine.wastageSerialNumbers,
          lotAllocations: matLine.wastageLotAllocations,
          operationType: 'PRODUCTION_WASTAGE',
          action: 'SCRAPPED_IN_PRODUCTION',
          nextSerialStatus: 'CONSUMED',
          consumedByProductionRun: run._id,
          ledgerRefs: { productionRun: run._id },
          note: `Wastage on production run ${run.runNumber}`,
          timestamp: new Date(executedAt.getTime() + 1),
          seenAcrossOperation: seenAcrossRun,
          session,
        });
        matLine.wastageSerialNumbers = wastageRes.serialNumbers;
        matLine.wastageLotAllocations = wastageRes.lotAllocations;
        lineFifoCost += wastageRes.totalCost;
      }

      matLine.totalDeductedQuantity = consumedQty + wastageQty;
      matLine.fifoConsumedCost = Number(lineFifoCost.toFixed(4));
      totalMaterialCost += lineFifoCost;
    }

    run.totalMaterialCost = Number(totalMaterialCost.toFixed(4));
    const computedUnitCost = run.finishedGoods.unitCost > 0
      ? Number(run.finishedGoods.unitCost)
      : Number((totalMaterialCost / run.actualOutputQuantity).toFixed(4));

    // Step 3 (atomic inside transaction): Receive finished goods
    const outputRes = await receiveTrackedItemInSession({
      company: req.company._id,
      owner: run.owner || req.user._id,
      userId: req.user._id,
      warehouseId: run.finishedGoodsWarehouse,
      productDoc: finishedProductDoc,
      quantity: run.actualOutputQuantity,
      unitCost: computedUnitCost,
      serialNumbers: run.finishedGoods.serialNumbers,
      lotAllocations: run.finishedGoods.lotAllocations,
      lotNumber: run.finishedGoods.lotNumber,
      expiryDate: run.finishedGoods.expiryDate,
      operationType: 'PRODUCTION_OUTPUT',
      action: 'PRODUCED',
      ledgerRefs: { productionRun: run._id },
      note: `Produced in run ${run.runNumber}`,
      timestamp: new Date(executedAt.getTime() + 2),
      seenAcrossOperation: seenAcrossRun,
      session,
    });

    run.finishedGoods.unitCost = computedUnitCost;
    run.finishedGoods.totalCost = Number((computedUnitCost * run.actualOutputQuantity).toFixed(4));
    run.finishedGoods.serialNumbers = outputRes.serialNumbers;
    run.finishedGoods.lotAllocations = outputRes.lotAllocations;

    await run.save({ session });
    return run;
    });
  } catch (err) {
    if (
      err?.code === 112 ||
      err?.errorLabels?.includes('TransientTransactionError') ||
      /WriteConflict/i.test(err?.message || '')
    ) {
      const conflictErr = new Error('Production run is already being executed or was modified concurrently');
      conflictErr.statusCode = 409;
      throw conflictErr;
    }
    throw err;
  }

  try {
    intelligenceCache.invalidateCompany(req.company._id);
  } catch (e) {}

  const [populated, ledgerEntries] = await Promise.all([
    populateRunQuery(ProductionRun.findById(executedRun._id)),
    StockLedger.find({ company: req.company._id, productionRun: executedRun._id })
      .populate('product', 'name sku trackingMode unitOfMeasure')
      .populate('warehouse', 'name code')
      .populate('user', 'name email')
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  res.json({
    ...populated.toObject(),
    ledgerEntries,
  });
});

const cancelProductionRun = asyncHandler(async (req, res) => {
  const run = await ProductionRun.findOne({ _id: req.params.id, company: req.company._id });
  if (!run) {
    res.status(404);
    throw new Error('Production run not found');
  }
  assertWarehouseAccess(req, run.rawMaterialWarehouse, 'raw material warehouse');

  if (run.status !== 'DRAFT') {
    res.status(409);
    throw new Error(`Only DRAFT production runs can be cancelled (current status: ${run.status})`);
  }

  run.status = 'CANCELLED';
  run.cancelledBy = req.user._id;
  run.cancelledAt = new Date();
  await run.save();

  const populated = await populateRunQuery(ProductionRun.findById(run._id));
  res.json(populated);
});

module.exports = {
  getBoms,
  createBom,
  updateBom,
  deleteBom,
  getProductionRuns,
  getProductionRunById,
  createProductionRun,
  executeProductionRun,
  cancelProductionRun,
};
