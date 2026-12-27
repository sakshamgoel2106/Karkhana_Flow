require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Warehouse = require('../models/Warehouse');
const WarehouseCounter = require('../models/WarehouseCounter');

const isApplyMode = process.argv.includes('--apply');

const runWarehouseMigration = async ({ apply = false } = {}) => {
  const warehouses = await Warehouse.find({}).lean();
  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    inspected: warehouses.length,
    updated: 0,
    skipped: 0,
    failed: 0,
    countersSynced: 0,
    changes: [],
    errors: [],
  };

  for (const wh of warehouses) {
    try {
      const setFields = {};

      if (!wh.warehouseType) {
        setFields.warehouseType = 'OTHER';
      }
      if (!wh.address || typeof wh.address !== 'object') {
        setFields.address = {
          country: 'India',
          state: '',
          city: '',
          postalCode: '',
          addressLine1: '',
          addressLine2: '',
        };
      } else if (!wh.address.country) {
        setFields['address.country'] = 'India';
      }
      if (wh.isArchived === undefined || wh.isArchived === null) {
        setFields.isArchived = false;
      }
      if (wh.transitLeadTimeDays === undefined || wh.transitLeadTimeDays === null) {
        setFields.transitLeadTimeDays = 1;
      }
      if (wh.transferCostPerUnit === undefined || wh.transferCostPerUnit === null) {
        setFields.transferCostPerUnit = 2;
      }

      if (Object.keys(setFields).length === 0) {
        report.skipped += 1;
        continue;
      }

      if (apply) {
        await Warehouse.updateOne({ _id: wh._id }, { $set: setFields });
      }
      report.updated += 1;
      report.changes.push({
        id: String(wh._id),
        code: wh.code,
        fieldsAdded: Object.keys(setFields),
      });
    } catch (err) {
      report.failed += 1;
      report.errors.push({
        id: String(wh._id),
        code: wh.code,
        error: err.message,
      });
    }
  }

  // Sync WarehouseCounter high-water marks for any existing WH-<SCOPE>-<SEQ> codes
  const maxByCompanyScope = new Map();
  const codePattern = /^WH-([A-Z0-9]{2,4})-(\d+)$/i;
  for (const wh of warehouses) {
    if (!wh.company || !wh.code) continue;
    const match = codePattern.exec(String(wh.code).trim());
    if (!match) continue;
    const scopeKey = match[1].toUpperCase();
    const seq = parseInt(match[2], 10);
    if (!Number.isFinite(seq)) continue;
    const key = `${String(wh.company)}::${scopeKey}`;
    const prev = maxByCompanyScope.get(key);
    if (!prev || seq > prev.seq) {
      maxByCompanyScope.set(key, { company: wh.company, scopeKey, seq });
    }
  }

  for (const entry of maxByCompanyScope.values()) {
    if (apply) {
      await WarehouseCounter.findOneAndUpdate(
        { company: entry.company, scopeKey: entry.scopeKey },
        { $max: { seq: entry.seq } },
        { upsert: true }
      );
    }
    report.countersSynced += 1;
  }

  return report;
};

if (require.main === module) {
  (async () => {
    const uri = process.env.MONGO_URI;
    if (!uri) {
      console.error('MONGO_URI environment variable is required to run migration.');
      process.exit(1);
    }

    await mongoose.connect(uri);
    try {
      const result = await runWarehouseMigration({ apply: isApplyMode });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Warehouse migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { runWarehouseMigration };
