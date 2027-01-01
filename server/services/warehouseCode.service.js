const Warehouse = require('../models/Warehouse');
const WarehouseCounter = require('../models/WarehouseCounter');
const { deriveStateAbbreviation } = require('../utils/warehouseAddress');
const { previewSequenceCode, allocateUniqueSequenceCode } = require('./codeSequence.service');

const formatCode = (scopeKey, seq) => `WH-${scopeKey}-${String(seq).padStart(3, '0')}`;
const buildScopeRegex = (scopeKey) => new RegExp(`^WH-${scopeKey}-(\\d+)$`, 'i');

const previewNextWarehouseCode = async ({ companyId, country = 'India', state = '', location = '' }) => {
  const scopeKey = deriveStateAbbreviation({ country, state, fallbackLocation: location });
  const preview = await previewSequenceCode({
    EntityModel: Warehouse,
    CounterModel: WarehouseCounter,
    counterFilter: { company: companyId, scopeKey },
    entityFilter: { company: companyId },
    codeRegex: buildScopeRegex(scopeKey),
    formatCode: (seq) => formatCode(scopeKey, seq),
  });
  return { scopeKey, ...preview };
};

const generateUniqueWarehouseCode = ({ companyId, country = 'India', state = '', location = '', session = null }) => {
  const scopeKey = deriveStateAbbreviation({ country, state, fallbackLocation: location });
  return allocateUniqueSequenceCode({
    EntityModel: Warehouse,
    CounterModel: WarehouseCounter,
    counterFilter: { company: companyId, scopeKey },
    entityFilter: { company: companyId },
    codeRegex: buildScopeRegex(scopeKey),
    formatCode: (seq) => formatCode(scopeKey, seq),
    entityLabel: 'warehouse',
    session,
  });
};

module.exports = {
  formatCode,
  previewNextWarehouseCode,
  generateUniqueWarehouseCode,
};
