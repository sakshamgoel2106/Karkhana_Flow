require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Supplier = require('../models/Supplier');
const SupplierCounter = require('../models/SupplierCounter');

const isApplyMode = process.argv.includes('--apply');

const runSupplierMigration = async ({ apply = false } = {}) => {
  const suppliers = await Supplier.find({}).lean();
  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    inspected: suppliers.length,
    updated: 0,
    skipped: 0,
    failed: 0,
    countersSynced: 0,
    duplicateConflicts: {
      codes: [],
      gstins: [],
    },
    changes: [],
    errors: [],
  };

  const codeSeen = new Map();
  const gstinSeen = new Map();

  for (const sup of suppliers) {
    const companyKey = String(sup.company);
    if (sup.code) {
      const ck = `${companyKey}::${String(sup.code).trim().toUpperCase()}`;
      if (codeSeen.has(ck)) {
        report.duplicateConflicts.codes.push({
          company: companyKey,
          code: sup.code,
          supplierIds: [codeSeen.get(ck), String(sup._id)],
        });
      } else {
        codeSeen.set(ck, String(sup._id));
      }
    }

    if (sup.gstin) {
      const gk = `${companyKey}::${String(sup.gstin).trim().toUpperCase()}`;
      if (gstinSeen.has(gk)) {
        report.duplicateConflicts.gstins.push({
          company: companyKey,
          gstin: sup.gstin,
          supplierIds: [gstinSeen.get(gk), String(sup._id)],
        });
      } else {
        gstinSeen.set(gk, String(sup._id));
      }
    }

    try {
      const setFields = {};

      if (!sup.paymentTermsType) {
        setFields.paymentTermsType = Number(sup.paymentTermsDays ?? 30) === 0 ? 'NET' : 'NET';
      }
      if (sup.paymentTermsDays === undefined || sup.paymentTermsDays === null) {
        setFields.paymentTermsDays = 30;
      }
      if (!sup.addressDetails || typeof sup.addressDetails !== 'object') {
        setFields.addressDetails = {
          country: 'India',
          state: '',
          city: '',
          postalCode: '',
          addressLine1: '',
          addressLine2: '',
        };
      } else if (!sup.addressDetails.country) {
        setFields['addressDetails.country'] = 'India';
      }
      if (sup.preferredPaymentMethod === undefined || sup.preferredPaymentMethod === null) {
        setFields.preferredPaymentMethod = '';
      }
      if (!sup.status) {
        setFields.status = 'ACTIVE';
      }

      if (Object.keys(setFields).length === 0) {
        report.skipped += 1;
        continue;
      }

      if (apply) {
        await Supplier.updateOne({ _id: sup._id }, { $set: setFields });
      }
      report.updated += 1;
      report.changes.push({
        id: String(sup._id),
        name: sup.name,
        code: sup.code || null,
        fieldsAdded: Object.keys(setFields),
      });
    } catch (err) {
      report.failed += 1;
      report.errors.push({
        id: String(sup._id),
        name: sup.name,
        error: err.message,
      });
    }
  }

  // Sync SupplierCounter sequences per company without decrementing or touching non-SUP codes
  const maxByCompany = new Map();
  const codePattern = /^SUP-(\d+)$/i;
  for (const sup of suppliers) {
    if (!sup.company || !sup.code) continue;
    const m = codePattern.exec(String(sup.code).trim());
    if (!m) continue;
    const seq = parseInt(m[1], 10);
    if (!Number.isFinite(seq)) continue;
    const cid = String(sup.company);
    if (!maxByCompany.has(cid) || seq > maxByCompany.get(cid).seq) {
      maxByCompany.set(cid, { company: sup.company, seq });
    }
  }

  for (const entry of maxByCompany.values()) {
    if (apply) {
      await SupplierCounter.findOneAndUpdate(
        { company: entry.company },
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
      const result = await runSupplierMigration({ apply: isApplyMode });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Supplier migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { runSupplierMigration };
