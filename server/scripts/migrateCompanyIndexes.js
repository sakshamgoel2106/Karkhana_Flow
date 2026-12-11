const path = require('path');
const mongoose = require('mongoose');

function resolveDb(dbOrConnection) {
  if (!dbOrConnection) {
    throw new Error('A MongoDB database or mongoose connection is required.');
  }
  return dbOrConnection.db || dbOrConnection;
}

function sameKeyPattern(indexKey, expectedEntries) {
  const entries = Object.entries(indexKey || {});
  if (entries.length !== expectedEntries.length) return false;
  return expectedEntries.every(([k, v], i) => entries[i][0] === k && entries[i][1] === v);
}

async function inspectCollection(db, { collectionName, keyField, legacyName, targetName }) {
  const existingCollections = await db.listCollections({ name: collectionName }).toArray();
  if (existingCollections.length === 0) {
    return {
      collectionName,
      collectionExists: false,
      existingIndexes: [],
      legacyOwnerIndexPresent: false,
      companyIndexPresent: false,
      missingCompanyCount: 0,
      missingCompanyDocs: [],
      duplicateGroupCount: 0,
      duplicateGroups: [],
      keyField,
      legacyName,
      targetName,
    };
  }

  const collection = db.collection(collectionName);
  const indexes = await collection.indexes();
  const legacyOwnerIndexPresent = indexes.some(
    (idx) => idx.name === legacyName || sameKeyPattern(idx.key, [['owner', 1], [keyField, 1]])
  );
  const companyIndexPresent = indexes.some(
    (idx) => idx.unique && sameKeyPattern(idx.key, [['company', 1], [keyField, 1]])
  );

  const missingCompanyDocs = await collection
    .find(
      { $or: [{ company: { $exists: false } }, { company: null }] },
      { projection: { _id: 1, owner: 1, [keyField]: 1, name: 1 } }
    )
    .toArray();

  const duplicateGroups = await collection
    .aggregate([
      { $match: { company: { $exists: true, $ne: null } } },
      {
        $group: {
          _id: { company: '$company', key: `$${keyField}` },
          count: { $sum: 1 },
          documents: {
            $push: {
              _id: '$_id',
              owner: '$owner',
              [keyField]: `$${keyField}`,
              name: '$name',
            },
          },
        },
      },
      { $match: { count: { $gt: 1 } } },
      {
        $project: {
          _id: 0,
          company: '$_id.company',
          [keyField]: '$_id.key',
          count: 1,
          documents: 1,
        },
      },
    ])
    .toArray();

  return {
    collectionName,
    collectionExists: true,
    existingIndexes: indexes.map((idx) => ({ name: idx.name, key: idx.key, unique: Boolean(idx.unique) })),
    legacyOwnerIndexPresent,
    companyIndexPresent,
    missingCompanyCount: missingCompanyDocs.length,
    missingCompanyDocs,
    duplicateGroupCount: duplicateGroups.length,
    duplicateGroups,
    keyField,
    legacyName,
    targetName,
  };
}

/**
 * Dry-run inspection of Product and Warehouse company-scoped unique indexes.
 * Never mutates, merges, or deletes any records or indexes.
 */
async function inspectCompanyIndexMigration(dbOrConnection) {
  const db = resolveDb(dbOrConnection);
  const products = await inspectCollection(db, {
    collectionName: 'products',
    keyField: 'sku',
    legacyName: 'owner_1_sku_1',
    targetName: 'company_1_sku_1',
  });
  const warehouses = await inspectCollection(db, {
    collectionName: 'warehouses',
    keyField: 'code',
    legacyName: 'owner_1_code_1',
    targetName: 'company_1_code_1',
  });

  const safeToApply =
    products.missingCompanyCount === 0 &&
    products.duplicateGroupCount === 0 &&
    warehouses.missingCompanyCount === 0 &&
    warehouses.duplicateGroupCount === 0;

  return {
    safeToApply,
    products,
    warehouses,
  };
}

/**
 * Replaces legacy owner-scoped unique indexes with company-scoped unique indexes
 * ONLY after confirming zero missing-company records and zero duplicate conflicts.
 */
async function applyCompanyIndexMigration(dbOrConnection) {
  const db = resolveDb(dbOrConnection);
  const report = await inspectCompanyIndexMigration(db);

  if (!report.safeToApply) {
    const reasons = [];
    if (report.products.missingCompanyCount > 0) {
      reasons.push(`products missing company: ${report.products.missingCompanyCount}`);
    }
    if (report.products.duplicateGroupCount > 0) {
      reasons.push(`products duplicate (company, sku) groups: ${report.products.duplicateGroupCount}`);
    }
    if (report.warehouses.missingCompanyCount > 0) {
      reasons.push(`warehouses missing company: ${report.warehouses.missingCompanyCount}`);
    }
    if (report.warehouses.duplicateGroupCount > 0) {
      reasons.push(`warehouses duplicate (company, code) groups: ${report.warehouses.duplicateGroupCount}`);
    }
    const err = new Error(
      `Migration aborted: resolve conflicts manually before replacing indexes (${reasons.join('; ')}). No records or indexes were modified.`
    );
    err.report = report;
    throw err;
  }

  const actions = [];

  for (const spec of [report.products, report.warehouses]) {
    if (!spec.collectionExists) continue;
    const col = db.collection(spec.collectionName);

    if (!spec.companyIndexPresent) {
      await col.createIndex(
        { company: 1, [spec.keyField]: 1 },
        { unique: true, name: spec.targetName }
      );
      actions.push(`Created unique index ${spec.targetName} on ${spec.collectionName}`);
    }

    const legacyIndexes = spec.existingIndexes.filter(
      (idx) => idx.name === spec.legacyName || sameKeyPattern(idx.key, [['owner', 1], [spec.keyField, 1]])
    );
    for (const idx of legacyIndexes) {
      await col.dropIndex(idx.name);
      actions.push(`Dropped legacy index ${idx.name} on ${spec.collectionName}`);
    }
  }

  const after = await inspectCompanyIndexMigration(db);
  return { actions, report: after };
}

async function runCli() {
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const uriArgIdx = args.indexOf('--uri');
  const uri = uriArgIdx !== -1 && args[uriArgIdx + 1] ? args[uriArgIdx + 1] : process.env.MONGO_URI;

  if (!uri) {
    console.error('Missing MONGO_URI. Pass --uri <connection-string> or configure server/.env.');
    process.exit(1);
  }

  await mongoose.connect(uri);
  try {
    if (apply) {
      const result = await applyCompanyIndexMigration(mongoose.connection);
      console.log(JSON.stringify({ mode: 'apply', ...result }, null, 2));
    } else {
      const report = await inspectCompanyIndexMigration(mongoose.connection);
      console.log(JSON.stringify({ mode: 'dry-run', ...report }, null, 2));
      if (!report.safeToApply) {
        process.exitCode = 2;
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error(err.message);
    if (err.report) {
      console.error(JSON.stringify(err.report, null, 2));
    }
    process.exit(1);
  });
}

module.exports = {
  inspectCompanyIndexMigration,
  applyCompanyIndexMigration,
};
