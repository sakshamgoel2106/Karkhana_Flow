const Supplier = require('../models/Supplier');
const SupplierCounter = require('../models/SupplierCounter');
const { previewSequenceCode, allocateUniqueSequenceCode } = require('./codeSequence.service');

const SUPPLIER_CODE_REGEX = /^SUP-(\d+)$/i;
const formatSupplierCode = (seq) => `SUP-${String(seq).padStart(4, '0')}`;

const previewNextSupplierCode = (companyId) =>
  previewSequenceCode({
    EntityModel: Supplier,
    CounterModel: SupplierCounter,
    counterFilter: { company: companyId },
    entityFilter: { company: companyId },
    codeRegex: SUPPLIER_CODE_REGEX,
    formatCode: formatSupplierCode,
  });

const generateUniqueSupplierCode = (companyId, session = null) =>
  allocateUniqueSequenceCode({
    EntityModel: Supplier,
    CounterModel: SupplierCounter,
    counterFilter: { company: companyId },
    entityFilter: { company: companyId },
    codeRegex: SUPPLIER_CODE_REGEX,
    formatCode: formatSupplierCode,
    entityLabel: 'supplier',
    session,
  });

module.exports = {
  formatSupplierCode,
  previewNextSupplierCode,
  generateUniqueSupplierCode,
};
