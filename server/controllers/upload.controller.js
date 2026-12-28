const asyncHandler = require('express-async-handler');
const Company = require('../models/Company');
const User = require('../models/User');
const Invoice = require('../models/Invoice');
const { AppError } = require('../utils/appError');
const {
  uploadCompanyLogo: uploadLogoToCloud,
  uploadProfileAvatar: uploadAvatarToCloud,
  buildDeliveryUrl,
  deleteImageKitAssetSafe,
} = require('../services/imagekit.service');
const { sanitizeCompanyForViewer } = require('../utils/companySanitizer');
const { recordCompanyActivity } = require('../utils/activityLogger');
const { invalidateByMutation } = require('../services/cache/cache.service');

/**
 * Extracts raw binary image buffer either from Multer req.file or fallback base64 body.
 */
function extractImageBufferFromRequest(req) {
  if (req.file && Buffer.isBuffer(req.file.buffer)) {
    return req.file.buffer;
  }
  const { dataUrl, dataBase64 } = req.body || {};
  let b64 = dataBase64 || '';
  if (typeof dataUrl === 'string' && dataUrl.trim()) {
    const match = dataUrl.trim().match(/^data:image\/[a-zA-Z0-9+.-]+;base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      throw new AppError('This image format is not supported. Use JPEG, JPG, PNG, or WEBP.', {
        statusCode: 415,
        code: 'UNSUPPORTED_IMAGE_FORMAT',
      });
    }
    b64 = match[1];
  }
  if (!b64 || typeof b64 !== 'string') {
    throw new AppError('Please select a valid image.', {
      statusCode: 400,
      code: 'INVALID_IMAGE',
    });
  }
  return Buffer.from(b64, 'base64');
}

function resolveUserAvatarDelivery(userDoc) {
  if (!userDoc) return { url: '', fileId: '', filePath: '', fileName: '', width: null, height: null, isPrivate: true, updatedAt: null };
  const av = userDoc.avatar || {};
  const fallbackUrl = userDoc.avatarUrl || av.url || '';
  if (!av.filePath && !fallbackUrl) {
    return { url: '', fileId: '', filePath: '', fileName: '', width: null, height: null, isPrivate: true, updatedAt: null };
  }
  const signedOrCanonicalUrl = av.filePath
    ? buildDeliveryUrl({
        filePath: av.filePath,
        url: av.url || fallbackUrl,
        isPrivate: av.isPrivate !== false,
        expiresIn: 3600,
      })
    : fallbackUrl;

  return {
    url: signedOrCanonicalUrl,
    fileId: av.fileId || '',
    filePath: av.filePath || '',
    fileName: av.fileName || '',
    width: av.width ?? null,
    height: av.height ?? null,
    isPrivate: av.isPrivate !== false,
    updatedAt: av.updatedAt || null,
  };
}

// @desc    Upload or replace company logo in ImageKit and persist metadata on Company
// @route   POST /api/v1/companies/current/logo
// @access  Private (COMPANY_ADMIN only)
const uploadCompanyLogoHandler = asyncHandler(async (req, res) => {
  const company = await Company.findById(req.company._id);
  if (!company) {
    throw new AppError('Company not found.', { statusCode: 404, code: 'COMPANY_NOT_FOUND' });
  }

  const rawBuffer = extractImageBufferFromRequest(req);
  const previousFileId = company.logo?.fileId || '';
  const previousUrl = company.logo?.url || company.billingSettings?.branding?.logoUrl || '';

  const uploaded = await uploadLogoToCloud({
    buffer: rawBuffer,
    companyId: company._id,
    userId: req.user._id,
  });

  if (!company.billingSettings) company.billingSettings = {};
  if (!company.billingSettings.branding) company.billingSettings.branding = {};

  company.logo = {
    url: uploaded.url,
    fileId: uploaded.fileId,
    filePath: uploaded.filePath,
    fileName: uploaded.fileName,
    width: uploaded.width,
    height: uploaded.height,
    updatedAt: uploaded.updatedAt,
  };
  company.billingSettings.branding.logoUrl = uploaded.url;
  company.billingSettings.branding.logoAssetId = null;

  try {
    await company.save();
  } catch (dbErr) {
    // Roll back cloud orphan if DB save fails cleanly
    if (uploaded.fileId) {
      await deleteImageKitAssetSafe(uploaded.fileId);
    }
    throw dbErr;
  }

  // Safely delete old cloud logo only when no historical invoice references its URL
  if (previousFileId && previousFileId !== uploaded.fileId) {
    const referencedByInvoice = previousUrl
      ? await Invoice.exists({ company: company._id, 'sellerSnapshot.logoUrl': previousUrl })
      : null;
    if (!referencedByInvoice) {
      await deleteImageKitAssetSafe(previousFileId);
    }
  }

  await recordCompanyActivity({
    companyId: company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: 'COMPANY_LOGO_UPDATED',
    resourceType: 'Company',
    resourceId: company._id,
    requestId: req.requestId || '',
    details: { fileName: uploaded.fileName },
  });

  await invalidateByMutation(req, 'COMPANY_CHANGED');

  res.status(200).json({
    success: true,
    message: 'Company logo uploaded successfully',
    logo: company.logo,
    asset: company.logo,
    company: sanitizeCompanyForViewer(company, 'COMPANY_ADMIN'),
  });
});

// @desc    Remove active company logo reference (preserving historical invoice logos)
// @route   DELETE /api/v1/companies/current/logo
// @access  Private (COMPANY_ADMIN only)
const deleteCompanyLogoHandler = asyncHandler(async (req, res) => {
  const company = await Company.findById(req.company._id);
  if (!company) {
    throw new AppError('Company not found.', { statusCode: 404, code: 'COMPANY_NOT_FOUND' });
  }

  const previousFileId = company.logo?.fileId || '';
  const previousUrl = company.logo?.url || company.billingSettings?.branding?.logoUrl || '';

  company.logo = {
    url: '',
    fileId: '',
    filePath: '',
    fileName: '',
    width: null,
    height: null,
    updatedAt: new Date(),
  };
  if (!company.billingSettings) company.billingSettings = {};
  if (!company.billingSettings.branding) company.billingSettings.branding = {};
  company.billingSettings.branding.logoUrl = '';
  company.billingSettings.branding.logoAssetId = null;

  await company.save();

  if (previousFileId) {
    const referencedByInvoice = previousUrl
      ? await Invoice.exists({ company: company._id, 'sellerSnapshot.logoUrl': previousUrl })
      : null;
    if (!referencedByInvoice) {
      await deleteImageKitAssetSafe(previousFileId);
    }
  }

  await recordCompanyActivity({
    companyId: company._id,
    actorUser: req.user,
    actorMembership: req.membership,
    action: 'COMPANY_LOGO_REMOVED',
    resourceType: 'Company',
    resourceId: company._id,
    requestId: req.requestId || '',
  });

  await invalidateByMutation(req, 'COMPANY_CHANGED');

  res.status(200).json({
    success: true,
    message: 'Company logo removed successfully',
    logo: null,
    company: sanitizeCompanyForViewer(company, 'COMPANY_ADMIN'),
  });
});

// @desc    Upload or replace personal profile avatar in ImageKit (private file + signed delivery URL)
// @route   POST /api/v1/auth/profile/avatar
// @access  Private
const uploadUserAvatarHandler = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }

  const rawBuffer = extractImageBufferFromRequest(req);
  const previousFileId = user.avatar?.fileId || '';

  const uploaded = await uploadAvatarToCloud({
    buffer: rawBuffer,
    userId: user._id,
  });

  // Persist canonical fileId/filePath/url (never short-lived expiring signed token query string)
  const { urlEndpoint } = require('../config/imagekit').getImageKitConfig();
  const canonicalPathUrl = urlEndpoint && uploaded.filePath
    ? `${urlEndpoint}${uploaded.filePath.startsWith('/') ? '' : '/'}${uploaded.filePath}`
    : uploaded.url;

  user.avatar = {
    url: canonicalPathUrl,
    fileId: uploaded.fileId,
    filePath: uploaded.filePath,
    fileName: uploaded.fileName,
    width: uploaded.width,
    height: uploaded.height,
    isPrivate: true,
    updatedAt: uploaded.updatedAt,
  };
  user.avatarUrl = canonicalPathUrl;
  user.avatarAssetId = null;

  try {
    await user.save({ validateBeforeSave: false });
  } catch (dbErr) {
    if (uploaded.fileId) {
      await deleteImageKitAssetSafe(uploaded.fileId);
    }
    throw dbErr;
  }

  if (previousFileId && previousFileId !== uploaded.fileId) {
    await deleteImageKitAssetSafe(previousFileId);
  }

  const resolvedAvatar = resolveUserAvatarDelivery(user);

  res.status(200).json({
    success: true,
    message: 'Profile picture uploaded successfully',
    avatarUrl: resolvedAvatar.url,
    avatar: resolvedAvatar,
  });
});

// @desc    Remove user profile avatar
// @route   DELETE /api/v1/auth/profile/avatar
// @access  Private
const deleteUserAvatarHandler = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }

  const previousFileId = user.avatar?.fileId || '';

  user.avatar = {
    url: '',
    fileId: '',
    filePath: '',
    fileName: '',
    width: null,
    height: null,
    isPrivate: true,
    updatedAt: new Date(),
  };
  user.avatarUrl = '';
  user.avatarAssetId = null;

  await user.save({ validateBeforeSave: false });

  if (previousFileId) {
    await deleteImageKitAssetSafe(previousFileId);
  }

  res.status(200).json({
    success: true,
    message: 'Profile picture removed successfully',
    avatarUrl: '',
    avatar: null,
  });
});

module.exports = {
  uploadCompanyLogoHandler,
  deleteCompanyLogoHandler,
  uploadUserAvatarHandler,
  deleteUserAvatarHandler,
  resolveUserAvatarDelivery,
  extractImageBufferFromRequest,
};
