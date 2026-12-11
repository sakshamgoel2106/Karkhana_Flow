const asyncHandler = require('express-async-handler');
const ServiceJob = require('../models/ServiceJob');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const SerialUnit = require('../models/SerialUnit');
const StockLot = require('../models/StockLot');
const { getEffectiveTrackingMode } = require('../config/industryPresets');
const intelligenceCache = require('../services/intelligenceCache.service');
const {
  runWithTransaction,
  consumeTrackedItemInSession,
  receiveTrackedItemInSession,
} = require('../services/inventory.service');
const { assertWarehouseAccess, applyWarehouseFilter } = require('../middleware/auth.middleware');

const generateJobNumber = async (companyId) => {
  const year = new Date().getFullYear();
  const prefix = `SRV-${year}-`;
  const lastJob = await ServiceJob.findOne({
    company: companyId,
    jobNumber: { $regex: `^${prefix}` },
  })
    .sort({ createdAt: -1 })
    .select('jobNumber')
    .lean();

  let seq = 1;
  if (lastJob?.jobNumber) {
    const num = parseInt(lastJob.jobNumber.replace(prefix, ''), 10);
    if (!isNaN(num)) seq = num + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
};

const serializeServiceJob = (jobDoc) => {
  const obj = typeof jobDoc.toObject === 'function' ? jobDoc.toObject() : { ...jobDoc };
  obj.parts = (obj.parts || []).map((line) => ({
    ...line,
    unreconciledQuantity: Math.max(
      0,
      Number((line.issuedQuantity - line.usedQuantity - line.returnedQuantity).toFixed(4))
    ),
  }));
  return obj;
};

const populateServiceJobQuery = (query) =>
  query
    .populate('warehouse', 'name code location')
    .populate('technician.user', 'name email role')
    .populate('parts.product', 'name sku barcode trackingMode unitOfMeasure costPrice variantAttributes')
    .populate('createdBy', 'name email');

const mapTransactionError = (err) => {
  if (
    err?.code === 112 ||
    err?.errorLabels?.includes('TransientTransactionError') ||
    /WriteConflict/i.test(err?.message || '')
  ) {
    const conflictErr = new Error('Service job was modified concurrently; please retry');
    conflictErr.statusCode = 409;
    return conflictErr;
  }
  return err;
};

const getServiceJobs = asyncHandler(async (req, res) => {
  const { status, warehouse, search } = req.query;
  const filter = { company: req.company._id };
  if (status) filter.status = status;

  const warehouseFilter = applyWarehouseFilter(req, warehouse || null, false);
  if (warehouseFilter !== undefined) {
    filter.warehouse = warehouseFilter;
  }

  if (search && String(search).trim()) {
    const regex = new RegExp(String(search).trim(), 'i');
    filter.$or = [
      { jobNumber: regex },
      { title: regex },
      { customerName: regex },
      { 'technician.name': regex },
      { assetInfo: regex },
    ];
  }

  const jobs = await populateServiceJobQuery(
    ServiceJob.find(filter).sort({ createdAt: -1 })
  );
  res.json(jobs.map(serializeServiceJob));
});

const getServiceJobById = asyncHandler(async (req, res) => {
  const job = await populateServiceJobQuery(
    ServiceJob.findOne({ _id: req.params.id, company: req.company._id })
  );
  if (!job) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, job.warehouse?._id || job.warehouse, 'service warehouse');

  const ledgerEntries = await StockLedger.find({ company: req.company._id, serviceJob: job._id })
    .populate('product', 'name sku trackingMode unitOfMeasure')
    .populate('warehouse', 'name code')
    .populate('user', 'name email')
    .sort({ createdAt: 1 })
    .lean();

  res.json({
    ...serializeServiceJob(job),
    ledgerEntries,
  });
});

const createServiceJob = asyncHandler(async (req, res) => {
  const {
    jobNumber,
    title,
    customerName,
    customerPhone,
    assetInfo,
    warehouse,
    technicianName,
    technicianUser,
    technicianPhone,
    notes,
  } = req.body;

  if (!title || !String(title).trim()) {
    res.status(400);
    throw new Error('Service job title is required');
  }
  if (!warehouse) {
    res.status(400);
    throw new Error('Warehouse is required for a service job');
  }
  const techName = String(technicianName || '').trim();
  if (!techName) {
    res.status(400);
    throw new Error('Technician name is required');
  }

  assertWarehouseAccess(req, warehouse, 'service warehouse');
  const whDoc = await Warehouse.findOne({ _id: warehouse, company: req.company._id }).select('_id');
  if (!whDoc) {
    res.status(404);
    throw new Error('Warehouse not found in active company');
  }

  const resolvedJobNumber = jobNumber
    ? String(jobNumber).trim().toUpperCase()
    : await generateJobNumber(req.company._id);

  const dup = await ServiceJob.findOne({ company: req.company._id, jobNumber: resolvedJobNumber }).select('_id');
  if (dup) {
    res.status(400);
    throw new Error(`Service job number '${resolvedJobNumber}' already exists`);
  }

  const job = await ServiceJob.create({
    company: req.company._id,
    owner: req.user._id,
    jobNumber: resolvedJobNumber,
    title: String(title).trim(),
    customerName: customerName ? String(customerName).trim() : '',
    customerPhone: customerPhone ? String(customerPhone).trim() : '',
    assetInfo: assetInfo ? String(assetInfo).trim() : '',
    warehouse: whDoc._id,
    technician: {
      user: technicianUser || null,
      name: techName,
      phone: technicianPhone ? String(technicianPhone).trim() : '',
    },
    status: 'OPEN',
    parts: [],
    notes: notes ? String(notes).trim() : '',
    createdBy: req.user._id,
  });

  const populated = await populateServiceJobQuery(ServiceJob.findById(job._id));
  res.status(201).json(serializeServiceJob(populated));
});

const issuePartsToTechnician = asyncHandler(async (req, res) => {
  const { items, note } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Provide at least one part item to issue');
  }

  const jobCheck = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id });
  if (!jobCheck) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, jobCheck.warehouse, 'service warehouse');

  if (['COMPLETED', 'CANCELLED'].includes(jobCheck.status)) {
    res.status(409);
    throw new Error(`Cannot issue parts to a ${jobCheck.status} service job`);
  }

  await Promise.all([
    ServiceJob.createCollection().catch(() => {}),
    Stock.createCollection().catch(() => {}),
    StockLayer.createCollection().catch(() => {}),
    StockLedger.createCollection().catch(() => {}),
    SerialUnit.createCollection().catch(() => {}),
    StockLot.createCollection().catch(() => {}),
  ]);

  let updatedJob;
  try {
    updatedJob = await runWithTransaction(async (session) => {
      const job = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id }).session(session);
      if (!job || ['COMPLETED', 'CANCELLED'].includes(job.status)) {
        const err = new Error('Service job is closed or cannot issue parts');
        err.statusCode = 409;
        throw err;
      }

      const productIds = [...new Set(items.map((i) => String(i.product)))];
      const products = await Product.find({ _id: { $in: productIds }, company: req.company._id }).session(session);
      const productMap = new Map(products.map((p) => [String(p._id), p]));

      const timestamp = new Date();
      const seenAcrossOp = new Set();

      for (const rawItem of items) {
        const productDoc = productMap.get(String(rawItem.product));
        if (!productDoc) {
          const err = new Error('One or more requested part products do not exist in active company');
          err.statusCode = 404;
          throw err;
        }

        const issueRes = await consumeTrackedItemInSession({
          company: req.company._id,
          owner: job.owner || req.user._id,
          userId: req.user._id,
          warehouseId: job.warehouse,
          productDoc,
          quantity: rawItem.quantity,
          serialNumbers: rawItem.serialNumbers,
          lotAllocations: rawItem.lotAllocations,
          operationType: 'SERVICE_ISSUE',
          action: 'ISSUED_TO_TECHNICIAN',
          nextSerialStatus: 'ISSUED',
          issuedToServiceJob: job._id,
          ledgerRefs: { serviceJob: job._id },
          note: note || `Issued to technician ${job.technician.name} (${job.jobNumber})`,
          timestamp,
          seenAcrossOperation: seenAcrossOp,
          session,
        });

        let line = job.parts.find((p) => String(p.product) === String(productDoc._id));
        if (!line) {
          job.parts.push({
            product: productDoc._id,
            issuedQuantity: Number(rawItem.quantity),
            usedQuantity: 0,
            returnedQuantity: 0,
            issuedTotalCost: Number(issueRes.totalCost || 0),
            issuedSerialNumbers: [...issueRes.serialNumbers],
            usedSerialNumbers: [],
            returnedSerialNumbers: [],
            issuedLotAllocations: [...issueRes.lotAllocations],
            returnedLotAllocations: [],
          });
        } else {
          line.issuedQuantity += Number(rawItem.quantity);
          line.issuedTotalCost = Number(((line.issuedTotalCost || 0) + (issueRes.totalCost || 0)).toFixed(4));
          line.issuedSerialNumbers.push(...issueRes.serialNumbers);
          for (const alloc of issueRes.lotAllocations) {
            const existingLot = line.issuedLotAllocations.find(
              (l) => l.lotNumber.toUpperCase() === alloc.lotNumber.toUpperCase()
            );
            if (existingLot) {
              existingLot.quantity += alloc.quantity;
            } else {
              line.issuedLotAllocations.push(alloc);
            }
          }
        }
      }

      if (job.status === 'OPEN') {
        job.status = 'PARTS_ISSUED';
      }
      await job.save({ session });
      return job;
    });
  } catch (err) {
    throw mapTransactionError(err);
  }

  try {
    intelligenceCache.invalidateCompany(req.company._id);
  } catch (e) {}

  const [populated, ledgerEntries] = await Promise.all([
    populateServiceJobQuery(ServiceJob.findById(updatedJob._id)),
    StockLedger.find({ company: req.company._id, serviceJob: updatedJob._id })
      .populate('product', 'name sku trackingMode unitOfMeasure')
      .populate('warehouse', 'name code')
      .populate('user', 'name email')
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  res.status(200).json({
    ...serializeServiceJob(populated),
    ledgerEntries,
  });
});

const recordPartsUsed = asyncHandler(async (req, res) => {
  const { items, markCompleted = false, note } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Provide at least one part item to record usage');
  }

  const jobCheck = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id });
  if (!jobCheck) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, jobCheck.warehouse, 'service warehouse');

  if (['COMPLETED', 'CANCELLED'].includes(jobCheck.status)) {
    res.status(409);
    throw new Error(`Cannot record parts used on a ${jobCheck.status} service job`);
  }

  let updatedJob;
  try {
    updatedJob = await runWithTransaction(async (session) => {
      const job = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id }).session(session);
      if (!job || ['COMPLETED', 'CANCELLED'].includes(job.status)) {
        const err = new Error('Service job cannot record part usage in its current state');
        err.statusCode = 409;
        throw err;
      }

      const productIds = [...new Set(job.parts.map((p) => String(p.product)))];
      const products = await Product.find({ _id: { $in: productIds }, company: req.company._id }).session(session);
      const productMap = new Map(products.map((p) => [String(p._id), p]));
      const timestamp = new Date();

      for (const rawItem of items) {
        const line = rawItem.partLineId
          ? job.parts.id(rawItem.partLineId)
          : job.parts.find((p) => String(p.product) === String(rawItem.product));

        if (!line) {
          const err = new Error('Part line not found among parts issued to this service job');
          err.statusCode = 404;
          throw err;
        }

        const qty = Number(rawItem.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          const err = new Error('Used quantity must be greater than zero');
          err.statusCode = 400;
          throw err;
        }

        const held = Number((line.issuedQuantity - line.usedQuantity - line.returnedQuantity).toFixed(4));
        if (qty > held) {
          const err = new Error(
            `Cannot record ${qty} used unit(s); technician only holds ${held} unreconciled issued unit(s)`
          );
          err.statusCode = 400;
          throw err;
        }

        const productDoc = productMap.get(String(line.product));
        if (getEffectiveTrackingMode(productDoc) === 'SERIAL') {
          const cleanSerials = Array.isArray(rawItem.serialNumbers)
            ? rawItem.serialNumbers.map((s) => String(s || '').trim()).filter(Boolean)
            : [];
          if (cleanSerials.length !== qty) {
            const err = new Error(`Serial-tracked part "${productDoc.name}" requires exactly ${qty} serial number(s)`);
            err.statusCode = 400;
            throw err;
          }
          const norms = cleanSerials.map((s) => s.toUpperCase());
          const issuedUnits = await SerialUnit.find({
            company: req.company._id,
            product: productDoc._id,
            serialNumberNormalized: { $in: norms },
            status: 'ISSUED',
            issuedToServiceJob: job._id,
          }).session(session);

          const foundSet = new Set(issuedUnits.map((u) => u.serialNumberNormalized));
          const missing = cleanSerials.filter((s) => !foundSet.has(s.toUpperCase()));
          if (missing.length > 0) {
            const err = new Error(`Serial number(s) not currently held by technician on this job: ${missing.join(', ')}`);
            err.statusCode = 400;
            throw err;
          }

          for (const unit of issuedUnits) {
            unit.status = 'CONSUMED';
            unit.issuedToServiceJob = null;
            unit.history.push({
              operationType: 'SERVICE_USAGE',
              action: 'USED_IN_SERVICE',
              performedBy: req.user._id,
              note: note || `Used on repair job ${job.jobNumber}`,
              timestamp,
            });
            await unit.save({ session });
          }
          line.usedSerialNumbers.push(...cleanSerials);
        }

        line.usedQuantity += qty;
      }

      const anyHeld = job.parts.some(
        (p) => p.issuedQuantity - p.usedQuantity - p.returnedQuantity > 1e-6
      );

      if (markCompleted) {
        if (anyHeld) {
          const err = new Error('Cannot complete job while technician still holds unreturned parts');
          err.statusCode = 400;
          throw err;
        }
        job.status = 'COMPLETED';
        job.completedAt = timestamp;
      } else if (job.status === 'PARTS_ISSUED' || job.status === 'OPEN') {
        job.status = 'IN_PROGRESS';
      }

      await job.save({ session });
      return job;
    });
  } catch (err) {
    throw mapTransactionError(err);
  }

  const populated = await populateServiceJobQuery(ServiceJob.findById(updatedJob._id));
  res.json(serializeServiceJob(populated));
});

const returnUnusedParts = asyncHandler(async (req, res) => {
  const { items, markCompleted = false, note } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Provide at least one unused part item to return');
  }

  const jobCheck = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id });
  if (!jobCheck) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, jobCheck.warehouse, 'service warehouse');

  if (['COMPLETED', 'CANCELLED'].includes(jobCheck.status)) {
    res.status(409);
    throw new Error(`Cannot return parts on a ${jobCheck.status} service job`);
  }

  let updatedJob;
  try {
    updatedJob = await runWithTransaction(async (session) => {
      const job = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id }).session(session);
      if (!job || ['COMPLETED', 'CANCELLED'].includes(job.status)) {
        const err = new Error('Service job cannot return parts in its current state');
        err.statusCode = 409;
        throw err;
      }

      const productIds = [...new Set(job.parts.map((p) => String(p.product)))];
      const products = await Product.find({ _id: { $in: productIds }, company: req.company._id }).session(session);
      const productMap = new Map(products.map((p) => [String(p._id), p]));
      const timestamp = new Date();
      const seenAcrossOp = new Set();

      for (const rawItem of items) {
        const line = rawItem.partLineId
          ? job.parts.id(rawItem.partLineId)
          : job.parts.find((p) => String(p.product) === String(rawItem.product));

        if (!line) {
          const err = new Error('Part line not found among parts issued to this service job');
          err.statusCode = 404;
          throw err;
        }

        const qty = Number(rawItem.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          const err = new Error('Return quantity must be greater than zero');
          err.statusCode = 400;
          throw err;
        }

        const held = Number((line.issuedQuantity - line.usedQuantity - line.returnedQuantity).toFixed(4));
        if (qty > held) {
          const err = new Error(
            `Cannot return ${qty} unused unit(s); only ${held} unreconciled issued unit(s) remain with technician`
          );
          err.statusCode = 400;
          throw err;
        }

        const productDoc = productMap.get(String(line.product));
        const trackingMode = getEffectiveTrackingMode(productDoc);

        let returnLotAllocations = Array.isArray(rawItem.lotAllocations) ? rawItem.lotAllocations : [];
        if (trackingMode === 'LOT_BATCH' && returnLotAllocations.length === 0) {
          // Derive remaining issued lots on this job line
          let rem = qty;
          const returnedByLot = new Map();
          for (const ret of line.returnedLotAllocations || []) {
            const k = ret.lotNumber.toUpperCase();
            returnedByLot.set(k, (returnedByLot.get(k) || 0) + ret.quantity);
          }
          returnLotAllocations = [];
          for (const issuedLot of line.issuedLotAllocations || []) {
            if (rem <= 0) break;
            const alreadyRet = returnedByLot.get(issuedLot.lotNumber.toUpperCase()) || 0;
            const availFromLot = Math.max(0, issuedLot.quantity - alreadyRet);
            const take = Math.min(availFromLot, rem);
            if (take > 0) {
              returnLotAllocations.push({
                lotNumber: issuedLot.lotNumber,
                expiryDate: issuedLot.expiryDate,
                quantity: take,
              });
              rem -= take;
            }
          }
        }

        const returnUnitCost = line.issuedQuantity > 0
          ? Number(((line.issuedTotalCost || 0) / line.issuedQuantity).toFixed(4))
          : Number(productDoc.costPrice || 0);

        const retRes = await receiveTrackedItemInSession({
          company: req.company._id,
          owner: job.owner || req.user._id,
          userId: req.user._id,
          warehouseId: job.warehouse,
          productDoc,
          quantity: qty,
          unitCost: returnUnitCost,
          serialNumbers: rawItem.serialNumbers,
          lotAllocations: returnLotAllocations,
          operationType: 'SERVICE_RETURN',
          action: 'RETURNED_FROM_SERVICE',
          reactivateServiceJobId: job._id,
          ledgerRefs: { serviceJob: job._id },
          note: note || `Unused part returned by ${job.technician.name} (${job.jobNumber})`,
          timestamp,
          seenAcrossOperation: seenAcrossOp,
          session,
        });

        line.returnedQuantity += qty;
        line.returnedSerialNumbers.push(...retRes.serialNumbers);
        for (const alloc of retRes.lotAllocations) {
          line.returnedLotAllocations.push(alloc);
        }
      }

      const anyHeld = job.parts.some(
        (p) => p.issuedQuantity - p.usedQuantity - p.returnedQuantity > 1e-6
      );
      if (markCompleted) {
        if (anyHeld) {
          const err = new Error('Cannot complete job while technician still holds unreturned parts');
          err.statusCode = 400;
          throw err;
        }
        job.status = 'COMPLETED';
        job.completedAt = timestamp;
      }

      await job.save({ session });
      return job;
    });
  } catch (err) {
    throw mapTransactionError(err);
  }

  try {
    intelligenceCache.invalidateCompany(req.company._id);
  } catch (e) {}

  const [populated, ledgerEntries] = await Promise.all([
    populateServiceJobQuery(ServiceJob.findById(updatedJob._id)),
    StockLedger.find({ company: req.company._id, serviceJob: updatedJob._id })
      .populate('product', 'name sku trackingMode unitOfMeasure')
      .populate('warehouse', 'name code')
      .populate('user', 'name email')
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  res.json({
    ...serializeServiceJob(populated),
    ledgerEntries,
  });
});

const completeServiceJob = asyncHandler(async (req, res) => {
  const job = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id });
  if (!job) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, job.warehouse, 'service warehouse');

  if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
    res.status(409);
    throw new Error(`Service job is already '${job.status}'`);
  }

  const outstanding = job.parts.filter(
    (p) => p.issuedQuantity - p.usedQuantity - p.returnedQuantity > 1e-6
  );
  if (outstanding.length > 0) {
    res.status(400);
    throw new Error('All issued parts must be recorded as used or returned unused before completing this service job');
  }

  job.status = 'COMPLETED';
  job.completedAt = new Date();
  await job.save();

  const populated = await populateServiceJobQuery(ServiceJob.findById(job._id));
  res.json(serializeServiceJob(populated));
});

const cancelServiceJob = asyncHandler(async (req, res) => {
  const job = await ServiceJob.findOne({ _id: req.params.id, company: req.company._id });
  if (!job) {
    res.status(404);
    throw new Error('Service job not found');
  }
  assertWarehouseAccess(req, job.warehouse, 'service warehouse');

  if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
    res.status(409);
    throw new Error(`Service job is already '${job.status}'`);
  }

  const hasOutstandingOrUsed = job.parts.some(
    (p) => (p.issuedQuantity - p.returnedQuantity) > 1e-6
  );
  if (hasOutstandingOrUsed) {
    res.status(400);
    throw new Error('Return all unconsumed issued parts before cancelling this service job');
  }

  job.status = 'CANCELLED';
  job.cancelledAt = new Date();
  await job.save();

  const populated = await populateServiceJobQuery(ServiceJob.findById(job._id));
  res.json(serializeServiceJob(populated));
});

module.exports = {
  getServiceJobs,
  getServiceJobById,
  createServiceJob,
  issuePartsToTechnician,
  recordPartsUsed,
  returnUnusedParts,
  completeServiceJob,
  cancelServiceJob,
};
