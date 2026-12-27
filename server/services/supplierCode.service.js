const Supplier = require('../models/Supplier');
const SupplierCounter = require('../models/SupplierCounter');

const formatSupplierCode = (seq) => `SUP-${String(seq).padStart(4, '0')}`;

const getHighestSupplierSequence = async (companyId, session = null) => {
  const regex = /^SUP-(\d+)$/i;
  const query = Supplier.find({
    company: companyId,
    code: { $regex: '^SUP-\\d+$', $options: 'i' },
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
 * Read-only preview of the next auto-generated SUP-XXXX code.
 */
const previewNextSupplierCode = async (companyId) => {
  const [counter, highestUsed] = await Promise.all([
    SupplierCounter.findOne({ company: companyId }).lean(),
    getHighestSupplierSequence(companyId),
  ]);
  const nextSeq = Math.max(counter?.seq || 0, highestUsed) + 1;
  return {
    code: formatSupplierCode(nextSeq),
    sequence: nextSeq,
  };
};

/**
 * Concurrency-safe atomic generator for company-scoped supplier codes (SUP-0001...).
 * Never reuses codes belonging to existing ACTIVE, INACTIVE, or ARCHIVED suppliers.
 */
const generateUniqueSupplierCode = async (companyId, session = null) => {
  const counterQuery = SupplierCounter.findOne({ company: companyId });
  if (session) counterQuery.session(session);
  const existingCounter = await counterQuery.lean();

  if (!existingCounter) {
    const highestUsed = await getHighestSupplierSequence(companyId, session);
    if (highestUsed > 0) {
      try {
        await SupplierCounter.findOneAndUpdate(
          { company: companyId },
          { $max: { seq: highestUsed } },
          { upsert: true, new: true, session: session || undefined }
        );
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
  }

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const counter = await SupplierCounter.findOneAndUpdate(
      { company: companyId },
      { $inc: { seq: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true, session: session || undefined }
    );
    const candidate = formatSupplierCode(counter.seq);
    const dupQuery = Supplier.findOne({ company: companyId, code: candidate }).select('_id');
    if (session) dupQuery.session(session);
    const collision = await dupQuery.lean();
    if (!collision) {
      return candidate;
    }
  }

  throw new Error('Could not allocate a unique supplier code after repeated attempts.');
};

module.exports = {
  formatSupplierCode,
  previewNextSupplierCode,
  generateUniqueSupplierCode,
};
