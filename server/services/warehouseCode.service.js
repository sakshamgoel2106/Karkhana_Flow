const Warehouse = require('../models/Warehouse');
const WarehouseCounter = require('../models/WarehouseCounter');
const { deriveStateAbbreviation } = require('../utils/warehouseAddress');

const formatCode = (scopeKey, seq) => {
  const padded = String(seq).padStart(3, '0');
  return `WH-${scopeKey}-${padded}`;
};

const getHighestUsedSequence = async (companyId, scopeKey, session = null) => {
  const prefix = `WH-${scopeKey}-`;
  const regex = new RegExp(`^WH-${scopeKey}-(\\d+)$`, 'i');
  const query = Warehouse.find({
    company: companyId,
    code: { $regex: `^${prefix}`, $options: 'i' },
  }).select('code');
  if (session) query.session(session);
  const docs = await query.lean();
  let maxSeq = 0;
  for (const doc of docs) {
    const match = regex.exec(doc.code || '');
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return maxSeq;
};

/**
 * Computes a read-only preview of the next auto-generated warehouse code.
 * Does NOT increment or mutate any counter.
 */
const previewNextWarehouseCode = async ({ companyId, country = 'India', state = '', location = '' }) => {
  const scopeKey = deriveStateAbbreviation({ country, state, fallbackLocation: location });
  const counter = await WarehouseCounter.findOne({ company: companyId, scopeKey }).lean();
  const highestUsed = await getHighestUsedSequence(companyId, scopeKey);
  const nextSeq = Math.max(counter?.seq || 0, highestUsed) + 1;
  return {
    scopeKey,
    code: formatCode(scopeKey, nextSeq),
    sequence: nextSeq,
  };
};

/**
 * Generates a concurrency-safe unique warehouse code scoped by company and state abbreviation.
 * Never reuses codes belonging to existing active, inactive, or archived warehouses.
 */
const generateUniqueWarehouseCode = async ({ companyId, country = 'India', state = '', location = '', session = null }) => {
  const scopeKey = deriveStateAbbreviation({ country, state, fallbackLocation: location });

  const counterQuery = WarehouseCounter.findOne({ company: companyId, scopeKey });
  if (session) counterQuery.session(session);
  const existingCounter = await counterQuery.lean();

  if (!existingCounter) {
    const highestUsed = await getHighestUsedSequence(companyId, scopeKey, session);
    if (highestUsed > 0) {
      try {
        await WarehouseCounter.findOneAndUpdate(
          { company: companyId, scopeKey },
          { $max: { seq: highestUsed } },
          { upsert: true, new: true, session: session || undefined }
        );
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
  }

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const counterDoc = await WarehouseCounter.findOneAndUpdate(
      { company: companyId, scopeKey },
      { $inc: { seq: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true, session: session || undefined }
    );
    const candidate = formatCode(scopeKey, counterDoc.seq);

    const existingQuery = Warehouse.findOne({ company: companyId, code: candidate }).select('_id');
    if (session) existingQuery.session(session);
    const collision = await existingQuery.lean();
    if (!collision) {
      return candidate;
    }
  }

  throw new Error('Could not allocate a unique warehouse code after repeated attempts.');
};

module.exports = {
  formatCode,
  previewNextWarehouseCode,
  generateUniqueWarehouseCode,
};
