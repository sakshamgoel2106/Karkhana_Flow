const Warehouse = require('../models/Warehouse');
const {
  normalizeWarehouseName,
  normalizeWarehouseCode,
  sanitizeAddress,
  hasStructuredAddressData,
  formatWarehouseLocation,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
} = require('../utils/warehouseAddress');
const { AppError } = require('../utils/appError');

const parseStrictBoolean = (value, fieldLabel = 'isActive') => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes' || clean === 'active') return true;
    if (clean === 'false' || clean === '0' || clean === 'no' || clean === 'inactive') return false;
  }
  throw new AppError(`${fieldLabel} must be a valid boolean (true or false).`, {
    statusCode: 400,
    code: 'INVALID_BOOLEAN',
    fieldErrors: { [fieldLabel]: `${fieldLabel} must be true or false.` },
  });
};

const parseStrictNumber = (value, { field = 'number', label = 'Value', integer = false, min = 0, fallback = undefined } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    throw new AppError(`${label} is required.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { [field]: `${label} is required.` },
    });
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new AppError(`${label} must be a valid finite number.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { [field]: `${label} must be a valid number.` },
    });
  }
  if (integer && !Number.isInteger(num)) {
    throw new AppError(`${label} must be a whole number.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { [field]: `${label} must be a whole number.` },
    });
  }
  if (num < min) {
    throw new AppError(`${label} cannot be less than ${min}.`, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { [field]: `${label} must be at least ${min}.` },
    });
  }
  return num;
};

/**
 * Normalizes and validates warehouse payload fields uniformly for create and update.
 */
const prepareWarehouseFields = (payload = {}, { existing = null } = {}) => {
  const result = {};
  const fieldErrors = {};

  const targetCountry =
    payload.address?.country?.trim() ||
    existing?.address?.country ||
    'India';

  if (payload.name !== undefined || !existing) {
    const cleanName = normalizeWarehouseName(payload.name);
    if (!cleanName || cleanName.length < 2 || cleanName.length > 100) {
      fieldErrors.name = 'Warehouse name must be between 2 and 100 characters.';
    } else {
      result.name = cleanName;
    }
  }

  if (payload.code !== undefined && payload.code !== null && String(payload.code).trim() !== '') {
    const cleanCode = normalizeWarehouseCode(payload.code);
    if (!/^[A-Z0-9-]+$/.test(cleanCode) || cleanCode.length > 40) {
      fieldErrors.code = 'Warehouse code may only contain uppercase letters, numbers, and hyphens (max 40 chars).';
    } else {
      result.code = cleanCode;
    }
  }

  if (payload.warehouseType !== undefined) {
    result.warehouseType = payload.warehouseType;
  } else if (!existing) {
    result.warehouseType = 'OTHER';
  }

  if (payload.address !== undefined) {
    const sanitized = sanitizeAddress({
      ...(existing?.address ? existing.address.toObject?.() || existing.address : {}),
      ...payload.address,
    });
    const postalErr = validatePostalCodeForCountry(sanitized.postalCode, sanitized.country);
    if (postalErr) {
      fieldErrors['address.postalCode'] = postalErr;
    }
    result.address = sanitized;
    const formatted = formatWarehouseLocation(sanitized, payload.location ?? existing?.location ?? '');
    result.location = formatted;
  } else if (payload.location !== undefined) {
    result.location = String(payload.location || '').trim();
  }

  if (payload.contactNumber !== undefined) {
    const phoneCheck = normalizeAndValidateContactNumber(payload.contactNumber, targetCountry);
    if (!phoneCheck.valid) {
      fieldErrors.contactNumber = phoneCheck.error;
    } else {
      result.contactNumber = phoneCheck.value;
    }
  }

  if (payload.transitLeadTimeDays !== undefined || !existing) {
    const leadVal = payload.transitLeadTimeDays ?? existing?.transitLeadTimeDays ?? 1;
    const parsedLead = Number(leadVal);
    if (!Number.isFinite(parsedLead) || !Number.isInteger(parsedLead) || parsedLead < 0) {
      fieldErrors.transitLeadTimeDays = 'Transfer lead time must be a non-negative whole number.';
    } else {
      result.transitLeadTimeDays = parsedLead;
    }
  }

  if (payload.transferCostPerUnit !== undefined || !existing) {
    const costVal = payload.transferCostPerUnit ?? existing?.transferCostPerUnit ?? 2;
    const parsedCost = Number(costVal);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      fieldErrors.transferCostPerUnit = 'Transfer cost per unit must be a non-negative number.';
    } else {
      result.transferCostPerUnit = parsedCost;
    }
  }

  if (payload.isActive !== undefined) {
    result.isActive = Boolean(payload.isActive);
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMsg = Object.values(fieldErrors)[0];
    throw new AppError(firstMsg, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors,
    });
  }

  // Recompute display location when structured address exists and location wasn't explicitly cleared
  if (!result.location && existing && hasStructuredAddressData(result.address || existing.address)) {
    result.location = formatWarehouseLocation(result.address || existing.address, existing.location);
  }

  return result;
};

const findSimilarWarehouseNames = async ({ companyId, name, excludeId = null }) => {
  const clean = normalizeWarehouseName(name).toLowerCase();
  if (!clean) return [];

  const query = { company: companyId, isArchived: { $ne: true } };
  if (excludeId) query._id = { $ne: excludeId };

  const warehouses = await Warehouse.find(query).select('_id name code').lean();
  const tokens = clean.split(' ').filter((t) => t.length >= 3);

  return warehouses
    .filter((w) => {
      const other = normalizeWarehouseName(w.name).toLowerCase();
      if (other === clean) return true;
      if (other.includes(clean) || clean.includes(other)) return true;
      if (tokens.length > 0) {
        const shared = tokens.filter((t) => other.includes(t));
        return shared.length >= Math.max(2, Math.ceil(tokens.length * 0.7));
      }
      return false;
    })
    .slice(0, 3);
};

const buildWarehouseListFilter = ({ companyId, allowedWarehouseIds = null, queryParams = {} }) => {
  const filter = { company: companyId };

  if (Array.isArray(allowedWarehouseIds) && allowedWarehouseIds.length > 0) {
    filter._id = { $in: allowedWarehouseIds };
  }

  // Archive visibility rules:
  // - archived=only -> only archived
  // - archived=all or includeArchived=true -> active + inactive + archived
  // - default -> non-archived only (isArchived !== true, so legacy docs missing isArchived match)
  const archivedMode = String(queryParams.archived || '').toLowerCase();
  const includeArchived = String(queryParams.includeArchived || '').toLowerCase() === 'true';

  if (archivedMode === 'only') {
    filter.isArchived = true;
  } else if (archivedMode === 'all' || includeArchived) {
    // no archive restriction
  } else {
    filter.isArchived = { $ne: true };
  }

  // Status filter: status=ACTIVE|INACTIVE|ARCHIVED or activeOnly=true or isActive=true|false
  const statusParam = String(queryParams.status || '').toUpperCase();
  const activeOnly = String(queryParams.activeOnly || '').toLowerCase() === 'true';

  if (statusParam === 'ARCHIVED') {
    filter.isArchived = true;
  } else if (statusParam === 'ACTIVE' || activeOnly) {
    filter.isArchived = { $ne: true };
    filter.isActive = true;
  } else if (statusParam === 'INACTIVE') {
    filter.isArchived = { $ne: true };
    filter.isActive = false;
  } else if (queryParams.isActive !== undefined && queryParams.isActive !== '') {
    filter.isActive = String(queryParams.isActive).toLowerCase() === 'true';
  }

  if (queryParams.warehouseType) {
    filter.warehouseType = String(queryParams.warehouseType).toUpperCase();
  }

  if (queryParams.manager) {
    if (queryParams.manager === 'unassigned') {
      filter.manager = null;
    } else {
      filter.manager = queryParams.manager;
    }
  }

  const andClauses = [];

  if (queryParams.state) {
    const escaped = String(queryParams.state).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { 'address.state': { $regex: escaped, $options: 'i' } },
        { location: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (queryParams.city) {
    const escaped = String(queryParams.city).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { 'address.city': { $regex: escaped, $options: 'i' } },
        { location: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (queryParams.search) {
    const escaped = String(queryParams.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escaped) {
      andClauses.push({
        $or: [
          { name: { $regex: escaped, $options: 'i' } },
          { code: { $regex: escaped, $options: 'i' } },
          { location: { $regex: escaped, $options: 'i' } },
          { 'address.city': { $regex: escaped, $options: 'i' } },
          { 'address.state': { $regex: escaped, $options: 'i' } },
        ],
      });
    }
  }

  if (andClauses.length > 0) {
    filter.$and = andClauses;
  }

  return filter;
};

const buildWarehouseSort = (sortBy = 'createdAt', sortOrder = 'desc') => {
  const allowedFields = {
    name: 'name',
    code: 'code',
    warehouseType: 'warehouseType',
    transitLeadTimeDays: 'transitLeadTimeDays',
    transferCostPerUnit: 'transferCostPerUnit',
    isActive: 'isActive',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  };
  const field = allowedFields[sortBy] || 'createdAt';
  const dir = String(sortOrder).toLowerCase() === 'asc' ? 1 : -1;
  return { [field]: dir, _id: dir };
};

module.exports = {
  parseStrictBoolean,
  parseStrictNumber,
  prepareWarehouseFields,
  findSimilarWarehouseNames,
  buildWarehouseListFilter,
  buildWarehouseSort,
};
