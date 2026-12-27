const DocumentCounter = require('../models/DocumentCounter');
const Company = require('../models/Company');
const Invoice = require('../models/Invoice');
const Operation = require('../models/Operation');

function getIndianFinancialYearKey(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const month = d.getMonth(); // 0 = Jan, 3 = Apr
  const fullYear = d.getFullYear();
  const startYear = month >= 3 ? fullYear : fullYear - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

function sanitizePrefix(raw, fallback) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  return cleaned || fallback;
}

async function resolveExistingMaxSequence({ companyId, docType, prefix, periodKey, session }) {
  const escapedPrefix = `${prefix}/${periodKey}/`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escapedPrefix}(\\d+)$`);
  let maxSeq = 0;

  if (docType === 'INVOICE') {
    const existing = await Invoice.find({
      company: companyId,
      invoiceNumber: { $regex: `^${escapedPrefix}` },
    })
      .select('invoiceNumber')
      .session(session)
      .lean();
    for (const inv of existing) {
      const m = pattern.exec(inv.invoiceNumber || '');
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) || 0);
    }
  } else if (docType === 'RECEIPT') {
    const existing = await Invoice.find({
      company: companyId,
      'payments.receiptNumber': { $regex: `^${escapedPrefix}` },
    })
      .select('payments.receiptNumber')
      .session(session)
      .lean();
    for (const inv of existing) {
      for (const p of inv.payments || []) {
        const m = pattern.exec(p.receiptNumber || '');
        if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) || 0);
      }
    }
  } else if (docType === 'DELIVERY') {
    const existing = await Operation.find({
      company: companyId,
      type: 'DELIVERY',
      deliveryNumber: { $regex: `^${escapedPrefix}` },
    })
      .select('deliveryNumber')
      .session(session)
      .lean();
    for (const op of existing) {
      const m = pattern.exec(op.deliveryNumber || '');
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) || 0);
    }
  }

  return maxSeq;
}

async function generateNextDocumentNumber({ companyId, companyDoc = null, docType, date = new Date(), session = null }) {
  const company = companyDoc || (await Company.findById(companyId).select('billingSettings').session(session).lean());
  const bs = company?.billingSettings || {};

  const fallbackPrefix = docType === 'INVOICE' ? 'KF' : docType === 'RECEIPT' ? 'RC' : 'DO';
  const configuredPrefix =
    docType === 'INVOICE'
      ? bs.invoicePrefix
      : docType === 'RECEIPT'
      ? bs.receiptPrefix
      : bs.deliveryPrefix;

  const prefix = sanitizePrefix(configuredPrefix, fallbackPrefix);
  const useFy = bs.useFinancialYear !== false;
  const periodKey = useFy ? getIndianFinancialYearKey(date) : String((date || new Date()).getFullYear());

  // Seed counter above any legacy matching numbers if counter doesn't exist yet
  let counter = await DocumentCounter.findOne({ company: companyId, docType, periodKey }).session(session);
  if (!counter) {
    const existingMax = await resolveExistingMaxSequence({
      companyId,
      docType,
      prefix,
      periodKey,
      session,
    });
    try {
      await DocumentCounter.create(
        [{ company: companyId, docType, periodKey, seq: existingMax }],
        session ? { session } : undefined
      );
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }

  counter = await DocumentCounter.findOneAndUpdate(
    { company: companyId, docType, periodKey },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  );

  return `${prefix}/${periodKey}/${String(counter.seq).padStart(4, '0')}`;
}

function previewNextDocumentNumber({ billingSettings = {}, docType, seq = 1, date = new Date() }) {
  const fallbackPrefix = docType === 'INVOICE' ? 'KF' : docType === 'RECEIPT' ? 'RC' : 'DO';
  const configuredPrefix =
    docType === 'INVOICE'
      ? billingSettings.invoicePrefix
      : docType === 'RECEIPT'
      ? billingSettings.receiptPrefix
      : billingSettings.deliveryPrefix;
  const prefix = sanitizePrefix(configuredPrefix, fallbackPrefix);
  const useFy = billingSettings.useFinancialYear !== false;
  const periodKey = useFy ? getIndianFinancialYearKey(date) : String((date || new Date()).getFullYear());
  return `${prefix}/${periodKey}/${String(seq).padStart(4, '0')}`;
}

module.exports = {
  getIndianFinancialYearKey,
  sanitizePrefix,
  generateNextDocumentNumber,
  previewNextDocumentNumber,
};
