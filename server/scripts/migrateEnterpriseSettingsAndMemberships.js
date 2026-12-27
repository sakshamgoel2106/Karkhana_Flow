require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Company = require('../models/Company');
const Membership = require('../models/Membership');

const isApplyMode = process.argv.includes('--apply');

const runEnterpriseUpgradeMigration = async ({ apply = false } = {}) => {
  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    companies: { inspected: 0, updated: 0, skipped: 0, changes: [] },
    memberships: { inspected: 0, updated: 0, skipped: 0, changes: [] },
  };

  const companies = await Company.find({}).lean();
  report.companies.inspected = companies.length;

  for (const company of companies) {
    const setFields = {};
    const reg = company.registeredAddress || {};

    const hasStructuredAddress = Boolean(reg.addressLine1 || reg.city || reg.state || reg.pincode);
    if (!hasStructuredAddress && (company.address || company.city || company.state || company.pincode)) {
      setFields.registeredAddress = {
        addressLine1: company.address || '',
        addressLine2: reg.addressLine2 || '',
        landmark: reg.landmark || '',
        city: company.city || reg.city || '',
        district: reg.district || '',
        state: company.state || reg.state || '',
        pincode: company.pincode || reg.pincode || '',
        country: reg.country || 'India',
      };
    }

    const billing = company.billingSettings || {};
    if (!billing.gstRegistrationStatus) {
      setFields['billingSettings.gstRegistrationStatus'] = company.gstin ? 'REGISTERED' : 'UNREGISTERED';
    }
    if (!billing.purchaseOrderPrefix) {
      setFields['billingSettings.purchaseOrderPrefix'] = 'PO';
    }
    if (!billing.paymentSettings || typeof billing.paymentSettings !== 'object') {
      setFields['billingSettings.paymentSettings'] = {
        showBankDetailsOnInvoice: true,
        showUpiOnInvoice: true,
        showSignature: true,
        showStamp: true,
      };
    }

    const settings = company.settings || {};
    if (!settings.dateFormat) setFields['settings.dateFormat'] = 'DD/MM/YYYY';
    if (!settings.numberFormat) setFields['settings.numberFormat'] = 'INDIAN';
    if (!settings.financialYearStartMonth) setFields['settings.financialYearStartMonth'] = 4;
    if (settings.quantityPrecision === undefined) setFields['settings.quantityPrecision'] = 2;
    if (settings.currencyPrecision === undefined) setFields['settings.currencyPrecision'] = 2;

    if (Object.keys(setFields).length === 0) {
      report.companies.skipped += 1;
      continue;
    }

    if (apply) {
      await Company.updateOne({ _id: company._id }, { $set: setFields });
    }
    report.companies.updated += 1;
    report.companies.changes.push({
      companyId: String(company._id),
      code: company.code,
      fields: Object.keys(setFields),
    });
  }

  const memberships = await Membership.find({}).lean();
  report.memberships.inspected = memberships.length;

  for (const member of memberships) {
    const setFields = {};
    const assignedCount = Array.isArray(member.warehouseIds) ? member.warehouseIds.length : 0;

    if (!member.warehouseAccessMode) {
      setFields.warehouseAccessMode = assignedCount > 0 ? 'SELECTED' : 'ALL';
    }
    if (!member.joinedAt) {
      setFields.joinedAt = member.createdAt || new Date();
    }

    if (Object.keys(setFields).length === 0) {
      report.memberships.skipped += 1;
      continue;
    }

    if (apply) {
      await Membership.updateOne({ _id: member._id }, { $set: setFields });
    }
    report.memberships.updated += 1;
    report.memberships.changes.push({
      membershipId: String(member._id),
      companyId: String(member.companyId),
      role: member.role,
      fields: Object.keys(setFields),
    });
  }

  return report;
};

if (require.main === module) {
  (async () => {
    if (!process.env.MONGO_URI) {
      console.error('MONGO_URI environment variable is required.');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);
    try {
      const result = await runEnterpriseUpgradeMigration({ apply: isApplyMode });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Enterprise upgrade migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { runEnterpriseUpgradeMigration };
