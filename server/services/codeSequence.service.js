/**
 * Shared atomic counter-backed code generator for company-scoped entity codes
 * (e.g. SUP-0001, WH-MH-001). Never reuses codes belonging to existing records.
 */

async function getHighestSequence({ EntityModel, entityFilter, codeRegex, session = null }) {
  const query = EntityModel.find({
    ...entityFilter,
    code: { $regex: codeRegex.source, $options: 'i' },
  }).select('code');
  if (session) query.session(session);
  const docs = await query.lean();

  let maxSeq = 0;
  for (const doc of docs) {
    const match = codeRegex.exec(doc.code || '');
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return maxSeq;
}

async function previewSequenceCode({
  EntityModel,
  CounterModel,
  counterFilter,
  entityFilter,
  codeRegex,
  formatCode,
}) {
  const [counter, highestUsed] = await Promise.all([
    CounterModel.findOne(counterFilter).lean(),
    getHighestSequence({ EntityModel, entityFilter, codeRegex }),
  ]);
  const sequence = Math.max(counter?.seq || 0, highestUsed) + 1;
  return {
    code: formatCode(sequence),
    sequence,
  };
}

async function allocateUniqueSequenceCode({
  EntityModel,
  CounterModel,
  counterFilter,
  entityFilter,
  codeRegex,
  formatCode,
  entityLabel = 'entity',
  session = null,
}) {
  const counterQuery = CounterModel.findOne(counterFilter);
  if (session) counterQuery.session(session);
  const existingCounter = await counterQuery.lean();

  if (!existingCounter) {
    const highestUsed = await getHighestSequence({ EntityModel, entityFilter, codeRegex, session });
    if (highestUsed > 0) {
      try {
        await CounterModel.findOneAndUpdate(
          counterFilter,
          { $max: { seq: highestUsed } },
          { upsert: true, new: true, session: session || undefined }
        );
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
  }

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const counter = await CounterModel.findOneAndUpdate(
      counterFilter,
      { $inc: { seq: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true, session: session || undefined }
    );
    const candidate = formatCode(counter.seq);
    const dupQuery = EntityModel.findOne({ ...entityFilter, code: candidate }).select('_id');
    if (session) dupQuery.session(session);
    if (!(await dupQuery.lean())) {
      return candidate;
    }
  }

  throw new Error(`Could not allocate a unique ${entityLabel} code after repeated attempts.`);
}

module.exports = {
  previewSequenceCode,
  allocateUniqueSequenceCode,
};
