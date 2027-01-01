const { accessChanged } = require('../sockets/events');
const asyncHandler = require('express-async-handler');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Invitation = require('../models/Invitation');
const Warehouse = require('../models/Warehouse');
const User = require('../models/User');
const TeamActivity = require('../models/TeamActivity');

const { runWithTransaction } = require('../services/inventory.service');
const { storeValidatedMediaAsset } = require('../services/mediaStorage.service');
const { AppError } = require('../utils/appError');
const { sanitizeCompanyForViewer } = require('../utils/companySanitizer');
const { recordCompanyActivity } = require('../utils/activityLogger');
const {
  getPermissionCatalogForClient,
  hasPermission,
  normalizeRole,
} = require('../utils/permissionService');
const {
  PAN_REGEX,
  IFSC_REGEX,
  UPI_ID_REGEX,
  validateGSTIN,
  validateIndianMobile,
  validateEmailAddress,
  validateIndianPincode,
} = require('../utils/indianTaxAndValidation');
const { sanitizePrefix } = require('../services/documentNumber.service');
const { respondWithCache, getSanitizedCacheDiagnostics } = require('../middleware/cache.middleware');
const { CACHE_GROUPS, invalidateByMutation } = require('../services/cache/cache.service');
const {
  TRACKING_MODES,
  INDUSTRY_PRESETS,
  isValidIndustryPreset,
  isValidTrackingMode,
  getPresetDefinition,
  resolveSettingsForNewCompany,
} = require('../config/industryPresets');

// @desc    Get available industry presets & tracking mode metadata
// @route   GET /api/v1/companies/presets
// @access  Private
const getIndustryPresets = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    companyId: 'global',
    scope: { scopeType: 'global' },
    module: 'company',
    resource: 'presets',
    group: CACHE_GROUPS.COMPANY_METADATA,
    ttlSeconds: 1800,
    query: {},
    loader: async () => ({
      presets: Object.values(INDUSTRY_PRESETS),
      trackingModes: Object.values(TRACKING_MODES),
    }),
  });
});

// @desc    Create a new company and assign creator as COMPANY_ADMIN
// @route   POST /api/v1/companies
// @access  Private
const createCompany = asyncHandler(async (req, res) => {
  const { name, code, settings } = req.body;

  if (!name || !name.trim()) {
    res.status(400);
    throw new Error('Company name is required');
  }

  if (settings?.valuationMethod && settings.valuationMethod !== 'FIFO') {
    res.status(400);
    throw new Error('Only FIFO inventory valuation method is supported');
  }

  if (settings?.industryPreset && !isValidIndustryPreset(settings.industryPreset)) {
    res.status(400);
    throw new Error(`Invalid industry preset '${settings.industryPreset}'`);
  }

  const resolvedSettings = resolveSettingsForNewCompany(settings || {});

  // Generate code if missing
  const generatedCode = (code || name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)).toUpperCase();

  const existingCompany = await Company.findOne({ code: generatedCode });
  if (existingCompany) {
    res.status(400);
    throw new Error(`Company code '${generatedCode}' is already taken. Please choose another.`);
  }

  try {
    // Ensure namespaces and indexes finish initializing before opening a multi-document transaction
    await Company.createCollection().catch(() => {});
    await Membership.createCollection().catch(() => {});
    await Company.init().catch(() => {});
    await Membership.init().catch(() => {});

    const result = await runWithTransaction(async (session) => {
      const company = new Company({
        name: name.trim(),
        code: generatedCode,
        createdBy: req.user._id,
        settings: resolvedSettings
      });
      if (session) {
        await company.save({ session });
      } else {
        await company.save();
      }

      const membership = new Membership({
        userId: req.user._id,
        companyId: company._id,
        role: 'COMPANY_ADMIN',
        status: 'ACTIVE',
        warehouseIds: [] // Unrestricted access for admin
      });
      if (session) {
        await membership.save({ session });
      } else {
        await membership.save();
      }

      return { company, membership };
    });

    await recordCompanyActivity({
      companyId: result.company._id,
      actorUser: req.user,
      actorRole: 'COMPANY_ADMIN',
      membership: result.membership,
      action: 'COMPANY_CREATED',
      resourceType: 'Company',
      resourceId: result.company._id,
      requestId: req.requestId || '',
      details: { code: result.company.code },
    });

    res.status(201).json({
      message: 'Company created successfully',
      company: result.company,
      membership: result.membership
    });
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }
});

const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

const recordTeamActivity = async ({
  companyId,
  actorUser,
  membership = null,
  targetUser = null,
  targetEmail = '',
  targetName = '',
  action,
  details = {},
  reason = '',
}) => {
  try {
    await TeamActivity.create({
      company: companyId,
      actor: actorUser?._id || null,
      actorName: actorUser?.name || '',
      actorEmail: actorUser?.email || '',
      targetMembership: membership?._id || null,
      targetUser: targetUser?._id || membership?.userId?._id || membership?.userId || null,
      targetEmail: targetEmail || targetUser?.email || membership?.userId?.email || '',
      targetName: targetName || targetUser?.name || membership?.userId?.name || '',
      action,
      details,
      reason: reason || '',
    });
  } catch {
    // Non-blocking audit logging
  }
};

const assertNotLastActiveAdmin = async (companyId, targetMembership, actionWord = 'modify') => {
  if (!targetMembership || targetMembership.role !== 'COMPANY_ADMIN' || targetMembership.status !== 'ACTIVE') {
    return;
  }
  const activeAdminCount = await Membership.countDocuments({
    companyId,
    role: 'COMPANY_ADMIN',
    status: 'ACTIVE',
  });
  if (activeAdminCount <= 1) {
    throw new AppError(`Cannot ${actionWord} the last active Company Admin.`, {
      statusCode: 400,
      code: 'LAST_COMPANY_ADMIN_PROTECTED',
    });
  }
};

const resolveWarehouseAssignments = async ({ warehouseAccessMode, warehouseIds, companyId }) => {
  const rawList = Array.isArray(warehouseIds) ? [...new Set(warehouseIds.map((id) => String(id).trim()).filter(Boolean))] : [];
  const mode = warehouseAccessMode || (rawList.length > 0 ? 'SELECTED' : 'ALL');

  if (!['ALL', 'SELECTED'].includes(mode)) {
    throw new AppError('Invalid warehouse access mode.', { statusCode: 400, code: 'INVALID_ACCESS_MODE' });
  }

  if (mode === 'SELECTED' && rawList.length === 0) {
    throw new AppError('Select at least one warehouse when Restricted Warehouse Access is chosen.', {
      statusCode: 400,
      code: 'WAREHOUSES_REQUIRED',
      fieldErrors: { warehouseIds: 'Select at least one warehouse.' },
    });
  }

  if (mode === 'ALL') {
    return { warehouseAccessMode: 'ALL', warehouseIds: [] };
  }

  for (const wid of rawList) {
    if (!mongoose.Types.ObjectId.isValid(wid)) {
      throw new AppError('One or more selected warehouses are invalid.', { statusCode: 400, code: 'INVALID_WAREHOUSE_ID' });
    }
  }

  const validWarehouses = await Warehouse.find({
    _id: { $in: rawList },
    isArchived: { $ne: true },
    $or: [{ company: companyId }, { owner: companyId }],
  })
    .select('_id')
    .lean();

  if (validWarehouses.length !== rawList.length) {
    throw new AppError('One or more selected warehouses do not belong to this company.', {
      statusCode: 400,
      code: 'INVALID_WAREHOUSE_SELECTION',
      fieldErrors: { warehouseIds: 'One or more selected warehouses do not belong to this company.' },
    });
  }

  return { warehouseAccessMode: 'SELECTED', warehouseIds: rawList };
};

// @desc    Get current company details and user membership
// @route   GET /api/v1/companies/current
// @access  Private (Requires Company)
const getCurrentCompany = asyncHandler(async (req, res) => {
  const viewerRole = req.membership ? req.membership.role : req.user?.role;
  res.json({
    company: sanitizeCompanyForViewer(req.company, viewerRole),
    membership: req.membership
  });
});

// @desc    Update company settings
// @route   PUT /api/v1/companies/current
// @access  Private (COMPANY_ADMIN only)
const updateCompanySettings = asyncHandler(async (req, res) => {
  const {
    name,
    code: submittedCode,
    gstin,
    address,
    city,
    state,
    pincode,
    phone,
    alternatePhone,
    email,
    businessCategory,
    businessConstitution,
    contactPerson,
    registeredAddress,
    sameAsRegisteredAddress,
    billingAddress,
    settings,
    billingSettings,
    applyPresetDefaults,
  } = req.body;
  const company = await Company.findById(req.company._id);

  if (!company) {
    throw new AppError('Company not found.', { statusCode: 404, code: 'COMPANY_NOT_FOUND' });
  }

  if (submittedCode !== undefined && submittedCode.trim().toUpperCase() !== company.code) {
    throw new AppError('Company code cannot be changed after creation because it uniquely identifies records.', {
      statusCode: 400,
      code: 'COMPANY_CODE_IMMUTABLE',
      fieldErrors: { code: 'Company code is permanent and read-only.' },
    });
  }

  if (settings?.valuationMethod && settings.valuationMethod !== 'FIFO') {
    throw new AppError('Only FIFO inventory valuation method is supported.', { statusCode: 400, code: 'UNSUPPORTED_VALUATION' });
  }

  if (settings?.industryPreset && !isValidIndustryPreset(settings.industryPreset)) {
    throw new AppError(`Invalid industry preset '${settings.industryPreset}'.`, { statusCode: 400, code: 'INVALID_PRESET' });
  }

  if (settings?.defaultProductTrackingMode && !isValidTrackingMode(settings.defaultProductTrackingMode)) {
    throw new AppError(`Invalid default product tracking mode '${settings.defaultProductTrackingMode}'.`, {
      statusCode: 400,
      code: 'INVALID_TRACKING_MODE',
    });
  }

  const resolvedRegAddr = registeredAddress
    ? { ...(company.registeredAddress?.toObject?.() || company.registeredAddress || {}), ...registeredAddress }
    : (company.registeredAddress?.toObject?.() || company.registeredAddress || {});

  const nextState =
    registeredAddress?.state !== undefined
      ? String(registeredAddress.state || '').trim()
      : state !== undefined
      ? String(state || '').trim()
      : resolvedRegAddr.state || company.state;

  const nextGstin = gstin !== undefined ? String(gstin || '').trim().toUpperCase() : company.gstin;
  const fieldErrors = {};

  if (billingSettings?.gstRegistrationStatus === 'REGISTERED' && !nextGstin) {
    fieldErrors.gstin = 'GSTIN is required when GST registration status is Registered.';
  }

  if (gstin !== undefined && nextGstin) {
    const gstCheck = validateGSTIN(nextGstin, { billingState: nextState });
    if (!gstCheck.valid) fieldErrors.gstin = gstCheck.error;
  }

  const effectivePin =
    registeredAddress?.pincode !== undefined
      ? String(registeredAddress.pincode || '').trim()
      : pincode !== undefined
      ? String(pincode || '').trim()
      : '';
  if (effectivePin) {
    const pinCheck = validateIndianPincode(effectivePin);
    if (!pinCheck.valid) fieldErrors.pincode = pinCheck.error;
  }

  if (billingAddress?.pincode && String(billingAddress.pincode).trim()) {
    const billPinCheck = validateIndianPincode(String(billingAddress.pincode).trim());
    if (!billPinCheck.valid) fieldErrors['billingAddress.pincode'] = billPinCheck.error;
  }

  if (phone !== undefined && String(phone).trim()) {
    const phoneCheck = validateIndianMobile(String(phone).trim());
    if (!phoneCheck.valid) fieldErrors.phone = phoneCheck.error;
  }
  if (alternatePhone !== undefined && String(alternatePhone).trim()) {
    const altCheck = validateIndianMobile(String(alternatePhone).trim());
    if (!altCheck.valid) fieldErrors.alternatePhone = altCheck.error;
  }
  if (email !== undefined && String(email).trim()) {
    const emailCheck = validateEmailAddress(String(email).trim());
    if (!emailCheck.valid) fieldErrors.email = emailCheck.error;
  }

  if (settings?.defaultWarehouseId) {
    const wh = await Warehouse.findOne({
      _id: settings.defaultWarehouseId,
      company: company._id,
      isActive: true,
      isArchived: { $ne: true },
    })
      .select('_id')
      .lean();
    if (!wh) {
      fieldErrors['settings.defaultWarehouseId'] = 'Default warehouse must be an active warehouse in your company.';
    }
  }

  if (billingSettings) {
    const panVal = billingSettings.pan !== undefined ? String(billingSettings.pan || '').trim().toUpperCase() : '';
    if (panVal && !PAN_REGEX.test(panVal)) {
      fieldErrors['billingSettings.pan'] = 'Enter a valid 10-character PAN (e.g., ABCDE1234F).';
    }
    const cinVal = billingSettings.cin !== undefined ? String(billingSettings.cin || '').trim().toUpperCase() : '';
    if (cinVal && !CIN_REGEX.test(cinVal)) {
      fieldErrors['billingSettings.cin'] = 'Enter a valid 21-character CIN (e.g., U12345MH2020PTC123456).';
    }
    const websiteVal = billingSettings.website !== undefined ? String(billingSettings.website || '').trim() : '';
    if (websiteVal && !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(websiteVal)) {
      fieldErrors['billingSettings.website'] = 'Website URL must start with http:// or https://.';
    }
    const ifscVal = billingSettings.bankDetails?.ifsc !== undefined ? String(billingSettings.bankDetails.ifsc || '').trim().toUpperCase() : '';
    if (ifscVal && !IFSC_REGEX.test(ifscVal)) {
      fieldErrors['billingSettings.bankDetails.ifsc'] = 'Enter a valid 11-character IFSC code (e.g., HDFC0001234).';
    }
    const upiVal = billingSettings.bankDetails?.upiId !== undefined ? String(billingSettings.bankDetails.upiId || '').trim() : '';
    if (upiVal && !UPI_ID_REGEX.test(upiVal)) {
      fieldErrors['billingSettings.bankDetails.upiId'] = 'Enter a valid UPI ID (e.g., business@bank).';
    }
    const acctNum = billingSettings.bankDetails?.accountNumber !== undefined ? String(billingSettings.bankDetails.accountNumber || '').trim() : undefined;
    const confirmAcct = billingSettings.bankDetails?.confirmAccountNumber !== undefined ? String(billingSettings.bankDetails.confirmAccountNumber || '').trim() : undefined;
    if (acctNum !== undefined && confirmAcct !== undefined && acctNum !== confirmAcct) {
      fieldErrors['billingSettings.bankDetails.confirmAccountNumber'] = 'Bank account number and confirmation must match.';
    }
  }

  const errKeys = Object.keys(fieldErrors);
  if (errKeys.length > 0) {
    throw new AppError(fieldErrors[errKeys[0]], {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors,
    });
  }

  if (name) company.name = name.trim();
  if (gstin !== undefined) company.gstin = nextGstin;
  if (businessCategory !== undefined) company.businessCategory = String(businessCategory || '').trim();
  if (businessConstitution !== undefined) company.businessConstitution = String(businessConstitution || '').trim();
  if (contactPerson !== undefined) company.contactPerson = String(contactPerson || '').trim();

  if (registeredAddress !== undefined) {
    const cleanReg = {
      addressLine1: String(registeredAddress.addressLine1 || '').trim(),
      addressLine2: String(registeredAddress.addressLine2 || '').trim(),
      landmark: String(registeredAddress.landmark || '').trim(),
      city: String(registeredAddress.city || '').trim(),
      district: String(registeredAddress.district || '').trim(),
      state: String(registeredAddress.state || '').trim(),
      stateCode: String(registeredAddress.stateCode || '').trim(),
      pincode: String(registeredAddress.pincode || '').trim(),
      country: String(registeredAddress.country || 'India').trim() || 'India',
    };
    company.registeredAddress = cleanReg;
    company.address = [cleanReg.addressLine1, cleanReg.addressLine2, cleanReg.landmark].filter(Boolean).join(', ');
    company.city = cleanReg.city;
    company.state = cleanReg.state;
    company.pincode = cleanReg.pincode;
  } else {
    if (address !== undefined) company.address = address.trim();
    if (city !== undefined) company.city = city.trim();
    if (state !== undefined) company.state = state.trim();
    if (pincode !== undefined) company.pincode = pincode.trim();
  }

  if (sameAsRegisteredAddress !== undefined) {
    company.sameAsRegisteredAddress = Boolean(sameAsRegisteredAddress);
  }
  if (billingAddress !== undefined) {
    company.billingAddress = {
      addressLine1: String(billingAddress.addressLine1 || '').trim(),
      addressLine2: String(billingAddress.addressLine2 || '').trim(),
      landmark: String(billingAddress.landmark || '').trim(),
      city: String(billingAddress.city || '').trim(),
      district: String(billingAddress.district || '').trim(),
      state: String(billingAddress.state || '').trim(),
      stateCode: String(billingAddress.stateCode || '').trim(),
      pincode: String(billingAddress.pincode || '').trim(),
      country: String(billingAddress.country || 'India').trim() || 'India',
    };
  }

  if (phone !== undefined) company.phone = phone.trim();
  if (alternatePhone !== undefined) company.alternatePhone = String(alternatePhone || '').trim();
  if (email !== undefined) company.email = email.trim();

  if (settings) {
    const currentSettings = company.settings?.toObject ? company.settings.toObject() : { ...company.settings };
    const nextPreset = settings.industryPreset || currentSettings.industryPreset || 'CUSTOM';
    const presetChanged = settings.industryPreset && settings.industryPreset !== currentSettings.industryPreset;
    const presetDefaults = applyPresetDefaults ? getPresetDefinition(nextPreset).defaults : {};

    company.settings = {
      ...currentSettings,
      ...presetDefaults,
      ...settings,
      defaultWarehouseId: settings.defaultWarehouseId === '' ? null : (settings.defaultWarehouseId ?? currentSettings.defaultWarehouseId ?? null),
      industryPreset: nextPreset,
      ...(presetChanged ? { presetUpdatedAt: new Date() } : {}),
    };
  }

  if (billingSettings) {
    const existingBs = company.billingSettings?.toObject ? company.billingSettings.toObject() : (company.billingSettings || {});
    const existingBank = existingBs.bankDetails || {};
    const existingPaySettings = existingBs.paymentSettings || {};
    const existingBrand = existingBs.branding || {};

    let nextBank = existingBank;
    if (billingSettings.bankDetails) {
      const { confirmAccountNumber: _ignoredConfirm, ...restBank } = billingSettings.bankDetails;
      nextBank = { ...existingBank, ...restBank };
    }
    if (nextBank.ifsc) nextBank.ifsc = String(nextBank.ifsc).trim().toUpperCase();
    if (nextBank.upiId) nextBank.upiId = String(nextBank.upiId).trim();

    const nextPaySettings = billingSettings.paymentSettings
      ? { ...existingPaySettings, ...billingSettings.paymentSettings }
      : existingPaySettings;

    // Never allow client JSON payload to overwrite immutable asset IDs/URLs directly
    const nextBrand = billingSettings.branding
      ? {
          ...existingBrand,
          ...(billingSettings.branding.accentColor !== undefined ? { accentColor: billingSettings.branding.accentColor } : {}),
          ...(billingSettings.branding.showLogoOnInvoice !== undefined ? { showLogoOnInvoice: Boolean(billingSettings.branding.showLogoOnInvoice) } : {}),
          ...(billingSettings.branding.footerMessage !== undefined ? { footerMessage: billingSettings.branding.footerMessage } : {}),
        }
      : existingBrand;

    company.billingSettings = {
      ...existingBs,
      ...billingSettings,
      ...(billingSettings.invoicePrefix !== undefined
        ? { invoicePrefix: sanitizePrefix(billingSettings.invoicePrefix, 'KF') }
        : {}),
      ...(billingSettings.purchaseOrderPrefix !== undefined
        ? { purchaseOrderPrefix: sanitizePrefix(billingSettings.purchaseOrderPrefix, 'PO') }
        : {}),
      ...(billingSettings.receiptPrefix !== undefined
        ? { receiptPrefix: sanitizePrefix(billingSettings.receiptPrefix, 'RC') }
        : {}),
      ...(billingSettings.deliveryPrefix !== undefined
        ? { deliveryPrefix: sanitizePrefix(billingSettings.deliveryPrefix, 'DO') }
        : {}),
      ...(billingSettings.pan !== undefined ? { pan: String(billingSettings.pan || '').trim().toUpperCase() } : {}),
      ...(billingSettings.cin !== undefined ? { cin: String(billingSettings.cin || '').trim().toUpperCase() } : {}),
      bankDetails: nextBank,
      paymentSettings: nextPaySettings,
      branding: nextBrand,
    };
  }

  await company.save();

  await recordCompanyActivity({
    companyId: company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: 'COMPANY_SETTINGS_UPDATED',
    resourceType: 'Company',
    resourceId: company._id,
    requestId: req.requestId || '',
  });

  await invalidateByMutation(req, 'COMPANY_CHANGED');

  res.json({
    message: 'Company settings updated successfully',
    company: sanitizeCompanyForViewer(company, 'COMPANY_ADMIN'),
  });
});

// @desc    Upload company brand asset (logo, signature, or stamp)
// @route   POST /api/v1/companies/current/assets
// @access  Private (COMPANY_ADMIN only)
const uploadCompanyAsset = asyncHandler(async (req, res) => {
  const { kind = 'COMPANY_LOGO', fileName, dataUrl, dataBase64, mimeType } = req.body;
  if (!['COMPANY_LOGO', 'COMPANY_SIGNATURE', 'COMPANY_STAMP'].includes(kind)) {
    throw new AppError('Invalid company asset type.', { statusCode: 400, code: 'INVALID_ASSET_KIND' });
  }

  const company = await Company.findById(req.company._id);
  if (!company) {
    throw new AppError('Company not found.', { statusCode: 404, code: 'COMPANY_NOT_FOUND' });
  }

  const stored = await storeValidatedMediaAsset({
    companyId: company._id,
    userId: req.user._id,
    kind,
    fileName: req.file?.originalname || fileName || `${kind.toLowerCase()}.png`,
    fileBuffer: req.file?.buffer || null,
    dataUrl,
    dataBase64,
    mimeType: req.file?.mimetype || mimeType,
  });

  if (!company.billingSettings) company.billingSettings = {};
  if (!company.billingSettings.branding) company.billingSettings.branding = {};

  if (kind === 'COMPANY_LOGO') {
    company.billingSettings.branding.logoUrl = stored.url;
    company.billingSettings.branding.logoAssetId = stored.assetId;
  } else if (kind === 'COMPANY_SIGNATURE') {
    company.billingSettings.branding.signatureUrl = stored.url;
    company.billingSettings.branding.signatureAssetId = stored.assetId;
  } else if (kind === 'COMPANY_STAMP') {
    company.billingSettings.branding.stampUrl = stored.url;
    company.billingSettings.branding.stampAssetId = stored.assetId;
  }

  await company.save();
  await invalidateByMutation(req, 'COMPANY_CHANGED');
  res.status(201).json({
    message: 'Company asset uploaded successfully.',
    kind,
    asset: stored,
    company: sanitizeCompanyForViewer(company, 'COMPANY_ADMIN'),
  });
});

// @desc    Remove active company brand asset reference (preserves historical invoice assets)
// @route   DELETE /api/v1/companies/current/assets/:kind
// @access  Private (COMPANY_ADMIN only)
const removeCompanyAsset = asyncHandler(async (req, res) => {
  const { kind } = req.params;
  if (!['COMPANY_LOGO', 'COMPANY_SIGNATURE', 'COMPANY_STAMP'].includes(kind)) {
    throw new AppError('Invalid company asset type.', { statusCode: 400, code: 'INVALID_ASSET_KIND' });
  }

  const company = await Company.findById(req.company._id);
  if (!company) {
    throw new AppError('Company not found.', { statusCode: 404, code: 'COMPANY_NOT_FOUND' });
  }

  if (company.billingSettings?.branding) {
    if (kind === 'COMPANY_LOGO') {
      company.billingSettings.branding.logoUrl = '';
      company.billingSettings.branding.logoAssetId = null;
    } else if (kind === 'COMPANY_SIGNATURE') {
      company.billingSettings.branding.signatureUrl = '';
      company.billingSettings.branding.signatureAssetId = null;
    } else if (kind === 'COMPANY_STAMP') {
      company.billingSettings.branding.stampUrl = '';
      company.billingSettings.branding.stampAssetId = null;
    }
    await company.save();
    await invalidateByMutation(req, 'COMPANY_CHANGED');
  }

  res.json({
    message: 'Asset removed from active company settings.',
    kind,
    company: sanitizeCompanyForViewer(company, 'COMPANY_ADMIN'),
  });
});

// @desc    List all company members
// @route   GET /api/v1/companies/members
// @access  Private (COMPANY_ADMIN, MANAGER)
const getCompanyMembers = asyncHandler(async (req, res) => {
  const { resolveUserAvatarDelivery } = require('./upload.controller');
  const members = await Membership.find({ companyId: req.company._id })
    .populate('userId', 'name displayName email phone avatarUrl avatar lastLoginAt role')
    .populate('warehouseIds', 'name code location')
    .populate('removalRequest.requestedBy', 'name email role')
    .sort({ createdAt: -1 });

  const enriched = members.map((m) => {
    const obj = m.toObject ? m.toObject() : { ...m };
    if (obj.userId && typeof obj.userId === 'object') {
      const resolvedAvatar = resolveUserAvatarDelivery(obj.userId);
      obj.userId = {
        ...obj.userId,
        avatarUrl: resolvedAvatar.url,
        avatar: resolvedAvatar,
      };
    }
    return obj;
  });

  res.json(enriched);
});

// @desc    Atomic unified member update (role, warehouse access, employee metadata)
// @route   PUT /api/v1/companies/members/:id
// @access  Private (COMPANY_ADMIN only)
const updateMember = asyncHandler(async (req, res) => {
  const {
    role,
    warehouseAccessMode,
    warehouseIds,
    employeeId,
    designation,
    businessPhone,
  } = req.body;

  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  }).populate('userId', 'name displayName email phone avatarUrl lastLoginAt role');

  if (!membership) {
    throw new AppError('Team member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  const prevRole = membership.role;
  const prevWarehouseIds = (membership.warehouseIds || []).map((w) => String(w));
  const prevAccessMode = membership.warehouseAccessMode || (prevWarehouseIds.length > 0 ? 'SELECTED' : 'ALL');

  if (role !== undefined) {
    if (!['WORKER', 'MANAGER', 'COMPANY_ADMIN'].includes(role)) {
      throw new AppError('Invalid role specified.', { statusCode: 400, code: 'INVALID_ROLE' });
    }
    if (membership.role === 'COMPANY_ADMIN' && role !== 'COMPANY_ADMIN') {
      await assertNotLastActiveAdmin(req.company._id, membership, 'demote');
    }
    membership.role = role;
  }

  if (warehouseAccessMode !== undefined || warehouseIds !== undefined) {
    const resolved = await resolveWarehouseAssignments({
      warehouseAccessMode,
      warehouseIds,
      companyId: req.company._id,
    });
    membership.warehouseAccessMode = resolved.warehouseAccessMode;
    membership.warehouseIds = resolved.warehouseIds;
    if (
      resolved.warehouseAccessMode === 'SELECTED' &&
      membership.preferences?.defaultWarehouseId &&
      !resolved.warehouseIds.some((id) => String(id) === String(membership.preferences.defaultWarehouseId))
    ) {
      membership.preferences.defaultWarehouseId = null;
    }
  }

  if (employeeId !== undefined) {
    const cleanEmpId = String(employeeId || '').trim().toUpperCase();
    if (cleanEmpId) {
      const dupEmp = await Membership.findOne({
        companyId: req.company._id,
        employeeId: cleanEmpId,
        _id: { $ne: membership._id },
      })
        .select('_id')
        .lean();
      if (dupEmp) {
        throw new AppError(`Employee ID "${cleanEmpId}" is already assigned to another team member.`, {
          statusCode: 409,
          code: 'DUPLICATE_EMPLOYEE_ID',
          fieldErrors: { employeeId: `Employee ID "${cleanEmpId}" is already used in your company.` },
        });
      }
    }
    membership.employeeId = cleanEmpId;
  }

  if (designation !== undefined) {
    membership.designation = String(designation || '').trim();
  }

  if (businessPhone !== undefined) {
    const cleanBizPhone = String(businessPhone || '').trim();
    if (cleanBizPhone) {
      const check = validateIndianMobile(cleanBizPhone);
      if (!check.valid) {
        throw new AppError(check.error, {
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          fieldErrors: { businessPhone: check.error },
        });
      }
      membership.businessPhone = check.normalized || cleanBizPhone;
    } else {
      membership.businessPhone = '';
    }
  }

  await membership.save();

  const populated = await Membership.findById(membership._id)
    .populate('userId', 'name displayName email phone avatarUrl lastLoginAt role')
    .populate('warehouseIds', 'name code location')
    .populate('removalRequest.requestedBy', 'name email role');

  const roleChanged = prevRole !== membership.role;
  const nextIds = (membership.warehouseIds || []).map((w) => String(w));
  const whChanged =
    prevAccessMode !== membership.warehouseAccessMode ||
    JSON.stringify([...prevWarehouseIds].sort()) !== JSON.stringify([...nextIds].sort());

  if (roleChanged) {
    await recordTeamActivity({
      companyId: req.company._id,
      actorUser: req.user,
      membership: populated,
      action: 'ROLE_CHANGED',
      details: { fromRole: prevRole, toRole: membership.role },
    });
  }
  if (whChanged) {
    await recordTeamActivity({
      companyId: req.company._id,
      actorUser: req.user,
      membership: populated,
      action: 'WAREHOUSE_ACCESS_CHANGED',
      details: { warehouseAccessMode: membership.warehouseAccessMode, warehouseCount: nextIds.length },
    });
  }
  if (!roleChanged && !whChanged) {
    await recordTeamActivity({
      companyId: req.company._id,
      actorUser: req.user,
      membership: populated,
      action: 'MEMBER_UPDATED',
      details: { employeeId: membership.employeeId, designation: membership.designation },
    });
  }

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);

  res.json({ message: 'Member updated successfully.', membership: populated });
});

// @desc    Update member role (legacy endpoint preserved cleanly)
// @route   PUT /api/v1/companies/members/:id/role
// @access  Private (COMPANY_ADMIN only)
const updateMemberRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  const normalizedNextRole = normalizeRole(role);
  if (!normalizedNextRole || !['WORKER', 'MANAGER', 'COMPANY_ADMIN'].includes(normalizedNextRole)) {
    throw new AppError('Invalid role specified.', { statusCode: 400, code: 'INVALID_ROLE' });
  }

  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  if (normalizeRole(membership.role) === 'COMPANY_ADMIN' && normalizedNextRole !== 'COMPANY_ADMIN') {
    await assertNotLastActiveAdmin(req.company._id, membership, 'demote');
  }

  const prevRole = membership.role;
  membership.role = normalizedNextRole;
  await membership.save();

  if (prevRole !== normalizedNextRole) {
    await recordTeamActivity({
      companyId: req.company._id,
      actorUser: req.user,
      membership,
      action: 'ROLE_CHANGED',
      details: { fromRole: prevRole, toRole: normalizedNextRole },
    });
  }

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);

  res.json({ message: 'Member role updated', membership });
});

// @desc    Update member warehouse permissions (legacy endpoint preserved cleanly)
// @route   PUT /api/v1/companies/members/:id/warehouses
// @access  Private (COMPANY_ADMIN only)
const updateMemberWarehouses = asyncHandler(async (req, res) => {
  const { warehouseIds, warehouseAccessMode } = req.body;

  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  const resolved = await resolveWarehouseAssignments({
    warehouseAccessMode,
    warehouseIds,
    companyId: req.company._id,
  });

  membership.warehouseAccessMode = resolved.warehouseAccessMode;
  membership.warehouseIds = resolved.warehouseIds;
  if (
    resolved.warehouseAccessMode === 'SELECTED' &&
    membership.preferences?.defaultWarehouseId &&
    !resolved.warehouseIds.some((id) => String(id) === String(membership.preferences.defaultWarehouseId))
  ) {
    membership.preferences.defaultWarehouseId = null;
  }
  await membership.save();

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership,
    action: 'WAREHOUSE_ACCESS_CHANGED',
    details: { warehouseAccessMode: membership.warehouseAccessMode, warehouseCount: resolved.warehouseIds.length },
  });

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);

  res.json({ message: 'Warehouse permissions updated', membership });
});

// @desc    Suspend or activate member
// @route   PUT /api/v1/companies/members/:id/status
// @access  Private (COMPANY_ADMIN only)
const updateMemberStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
    throw new AppError('Invalid status specified.', { statusCode: 400, code: 'INVALID_STATUS' });
  }

  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  if (membership.userId._id.toString() === req.user._id.toString()) {
    throw new AppError('Cannot suspend your own account.', { statusCode: 400, code: 'SELF_SUSPEND_FORBIDDEN' });
  }

  if (status === 'SUSPENDED') {
    await assertNotLastActiveAdmin(req.company._id, membership, 'suspend');
  }

  membership.status = status;
  await membership.save();

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership,
    action: status === 'SUSPENDED' ? 'MEMBER_SUSPENDED' : 'MEMBER_REACTIVATED',
  });

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);

  res.json({ message: `Member status updated to ${status}`, membership });
});

// @desc    Remove member from company
// @route   DELETE /api/v1/companies/members/:id
// @access  Private (COMPANY_ADMIN only)
const removeMember = asyncHandler(async (req, res) => {
  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  if (membership.userId._id.toString() === req.user._id.toString()) {
    throw new AppError('Cannot remove yourself from the company.', { statusCode: 400, code: 'SELF_REMOVE_FORBIDDEN' });
  }

  await assertNotLastActiveAdmin(req.company._id, membership, 'remove');

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership,
    action: 'MEMBER_REMOVED',
  });

  await membership.deleteOne();
  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);
  res.json({ message: 'Member removed from company' });
});

// @desc    Create an employee invitation
// @route   POST /api/v1/companies/invitations
// @access  Private (COMPANY_ADMIN only)
const createInvitation = asyncHandler(async (req, res) => {
  const { email, role = 'WORKER', warehouseIds = [], warehouseAccessMode, expiresInDays = 7 } = req.body;

  if (!email || !email.trim()) {
    throw new AppError('Invited email address is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { email: 'Invited email address is required.' },
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const emailCheck = validateEmailAddress(normalizedEmail);
  if (!emailCheck.valid) {
    throw new AppError(emailCheck.error, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { email: emailCheck.error },
    });
  }

  if (!['WORKER', 'MANAGER'].includes(role)) {
    throw new AppError('Can only invite employees as WORKER or MANAGER.', { statusCode: 400, code: 'INVALID_ROLE' });
  }

  // Check if user is already an active member
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    const existingMembership = await Membership.findOne({
      userId: existingUser._id,
      companyId: req.company._id,
      status: { $in: ['ACTIVE', 'PENDING_REMOVAL'] }
    });
    if (existingMembership) {
      throw new AppError('User is already an active member of this company.', {
        statusCode: 409,
        code: 'DUPLICATE_MEMBER',
        fieldErrors: { email: 'User is already a member of this company.' },
      });
    }
  }

  // Mark any stale overdue pending invitations as EXPIRED cleanly before checking duplicate pending invitations
  await Invitation.updateMany(
    {
      companyId: req.company._id,
      email: normalizedEmail,
      status: 'PENDING',
      expiresAt: { $lt: new Date() },
    },
    { $set: { status: 'EXPIRED' } }
  );

  const duplicatePending = await Invitation.findOne({
    companyId: req.company._id,
    email: normalizedEmail,
    status: 'PENDING',
  }).lean();

  if (duplicatePending) {
    throw new AppError(
      `An active invitation is already pending for ${normalizedEmail}. Use Resend or Revoke instead.`,
      {
        statusCode: 409,
        code: 'DUPLICATE_INVITATION',
        fieldErrors: { email: 'An active pending invitation already exists for this email.' },
      }
    );
  }

  const resolvedWh = await resolveWarehouseAssignments({
    warehouseAccessMode,
    warehouseIds,
    companyId: req.company._id,
  });

  // Generate cryptographically secure token
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + Number(expiresInDays || 7) * 24 * 60 * 60 * 1000);

  const invitation = new Invitation({
    companyId: req.company._id,
    email: normalizedEmail,
    role,
    warehouseIds: resolvedWh.warehouseIds,
    tokenHash,
    invitedBy: req.user._id,
    status: 'PENDING',
    expiresAt
  });

  await invitation.save();

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    targetEmail: normalizedEmail,
    action: 'MEMBER_INVITED',
    details: { role, warehouseAccessMode: resolvedWh.warehouseAccessMode, warehouseCount: resolvedWh.warehouseIds.length },
  });

  res.status(201).json({
    message: 'Invitation created successfully. Share the invite link or token with the recipient.',
    invitation: {
      _id: invitation._id,
      email: invitation.email,
      role: invitation.role,
      warehouseIds: invitation.warehouseIds,
      expiresAt: invitation.expiresAt,
      status: invitation.status
    },
    rawToken
  });
});

// @desc    List all company invitations
// @route   GET /api/v1/companies/invitations
// @access  Private (COMPANY_ADMIN, MANAGER)
const getInvitations = asyncHandler(async (req, res) => {
  // Auto-mark overdue pending invitations cleanly without mutating already-accepted/revoked records
  await Invitation.updateMany(
    {
      companyId: req.company._id,
      status: 'PENDING',
      expiresAt: { $lt: new Date() },
    },
    { $set: { status: 'EXPIRED' } }
  );

  const invitations = await Invitation.find({ companyId: req.company._id })
    .populate('invitedBy', 'name email')
    .populate('warehouseIds', 'name code')
    .sort({ createdAt: -1 });

  res.json(invitations);
});

// @desc    Resend / regenerate an invitation token
// @route   POST /api/v1/companies/invitations/:id/resend
// @access  Private (COMPANY_ADMIN only)
const resendInvitation = asyncHandler(async (req, res) => {
  const invitation = await Invitation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });

  if (!invitation) {
    throw new AppError('Invitation not found.', { statusCode: 404, code: 'INVITATION_NOT_FOUND' });
  }

  if (invitation.status === 'ACCEPTED') {
    throw new AppError('This invitation has already been accepted.', { statusCode: 400, code: 'ALREADY_ACCEPTED' });
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  invitation.tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  invitation.status = 'PENDING';
  invitation.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await invitation.save();

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    targetEmail: invitation.email,
    action: 'INVITATION_RESENT',
    details: { role: invitation.role },
  });

  res.json({
    message: 'New invitation code generated. Share the updated link with the team member.',
    invitation: {
      _id: invitation._id,
      email: invitation.email,
      role: invitation.role,
      warehouseIds: invitation.warehouseIds,
      expiresAt: invitation.expiresAt,
      status: invitation.status,
    },
    rawToken,
  });
});

// @desc    Revoke an invitation
// @route   DELETE /api/v1/companies/invitations/:id
// @access  Private (COMPANY_ADMIN only)
const revokeInvitation = asyncHandler(async (req, res) => {
  const invitation = await Invitation.findOne({
    _id: req.params.id,
    companyId: req.company._id
  });

  if (!invitation) {
    throw new AppError('Invitation not found.', { statusCode: 404, code: 'INVITATION_NOT_FOUND' });
  }

  if (invitation.status === 'ACCEPTED') {
    throw new AppError('Cannot revoke an accepted invitation.', { statusCode: 400, code: 'ALREADY_ACCEPTED' });
  }

  invitation.status = 'REVOKED';
  await invitation.save();

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    targetEmail: invitation.email,
    action: 'INVITATION_REVOKED',
    details: { role: invitation.role },
  });

  res.json({ message: 'Invitation revoked successfully' });
});

// @desc    Accept an invitation to join a company
// @route   POST /api/v1/companies/invitations/accept
// @access  Private
const acceptInvitation = asyncHandler(async (req, res) => {
  const { token } = req.body;

  if (!token || !token.trim()) {
    res.status(400);
    throw new Error('Invitation token is required');
  }

  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

  const invitation = await Invitation.findOne({ tokenHash });
  if (!invitation) {
    res.status(404);
    throw new Error('Invalid or unrecognized invitation token');
  }

  if (invitation.status !== 'PENDING') {
    res.status(400);
    throw new Error(`Invitation is no longer active (status: ${invitation.status})`);
  }

  if (new Date() > invitation.expiresAt) {
    invitation.status = 'EXPIRED';
    await invitation.save();
    res.status(400);
    throw new Error('Invitation has expired. Please request a new invitation.');
  }

  // Security check: Verify that authenticated user's email matches the invited email
  if (req.user.email.toLowerCase().trim() !== invitation.email.toLowerCase().trim()) {
    res.status(403);
    throw new Error(`This invitation was issued to ${invitation.email}. You are logged in as ${req.user.email}.`);
  }

  // Guard against silently reactivating suspended memberships via an old invite
  const preCheckMembership = await Membership.findOne({
    userId: req.user._id,
    companyId: invitation.companyId,
  });

  if (preCheckMembership?.status === 'SUSPENDED') {
    throw new AppError(
      'Your membership in this company is currently suspended. Contact the Company Admin to reactivate it.',
      { statusCode: 403, code: 'MEMBERSHIP_SUSPENDED' }
    );
  }

  // Atomically claim single-use pending invitation to prevent concurrent double-acceptance
  const claimedInvitation = await Invitation.findOneAndUpdate(
    {
      _id: invitation._id,
      status: 'PENDING',
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        status: 'ACCEPTED',
        acceptedBy: req.user._id,
        acceptedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!claimedInvitation) {
    throw new AppError('This invitation has already been used or expired.', {
      statusCode: 409,
      code: 'INVITATION_ALREADY_USED',
    });
  }

  const whMode = (claimedInvitation.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL';

  // Enroll user into company cleanly without modifying unrelated company memberships
  let membership = await Membership.findOne({
    userId: req.user._id,
    companyId: claimedInvitation.companyId
  });

  if (membership) {
    if (membership.status === 'SUSPENDED') {
      throw new AppError('Your membership in this company is currently suspended.', {
        statusCode: 403,
        code: 'MEMBERSHIP_SUSPENDED',
      });
    }
    membership.role = claimedInvitation.role;
    membership.warehouseAccessMode = whMode;
    membership.warehouseIds = claimedInvitation.warehouseIds;
    membership.status = 'ACTIVE';
    membership.joinedAt = membership.joinedAt || new Date();
    await membership.save();
  } else {
    membership = new Membership({
      userId: req.user._id,
      companyId: claimedInvitation.companyId,
      role: claimedInvitation.role,
      warehouseAccessMode: whMode,
      warehouseIds: claimedInvitation.warehouseIds,
      status: 'ACTIVE',
      joinedAt: new Date(),
      invitedBy: claimedInvitation.invitedBy
    });
    await membership.save();
  }

  const company = await Company.findById(claimedInvitation.companyId);

  await recordCompanyActivity({
    companyId: claimedInvitation.companyId,
    actorUser: req.user,
    actorRole: membership.role,
    membership,
    action: 'MEMBER_JOINED',
    resourceType: 'Membership',
    resourceId: membership._id,
    requestId: req.requestId || '',
    details: { role: membership.role, warehouseAccessMode: membership.warehouseAccessMode },
  });

  await invalidateByMutation(String(claimedInvitation.companyId), 'MEMBERSHIP_CHANGED');

  res.json({
    message: `Successfully joined ${company.name}`,
    company: sanitizeCompanyForViewer(company, membership.role),
    membership
  });
});

// @desc    Directly add an employee (Company Admin only)
// @route   POST /api/v1/companies/members/direct
// @access  Private (COMPANY_ADMIN only)
const addMemberDirect = asyncHandler(async (req, res) => {
  const {
    name,
    email,
    role = 'WORKER',
    warehouseIds = [],
    warehouseAccessMode,
    password,
    employeeId,
    designation,
    businessPhone,
  } = req.body;

  if (!email || !email.trim()) {
    throw new AppError('Email address is required.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { email: 'Email address is required.' },
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const emailCheck = validateEmailAddress(normalizedEmail);
  if (!emailCheck.valid) {
    throw new AppError(emailCheck.error, {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { email: emailCheck.error },
    });
  }

  if (!['WORKER', 'MANAGER', 'COMPANY_ADMIN'].includes(role)) {
    throw new AppError('Invalid role specified.', { statusCode: 400, code: 'INVALID_ROLE' });
  }

  const cleanEmpId = employeeId ? String(employeeId).trim().toUpperCase() : '';
  if (cleanEmpId) {
    const dupEmp = await Membership.findOne({ companyId: req.company._id, employeeId: cleanEmpId })
      .select('_id')
      .lean();
    if (dupEmp) {
      throw new AppError(`Employee ID "${cleanEmpId}" is already used in your company.`, {
        statusCode: 409,
        code: 'DUPLICATE_EMPLOYEE_ID',
        fieldErrors: { employeeId: `Employee ID "${cleanEmpId}" is already assigned.` },
      });
    }
  }

  let normalizedBizPhone = '';
  if (businessPhone && String(businessPhone).trim()) {
    const phoneCheck = validateIndianMobile(String(businessPhone).trim());
    if (!phoneCheck.valid) {
      throw new AppError(phoneCheck.error, {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        fieldErrors: { businessPhone: phoneCheck.error },
      });
    }
    normalizedBizPhone = phoneCheck.normalized || String(businessPhone).trim();
  }

  const resolvedWh = await resolveWarehouseAssignments({
    warehouseAccessMode,
    warehouseIds,
    companyId: req.company._id,
  });

  // Find or create user
  let targetUser = await User.findOne({ email: normalizedEmail });
  if (!targetUser) {
    if (!name || !name.trim()) {
      throw new AppError('Full name is required when creating a new user account.', {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        fieldErrors: { name: 'Full name is required.' },
      });
    }
    const tempPassword = password && password.trim() ? password.trim() : 'Password123!';
    targetUser = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: tempPassword,
      role: role === 'COMPANY_ADMIN' ? 'ADMIN' : (role === 'MANAGER' ? 'MANAGER' : 'WORKER')
    });
  }

  // Check if membership already exists in this company
  const existingMembership = await Membership.findOne({
    userId: targetUser._id,
    companyId: req.company._id
  });

  if (existingMembership) {
    throw new AppError('User is already a member of this company.', {
      statusCode: 409,
      code: 'DUPLICATE_MEMBER',
      fieldErrors: { email: 'User is already a member of this company.' },
    });
  }

  const membership = await Membership.create({
    userId: targetUser._id,
    companyId: req.company._id,
    role,
    status: 'ACTIVE',
    employeeId: cleanEmpId,
    designation: String(designation || '').trim(),
    businessPhone: normalizedBizPhone,
    joinedAt: new Date(),
    warehouseAccessMode: resolvedWh.warehouseAccessMode,
    warehouseIds: resolvedWh.warehouseIds,
    invitedBy: req.user._id
  });

  const populated = await Membership.findById(membership._id)
    .populate('userId', 'name displayName email phone avatarUrl lastLoginAt role')
    .populate('warehouseIds', 'name code location');

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership: populated,
    action: 'MEMBER_CREATED',
    details: { role, warehouseAccessMode: resolvedWh.warehouseAccessMode, employeeId: cleanEmpId },
  });

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');

  res.status(201).json({
    message: 'Team member added directly to company',
    membership: populated
  });
});

// @desc    Request member removal (Manager or Admin; worker remains ACTIVE until approved)
// @route   POST /api/v1/companies/members/:id/request-removal
// @access  Private (team.requestRemoval)
const requestMemberRemoval = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email role');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  if (membership.userId._id.toString() === req.user._id.toString()) {
    throw new AppError('Cannot request removal of yourself.', { statusCode: 400, code: 'SELF_REMOVE_FORBIDDEN' });
  }

  if (membership.status === 'SUSPENDED') {
    throw new AppError('Suspended members cannot have a removal request submitted; reactivate or remove directly.', {
      statusCode: 400,
      code: 'MEMBER_SUSPENDED',
    });
  }

  // Managers may only request removal of eligible Workers (never Managers or Company Admins)
  const targetRole = normalizeRole(membership.role);
  if (!hasPermission(req, 'team.approveRemoval') && targetRole !== 'WORKER') {
    throw new AppError('Managers can only request removal for Worker accounts.', {
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    });
  }

  if (membership.removalRequest?.status === 'PENDING' || membership.status === 'PENDING_REMOVAL') {
    throw new AppError('A removal request is already pending for this member.', {
      statusCode: 409,
      code: 'REMOVAL_REQUEST_ALREADY_PENDING',
    });
  }

  await assertNotLastActiveAdmin(req.company._id, membership, 'request removal of');

  const cleanReason = (reason && reason.trim()) ? reason.trim() : 'Requested by management';
  // Preserve ACTIVE operational membership while awaiting Company Admin review
  membership.status = 'ACTIVE';
  membership.removalRequest = {
    status: 'PENDING',
    requestedBy: req.user._id,
    reason: cleanReason,
    requestedAt: new Date(),
    reviewedBy: null,
    reviewedAt: null,
  };

  await membership.save();

  const populated = await Membership.findById(membership._id)
    .populate('userId', 'name displayName email phone avatarUrl avatar lastLoginAt role')
    .populate('warehouseIds', 'name code location')
    .populate('removalRequest.requestedBy', 'name email role');

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership: populated,
    action: 'REMOVAL_REQUESTED',
    reason: cleanReason,
  });

  res.json({
    message: 'Removal request submitted. Member remains active until Company Admin review.',
    membership: populated
  });
});

// @desc    Approve member removal (COMPANY_ADMIN only)
// @route   POST /api/v1/companies/members/:id/approve-removal
// @access  Private (team.approveRemoval)
const approveMemberRemoval = asyncHandler(async (req, res) => {
  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  if (membership.userId._id.toString() === req.user._id.toString()) {
    throw new AppError('Cannot approve removal of yourself.', { statusCode: 400, code: 'SELF_REMOVE_FORBIDDEN' });
  }

  const isPending = membership.removalRequest?.status === 'PENDING' || membership.status === 'PENDING_REMOVAL';
  if (!isPending) {
    throw new AppError('No pending removal request exists for this member.', {
      statusCode: 400,
      code: 'NO_PENDING_REMOVAL_REQUEST',
    });
  }

  await assertNotLastActiveAdmin(req.company._id, membership, 'remove');

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership,
    action: 'REMOVAL_APPROVED',
    reason: membership.removalRequest?.reason || '',
  });

  await membership.deleteOne();

  await invalidateByMutation(req, 'MEMBERSHIP_CHANGED');
  await accessChanged(req, membership);

  res.json({ message: 'Team member removal approved and removed from active company workspace.' });
});

// @desc    Reject member removal (COMPANY_ADMIN only)
// @route   POST /api/v1/companies/members/:id/reject-removal
// @access  Private (team.approveRemoval)
const rejectMemberRemoval = asyncHandler(async (req, res) => {
  const membership = await Membership.findOne({
    _id: req.params.id,
    companyId: req.company._id
  }).populate('userId', 'name email');

  if (!membership) {
    throw new AppError('Member not found.', { statusCode: 404, code: 'MEMBER_NOT_FOUND' });
  }

  const isPending = membership.removalRequest?.status === 'PENDING' || membership.status === 'PENDING_REMOVAL';
  if (!isPending) {
    throw new AppError('No pending removal request exists for this member.', {
      statusCode: 400,
      code: 'NO_PENDING_REMOVAL_REQUEST',
    });
  }

  // Keep SUSPENDED status independent of removal request rejection.
  // Only legacy PENDING_REMOVAL transitions to ACTIVE upon explicit rejection.
  if (membership.status === 'PENDING_REMOVAL') {
    membership.status = 'ACTIVE';
  }
  const prevReason = membership.removalRequest?.reason || '';
  membership.removalRequest = {
    status: 'REJECTED',
    requestedBy: membership.removalRequest?.requestedBy || null,
    reason: prevReason,
    requestedAt: membership.removalRequest?.requestedAt || null,
    reviewedBy: req.user._id,
    reviewedAt: new Date(),
  };
  await membership.save();

  const populated = await Membership.findById(membership._id)
    .populate('userId', 'name displayName email phone avatarUrl avatar lastLoginAt role')
    .populate('warehouseIds', 'name code location');

  await recordTeamActivity({
    companyId: req.company._id,
    actorUser: req.user,
    membership: populated,
    action: 'REMOVAL_REJECTED',
    reason: req.body?.reason || prevReason,
  });

  res.json({
    message:
      membership.status === 'SUSPENDED'
        ? 'Removal request rejected. Member remains suspended until explicitly reactivated.'
        : 'Removal request rejected. Member remains active in the company.',
    membership: populated
  });
});

// @desc    Return authoritative backend RBAC role/permission catalog
// @route   GET /api/v1/companies/permissions-catalog
// @access  Private (any active company member)
const getPermissionsCatalog = asyncHandler(async (req, res) => {
  return respondWithCache({
    req,
    res,
    companyId: 'global',
    scope: { scopeType: 'global' },
    module: 'company',
    resource: 'permissions_catalog',
    group: CACHE_GROUPS.COMPANY_METADATA,
    ttlSeconds: 1800,
    query: {},
    loader: async () => getPermissionCatalogForClient(),
  });
});

// @desc    Return sanitized Redis health & cache telemetry (COMPANY_ADMIN only)
// @route   GET /api/v1/companies/system-health
// @access  Private (company.viewSettings)
const getSystemCacheHealth = asyncHandler(async (req, res) => {
  res.json(getSanitizedCacheDiagnostics());
});

// @desc    Get company-scoped Team Activity history
// @route   GET /api/v1/companies/team-activity
// @access  Private (COMPANY_ADMIN, MANAGER)
const getTeamActivity = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));

  const [activities, total] = await Promise.all([
    TeamActivity.find({ company: req.company._id })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    TeamActivity.countDocuments({ company: req.company._id }),
  ]);

  res.json({
    activities,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

module.exports = {
  getIndustryPresets,
  createCompany,
  getCurrentCompany,
  updateCompanySettings,
  uploadCompanyAsset,
  removeCompanyAsset,
  getCompanyMembers,
  updateMember,
  updateMemberRole,
  updateMemberWarehouses,
  updateMemberStatus,
  removeMember,
  addMemberDirect,
  requestMemberRemoval,
  approveMemberRemoval,
  rejectMemberRemoval,
  createInvitation,
  getInvitations,
  resendInvitation,
  revokeInvitation,
  acceptInvitation,
  getTeamActivity,
  getPermissionsCatalog,
  getSystemCacheHealth,
};
