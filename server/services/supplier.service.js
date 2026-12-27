const {
  GSTIN_REGEX,
  normalizeSupplierName,
  normalizeSupplierCode,
  sanitizeAddress,
  hasStructuredAddressData,
  formatSupplierLocation,
  validatePostalCodeForCountry,
  normalizeAndValidateContactNumber,
  resolvePaymentTerms,
} = require('../utils/supplierAddress');
const { AppError } = require('../utils/appError');

const prepareSupplierFields = (payload = {}, { existing = null } = {}) => {
  const result = {};
  const fieldErrors = {};

  const targetCountry =
    payload.addressDetails?.country?.trim() ||
    existing?.addressDetails?.country ||
    'India';

  if (payload.name !== undefined || !existing) {
    const cleanName = normalizeSupplierName(payload.name);
    if (!cleanName || cleanName.length < 2 || cleanName.length > 160) {
      fieldErrors.name = 'Supplier name must be between 2 and 160 characters.';
    } else {
      result.name = cleanName;
    }
  }

  if (payload.code !== undefined) {
    const cleanCode = normalizeSupplierCode(payload.code);
    if (cleanCode) {
      if (!/^[A-Z0-9-]+$/.test(cleanCode) || cleanCode.length > 40) {
        fieldErrors.code = 'Supplier code may only contain uppercase letters, numbers, and hyphens (max 40 chars).';
      } else {
        result.code = cleanCode;
      }
    } else if (existing && existing.code && payload.code === '') {
      // Preserve existing code if update omits/sends blank unless explicitly replaced, or allow clear? Rule: "Do not regenerate codes during normal supplier editing. Preserve existing supplier codes."
      result.code = existing.code;
    }
  }

  if (payload.contactPerson !== undefined) {
    result.contactPerson = String(payload.contactPerson || '').trim().replace(/\s+/g, ' ');
  }

  if (payload.email !== undefined) {
    const cleanEmail = String(payload.email || '').trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      fieldErrors.email = 'Enter a valid supplier email address.';
    } else {
      result.email = cleanEmail;
    }
  }

  if (payload.phone !== undefined) {
    const phoneCheck = normalizeAndValidateContactNumber(payload.phone, targetCountry);
    if (!phoneCheck.valid) {
      fieldErrors.phone = phoneCheck.error;
    } else {
      result.phone = phoneCheck.value;
    }
  }

  if (payload.gstin !== undefined) {
    const cleanGstin = String(payload.gstin || '').trim().toUpperCase();
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      fieldErrors.gstin = 'Enter a valid 15-character GSTIN (e.g., 27AABCU9603R1ZM).';
    } else {
      result.gstin = cleanGstin;
    }
  }

  if (payload.addressDetails !== undefined) {
    const sanitized = sanitizeAddress({
      ...(existing?.addressDetails ? existing.addressDetails.toObject?.() || existing.addressDetails : {}),
      ...payload.addressDetails,
    });
    const postalErr = validatePostalCodeForCountry(sanitized.postalCode, sanitized.country);
    if (postalErr) {
      fieldErrors['addressDetails.postalCode'] = postalErr;
    }
    result.addressDetails = sanitized;
    if (hasStructuredAddressData(sanitized)) {
      result.address = formatSupplierLocation(sanitized, payload.address ?? existing?.address ?? '');
    } else if (payload.address !== undefined) {
      result.address = String(payload.address || '').trim();
    } else if (existing?.address && !hasStructuredAddressData(existing?.addressDetails)) {
      result.address = existing.address;
    } else {
      result.address = '';
    }
  } else if (payload.address !== undefined) {
    result.address = String(payload.address || '').trim();
  }

  if (payload.leadTimeDays !== undefined) {
    if (payload.leadTimeDays === null || payload.leadTimeDays === '') {
      result.leadTimeDays = null;
    } else {
      const lead = Number(payload.leadTimeDays);
      if (!Number.isFinite(lead) || !Number.isInteger(lead) || lead < 0) {
        fieldErrors.leadTimeDays = 'Delivery lead time must be 0 or a positive whole number of days.';
      } else {
        result.leadTimeDays = lead;
      }
    }
  }

  if (payload.paymentTermsType !== undefined || payload.paymentTermsDays !== undefined || !existing) {
    const termsRes = resolvePaymentTerms({
      paymentTermsType: payload.paymentTermsType,
      paymentTermsDays: payload.paymentTermsDays,
      existing,
    });
    if (!termsRes.valid) {
      fieldErrors.paymentTermsDays = termsRes.error;
    } else {
      result.paymentTermsType = termsRes.paymentTermsType;
      result.paymentTermsDays = termsRes.paymentTermsDays;
    }
  }

  if (payload.preferredPaymentMethod !== undefined) {
    result.preferredPaymentMethod = payload.preferredPaymentMethod || '';
  }

  if (payload.notes !== undefined) {
    const notes = String(payload.notes || '').trim();
    if (notes.length > 1000) {
      fieldErrors.notes = 'Notes must be 1000 characters or fewer.';
    } else {
      result.notes = notes;
    }
  }

  if (payload.status !== undefined) {
    result.status = payload.status;
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(Object.values(fieldErrors)[0], {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors,
    });
  }

  return result;
};

const buildSupplierListFilter = ({ companyId, queryParams = {} }) => {
  const filter = { company: companyId };

  const statusParam = String(queryParams.status || '').toUpperCase();
  const activeOnly = String(queryParams.activeOnly || '').toLowerCase() === 'true';
  const includeArchived = String(queryParams.includeArchived || '').toLowerCase() === 'true';

  if (activeOnly || statusParam === 'ACTIVE') {
    filter.status = 'ACTIVE';
  } else if (statusParam === 'INACTIVE') {
    filter.status = 'INACTIVE';
  } else if (statusParam === 'ARCHIVED') {
    filter.status = 'ARCHIVED';
  } else if (statusParam === 'ALL' && includeArchived) {
    // all statuses
  } else if (!statusParam && includeArchived) {
    // all statuses
  } else {
    filter.status = { $ne: 'ARCHIVED' };
  }

  const andClauses = [];

  if (queryParams.state) {
    const escaped = String(queryParams.state).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { 'addressDetails.state': { $regex: escaped, $options: 'i' } },
        { address: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (queryParams.city) {
    const escaped = String(queryParams.city).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { 'addressDetails.city': { $regex: escaped, $options: 'i' } },
        { address: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (queryParams.search && String(queryParams.search).trim()) {
    const escaped = String(queryParams.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    andClauses.push({
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { code: { $regex: escaped, $options: 'i' } },
        { contactPerson: { $regex: escaped, $options: 'i' } },
        { phone: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { gstin: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (andClauses.length > 0) {
    filter.$and = andClauses;
  }

  return filter;
};

const buildSupplierSort = (sortBy = 'createdAt', sortOrder = 'desc') => {
  const allowed = {
    name: 'name',
    code: 'code',
    leadTimeDays: 'leadTimeDays',
    paymentTermsDays: 'paymentTermsDays',
    status: 'status',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  };
  const field = allowed[sortBy] || 'createdAt';
  const dir = String(sortOrder).toLowerCase() === 'asc' ? 1 : -1;
  return { [field]: dir, _id: dir };
};

module.exports = {
  prepareSupplierFields,
  buildSupplierListFilter,
  buildSupplierSort,
};
