const jwt = require('jsonwebtoken');
const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { getJwtSecret } = require('../config/env');
const { AppError } = require('../utils/appError');
const { sanitizeCompanyForViewer } = require('../utils/companySanitizer');
const { storeValidatedMediaAsset } = require('../services/mediaStorage.service');
const { validateIndianMobile } = require('../utils/indianTaxAndValidation');

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const generateToken = (id, tokenVersion = 0) => {
  return jwt.sign({ id, tv: tokenVersion }, getJwtSecret(), {
    expiresIn: '30d',
  });
};

const register = asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.body;

  if (!name || !email || !password) {
    throw new AppError('Please fill in all required fields.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: {
        ...(!name ? { name: 'Full name is required.' } : {}),
        ...(!email ? { email: 'Email address is required.' } : {}),
        ...(!password ? { password: 'Password is required.' } : {}),
      },
    });
  }

  const userExists = await User.findOne({ email });
  if (userExists) {
    throw new AppError('An account with this email already exists.', {
      statusCode: 400,
      code: 'DUPLICATE_EMAIL',
      fieldErrors: { email: 'An account with this email already exists.' },
    });
  }

  // Security hardening: Public registration must always assign least-privileged WORKER role.
  // Role elevation to MANAGER/ADMIN is restricted to internal administrative workflows.
  const user = await User.create({
    name,
    email,
    password,
    role: 'WORKER'
  });

  if (user) {
    res.status(201).json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      token: generateToken(user._id, user.tokenVersion ?? 0),
    });
  } else {
    res.status(400);
    throw new Error('Invalid user data');
  }
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email });

  if (user && (await user.matchPassword(password))) {
    user.lastLoginAt = new Date();
    await user.save({ validateBeforeSave: false });
    res.json({
      _id: user.id,
      name: user.name,
      displayName: user.displayName || '',
      email: user.email,
      avatarUrl: user.avatarUrl || '',
      role: user.role,
      token: generateToken(user._id, user.tokenVersion ?? 0),
    });
  } else {
    throw new AppError('Email or password is incorrect.', {
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      fieldErrors: { password: 'Email or password is incorrect.' },
    });
  }
});

const getMe = asyncHandler(async (req, res) => {
  const Membership = require('../models/Membership');
  const [memberships, restrictedMemberships] = await Promise.all([
    Membership.find({ userId: req.user._id, status: 'ACTIVE' })
      .populate('companyId')
      .lean(),
    Membership.find({
      userId: req.user._id,
      status: { $in: ['SUSPENDED', 'PENDING_REMOVAL'] },
    })
      .populate('companyId', 'name code')
      .lean(),
  ]);

  if (req.membership?.warehouseIds?.length > 0 && !req.membership.populated('warehouseIds')) {
    await req.membership.populate('warehouseIds', 'name code location');
  }

  const activeRole = req.membership ? req.membership.role : req.user.role;
  const sanitizedActiveCompany = sanitizeCompanyForViewer(req.company, activeRole);
  const { resolveUserAvatarDelivery } = require('./upload.controller');
  const { getRolePermissions, getPermissionCatalogForClient, normalizeRole } = require('../utils/permissionService');
  const { getWarehouseScope } = require('../middleware/auth.middleware');
  const Warehouse = require('../models/Warehouse');
  const resolvedAvatar = resolveUserAvatarDelivery(req.user);
  const normalizedActiveRole = normalizeRole(activeRole) || 'WORKER';
  const effectivePermissions = req.membership
    ? (req.membership.status === 'ACTIVE'
        ? getRolePermissions(req.membership.role)
        : [])
    : getRolePermissions(req.user?.role);

  let resolvedDefaultWarehouseId = null;
  if (req.membership && req.company) {
    const candidateWhId =
      req.membership.preferences?.defaultWarehouseId ||
      req.user.personalPreferences?.defaultWarehouseId ||
      null;
    if (candidateWhId) {
      const scope = getWarehouseScope(req);
      const isPermitted = !scope.isRestricted || scope.allowedSet.has(String(candidateWhId));
      if (isPermitted) {
        const activeWh = await Warehouse.findOne({
          _id: candidateWhId,
          company: req.company._id,
          isActive: true,
          isArchived: { $ne: true },
        })
          .select('_id')
          .lean();
        if (activeWh) {
          resolvedDefaultWarehouseId = activeWh._id;
        }
      }
    }
  }

  res.status(200).json({
    _id: req.user._id,
    name: req.user.name,
    displayName: req.user.displayName || '',
    email: req.user.email,
    phone: req.user.phone || '',
    avatarUrl: resolvedAvatar.url,
    avatar: resolvedAvatar,
    hasPassword: Boolean(req.user.password),
    authMethod: req.user.googleId ? (req.user.password ? 'GOOGLE_AND_PASSWORD' : 'GOOGLE') : 'PASSWORD',
    googleLinked: Boolean(req.user.googleId),
    lastLoginAt: req.user.lastLoginAt || null,
    passwordChangedAt: req.user.passwordChangedAt || null,
    createdAt: req.user.createdAt,
    personalPreferences: {
      dateFormat: req.user.personalPreferences?.dateFormat || 'DD/MM/YYYY',
      timezone: req.user.personalPreferences?.timezone || 'Asia/Kolkata',
      defaultWarehouseId: resolvedDefaultWarehouseId,
      emailAlerts: req.user.personalPreferences?.emailAlerts !== false,
    },
    role: normalizedActiveRole,
    systemRole: req.user.role,
    permissions: effectivePermissions,
    permissionCatalog: getPermissionCatalogForClient(),
    hasCompany: Boolean(req.company),
    hasSuspendedMemberships: restrictedMemberships.some((m) => m.status === 'SUSPENDED'),
    restrictedCompanies: restrictedMemberships.map((m) => ({
      membershipId: m._id,
      company: m.companyId ? sanitizeCompanyForViewer(m.companyId, m.role) : null,
      role: normalizeRole(m.role) || m.role,
      status: m.status,
    })),
    activeCompany: sanitizedActiveCompany,
    activeMembership: req.membership ? {
      _id: req.membership._id,
      role: normalizeRole(req.membership.role) || req.membership.role,
      status: req.membership.status,
      removalRequest: req.membership.removalRequest || null,
      employeeId: req.membership.employeeId || '',
      designation: req.membership.designation || '',
      businessPhone: req.membership.businessPhone || '',
      joinedAt: req.membership.joinedAt || req.membership.createdAt,
      warehouseAccessMode: req.membership.warehouseAccessMode || (
        (req.membership.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL'
      ),
      warehouseIds: req.membership.warehouseIds,
      preferences: {
        defaultWarehouseId: resolvedDefaultWarehouseId,
      },
    } : null,
    companies: memberships.map(m => ({
      membershipId: m._id,
      company: sanitizeCompanyForViewer(m.companyId, m.role),
      role: normalizeRole(m.role) || m.role,
      permissions: getRolePermissions(m.role),
      status: m.status,
      warehouseAccessMode: m.warehouseAccessMode || ((m.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL'),
      warehouseIds: m.warehouseIds,
      preferences: {
        defaultWarehouseId: m.preferences?.defaultWarehouseId || null,
      },
    }))
  });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email });

  const sendGenericResponse = () => res.status(200).json({ message: 'If that email address is in our database, we will send you an OTP to reset your password.' });

  if (!user) {
    return sendGenericResponse();
  }

  if (user.resetPasswordLastSent && Date.now() - user.resetPasswordLastSent.getTime() < 60000) {
    res.status(429);
    throw new Error('Please wait 60 seconds before requesting another OTP');
  }

  const otp = crypto.randomInt(100000, 999999).toString();
  const salt = await bcrypt.genSalt(10);
  const otpHash = await bcrypt.hash(otp, salt);
  
  user.resetPasswordOtpHash = otpHash;
  user.resetPasswordOtpExpires = Date.now() + 5 * 60 * 1000;
  user.resetPasswordAttempts = 0;
  user.resetPasswordLastSent = Date.now();
  await user.save();

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      secure: process.env.SMTP_PORT == 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      }
    });

    await transporter.sendMail({
      from: `"KarkhanaFlow" <${process.env.SMTP_USER}>`,
      to: user.email,
      subject: 'Your KarkhanaFlow Password Reset OTP',
      text: `Your KarkhanaFlow OTP for password reset is: ${otp}. It is valid for 5 minutes. Do not share it with anyone.`,
      html: `<p>Your <b>KarkhanaFlow</b> OTP for password reset is: <b>${otp}</b></p><p>It is valid for 5 minutes. Do not share it with anyone.</p>`
    });
  } catch (error) {
    user.resetPasswordOtpHash = undefined;
    user.resetPasswordOtpExpires = undefined;
    await user.save();
    console.error('[AUTH_EMAIL_ERROR] Failed to send reset OTP');
    throw new AppError('Could not send the reset email right now. Please try again later.', {
      statusCode: 500,
      code: 'EMAIL_SEND_FAILED',
      expose: true,
    });
  }

  sendGenericResponse();
});

const verifyOTP = asyncHandler(async (req, res) => {
  const { email, otp } = req.body;
  const user = await User.findOne({ email });

  if (!user || !user.resetPasswordOtpHash || !user.resetPasswordOtpExpires || user.resetPasswordOtpExpires < Date.now()) {
    res.status(400);
    throw new Error('Invalid or expired OTP');
  }

  if (user.resetPasswordAttempts >= 5) {
    user.resetPasswordOtpHash = undefined;
    user.resetPasswordOtpExpires = undefined;
    await user.save();
    res.status(429);
    throw new Error('Maximum verification attempts exceeded. Please start over.');
  }

  const isMatch = await bcrypt.compare(otp, user.resetPasswordOtpHash);
  if (!isMatch) {
    user.resetPasswordAttempts += 1;
    await user.save();
    res.status(400);
    throw new Error('Invalid OTP');
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  const salt = await bcrypt.genSalt(10);
  const tokenHash = await bcrypt.hash(resetToken, salt);
  
  user.resetPasswordToken = tokenHash;
  user.resetPasswordTokenExpires = Date.now() + 15 * 60 * 1000;
  
  user.resetPasswordOtpHash = undefined;
  user.resetPasswordOtpExpires = undefined;
  user.resetPasswordAttempts = 0;
  await user.save();

  res.status(200).json({ message: 'OTP verified successfully', resetToken });
});

const resetPassword = asyncHandler(async (req, res) => {
  const { email, resetToken, password } = req.body;
  const user = await User.findOne({ email });

  if (!user || !user.resetPasswordToken || !user.resetPasswordTokenExpires || user.resetPasswordTokenExpires < Date.now()) {
    res.status(400);
    throw new Error('Invalid or expired reset session. Please start over.');
  }

  if (!password || password.length < 6) {
    res.status(400);
    throw new Error('Password must be at least 6 characters');
  }

  const isMatch = await bcrypt.compare(resetToken, user.resetPasswordToken);
  if (!isMatch) {
    res.status(400);
    throw new Error('Invalid reset token');
  }

  user.password = password;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.resetPasswordToken = undefined;
  user.resetPasswordTokenExpires = undefined;
  await user.save();

  res.status(200).json({ message: 'Password reset successful' });
});

const googleAuth = asyncHandler(async (req, res) => {
  const { credential } = req.body;
  if (!credential) {
    res.status(400);
    throw new Error('No Google credential provided');
  }

  let ticket;
  try {
    ticket = await client.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
  } catch (error) {
    res.status(401);
    throw new Error('Invalid Google token');
  }

  const payload = ticket.getPayload();
  const { sub, email, email_verified, name } = payload;

  if (!email_verified) {
    res.status(401);
    throw new Error('Google email is not verified');
  }

  let user = await User.findOne({ email });

  if (user) {
    if (!user.googleId) {
      user.googleId = sub;
    }
    user.lastLoginAt = new Date();
    await user.save({ validateBeforeSave: false });
  } else {
    // New Google users start with least-privileged WORKER role and complete onboarding/invitation flow
    user = await User.create({
      name: name,
      email: email,
      googleId: sub,
      role: 'WORKER',
      lastLoginAt: new Date(),
    });
  }

  res.json({
    _id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    token: generateToken(user._id),
  });
});

// @desc    Update user personal profile details & personal preferences (never alters company roles)
// @route   PUT /api/v1/auth/profile
// @access  Private
const updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }

  const fieldErrors = {};
  if (req.body.name !== undefined) {
    const cleanName = String(req.body.name || '').trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      fieldErrors.name = 'Full name must be at least 2 characters.';
    } else {
      user.name = cleanName;
    }
  }

  if (req.body.displayName !== undefined) {
    user.displayName = String(req.body.displayName || '').trim().replace(/\s+/g, ' ');
  }

  if (req.body.phone !== undefined) {
    const cleanPhone = String(req.body.phone || '').trim();
    if (cleanPhone) {
      const check = validateIndianMobile(cleanPhone);
      if (!check.valid) {
        fieldErrors.phone = check.error;
      } else {
        user.phone = check.normalized || cleanPhone;
      }
    } else {
      user.phone = '';
    }
  }

  let membershipDefaultUpdated = false;
  let resolvedMembershipDefaultWh = req.membership?.preferences?.defaultWarehouseId || null;

  if (req.body.personalPreferences !== undefined) {
    const prefs = req.body.personalPreferences || {};
    const existing = user.personalPreferences?.toObject ? user.personalPreferences.toObject() : (user.personalPreferences || {});

    if (prefs.defaultWarehouseId !== undefined) {
      if (!prefs.defaultWarehouseId) {
        resolvedMembershipDefaultWh = null;
        membershipDefaultUpdated = true;
      } else {
        if (!req.company?._id || !req.membership) {
          fieldErrors['personalPreferences.defaultWarehouseId'] = 'Select an active company workspace before setting a default warehouse.';
        } else {
          const Warehouse = require('../models/Warehouse');
          const { getWarehouseScope } = require('../middleware/auth.middleware');
          const scope = getWarehouseScope(req);
          if (scope.isRestricted && !scope.allowedSet.has(String(prefs.defaultWarehouseId))) {
            fieldErrors['personalPreferences.defaultWarehouseId'] = 'Default warehouse must be one of your accessible warehouses.';
          } else {
            const whExists = await Warehouse.findOne({
              _id: prefs.defaultWarehouseId,
              company: req.company._id,
              isArchived: { $ne: true },
            }).select('_id isActive').lean();
            if (!whExists) {
              fieldErrors['personalPreferences.defaultWarehouseId'] = 'Selected default warehouse was not found.';
            } else if (whExists.isActive === false) {
              fieldErrors['personalPreferences.defaultWarehouseId'] = 'Inactive warehouses cannot be selected as default.';
            } else {
              resolvedMembershipDefaultWh = whExists._id;
              membershipDefaultUpdated = true;
            }
          }
        }
      }
    }

    user.personalPreferences = {
      ...existing,
      ...(prefs.dateFormat ? { dateFormat: prefs.dateFormat } : {}),
      ...(prefs.timezone ? { timezone: String(prefs.timezone).trim() } : {}),
      ...(prefs.emailAlerts !== undefined ? { emailAlerts: Boolean(prefs.emailAlerts) } : {}),
      defaultWarehouseId: null, // Never store company-scoped default warehouse globally on User
    };
  }

  const errKeys = Object.keys(fieldErrors);
  if (errKeys.length > 0) {
    throw new AppError(fieldErrors[errKeys[0]], {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors,
    });
  }

  const updatedUser = await user.save();
  if (membershipDefaultUpdated && req.membership) {
    req.membership.preferences = {
      ...(req.membership.preferences?.toObject ? req.membership.preferences.toObject() : (req.membership.preferences || {})),
      defaultWarehouseId: resolvedMembershipDefaultWh,
    };
    await req.membership.save();
  }
  const { resolveUserAvatarDelivery } = require('./upload.controller');
  const resolvedAvatar = resolveUserAvatarDelivery(updatedUser);

  res.json({
    _id: updatedUser._id,
    name: updatedUser.name,
    displayName: updatedUser.displayName || '',
    email: updatedUser.email,
    phone: updatedUser.phone || '',
    avatarUrl: resolvedAvatar.url,
    avatar: resolvedAvatar,
    avatarAssetId: updatedUser.avatarAssetId || null,
    personalPreferences: {
      ...(updatedUser.personalPreferences?.toObject ? updatedUser.personalPreferences.toObject() : updatedUser.personalPreferences),
      defaultWarehouseId: resolvedMembershipDefaultWh,
    },
    activeMembershipPreferences: {
      defaultWarehouseId: resolvedMembershipDefaultWh,
    },
    role: req.membership ? req.membership.role : updatedUser.role,
    message: 'Profile updated successfully'
  });
});

// @desc    Upload/replace user profile avatar image
// @route   POST /api/v1/auth/profile/avatar
// @access  Private
const uploadAvatar = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }

  const stored = await storeValidatedMediaAsset({
    companyId: null,
    userId: user._id,
    kind: 'USER_AVATAR',
    fileName: req.file?.originalname || req.body?.fileName || 'avatar.png',
    fileBuffer: req.file?.buffer || null,
    dataUrl: req.body?.dataUrl,
    dataBase64: req.body?.dataBase64,
    mimeType: req.file?.mimetype || req.body?.mimeType,
  });

  user.avatarUrl = stored.url;
  user.avatarAssetId = stored.assetId;
  await user.save({ validateBeforeSave: false });

  res.json({
    message: 'Profile picture updated successfully.',
    avatarUrl: stored.url,
    asset: stored,
  });
});

// @desc    Remove user profile avatar image
// @route   DELETE /api/v1/auth/profile/avatar
// @access  Private
const removeAvatar = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }
  user.avatarUrl = '';
  user.avatarAssetId = null;
  await user.save({ validateBeforeSave: false });

  res.json({
    message: 'Profile picture removed.',
    avatarUrl: '',
  });
});

// @desc    Change password
// @route   PUT /api/v1/auth/password
// @access  Private
const updatePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id);

  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }

  if (!newPassword || newPassword.length < 6) {
    throw new AppError('New password must be at least 6 characters.', {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { newPassword: 'New password must be at least 6 characters.' },
    });
  }

  // Require currentPassword whenever user already has a password configured; Google-only accounts without a password may set one
  if (user.password) {
    if (!currentPassword) {
      throw new AppError('Current password is required.', {
        statusCode: 400,
        code: 'CURRENT_PASSWORD_REQUIRED',
        fieldErrors: { currentPassword: 'Current password is required.' },
      });
    }
    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      throw new AppError('Current password does not match.', {
        statusCode: 400,
        code: 'INVALID_CURRENT_PASSWORD',
        fieldErrors: { currentPassword: 'Current password does not match.' },
      });
    }
  }

  user.password = newPassword;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  const refreshedToken = generateToken(user._id, user.tokenVersion);

  res.json({
    message: 'Password updated successfully.',
    passwordChangedAt: user.passwordChangedAt,
    token: refreshedToken,
  });
});

// @desc    Revoke all existing sessions for the current user
// @route   POST /api/v1/auth/logout-all
// @access  Private
const logoutAllSessions = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new AppError('User not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  }
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save({ validateBeforeSave: false });
  res.json({ message: 'Signed out from all active sessions.' });
});

// @desc    Authenticate and join company with a single-use invitation code (Passwordless / Auto-provisioned)
// @route   POST /api/v1/auth/invite-login
// @access  Public
const inviteLogin = asyncHandler(async (req, res) => {
  const { email, token, name, password } = req.body;

  if (!email || !email.trim()) {
    res.status(400);
    throw new Error('Email address is required');
  }

  if (!token || !token.trim()) {
    res.status(400);
    throw new Error('Single-use invitation code is required');
  }

  const cleanEmail = email.toLowerCase().trim();
  const cleanToken = token.trim();

  const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const Invitation = require('../models/Invitation');
  const Membership = require('../models/Membership');
  const Company = require('../models/Company');

  const invitation = await Invitation.findOne({ tokenHash });
  if (!invitation) {
    res.status(404);
    throw new Error('Invalid or unrecognized invitation code. Please verify the code given by your admin.');
  }

  if (invitation.status !== 'PENDING') {
    res.status(400);
    throw new Error(`This invitation code has already been ${invitation.status.toLowerCase()}.`);
  }

  if (new Date() > invitation.expiresAt) {
    invitation.status = 'EXPIRED';
    await invitation.save();
    res.status(400);
    throw new Error('This invitation code has expired. Please ask your administrator to generate a new code.');
  }

  if (invitation.email.toLowerCase().trim() !== cleanEmail) {
    res.status(403);
    throw new Error(`This invitation code was issued to ${invitation.email}. Please use the correct invited email.`);
  }

  // Check for existing user first so suspended memberships are never silently reactivated
  let existingUser = await User.findOne({ email: cleanEmail });
  if (existingUser) {
    const existingMembership = await Membership.findOne({
      userId: existingUser._id,
      companyId: invitation.companyId,
    });
    if (existingMembership?.status === 'SUSPENDED') {
      throw new AppError(
        'Your membership in this company is currently suspended. Contact the Company Admin to reactivate it.',
        { statusCode: 403, code: 'MEMBERSHIP_SUSPENDED' }
      );
    }
  }

  // Find or create User account
  let user = existingUser;
  if (!user) {
    const defaultName = name && name.trim() 
      ? name.trim() 
      : cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const initialPassword = password && password.trim() ? password.trim() : 'Password123!';
    user = await User.create({
      name: defaultName,
      email: cleanEmail,
      password: initialPassword,
      role: invitation.role,
      lastLoginAt: new Date(),
    });
  } else {
    if (password && password.trim()) {
      user.password = password.trim();
      user.passwordChangedAt = new Date();
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }
    user.lastLoginAt = new Date();
    await user.save();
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
        acceptedBy: user._id,
        acceptedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!claimedInvitation) {
    throw new AppError('This invitation code has already been used or expired.', {
      statusCode: 409,
      code: 'INVITATION_ALREADY_USED',
    });
  }

  const whMode = (claimedInvitation.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL';

  // Enroll or update Membership
  let membership = await Membership.findOne({
    userId: user._id,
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
    membership = await Membership.create({
      userId: user._id,
      companyId: claimedInvitation.companyId,
      role: claimedInvitation.role,
      warehouseAccessMode: whMode,
      warehouseIds: claimedInvitation.warehouseIds,
      status: 'ACTIVE',
      joinedAt: new Date(),
      invitedBy: claimedInvitation.invitedBy
    });
  }

  const { recordCompanyActivity } = require('../utils/activityLogger');
  await recordCompanyActivity({
    companyId: claimedInvitation.companyId,
    actorUser: user,
    actorRole: membership.role,
    membership,
    targetUser: user,
    action: 'MEMBER_JOINED',
    resourceType: 'Membership',
    resourceId: membership._id,
    requestId: req.requestId || '',
    details: { role: membership.role, warehouseAccessMode: membership.warehouseAccessMode },
  });

  const company = await Company.findById(claimedInvitation.companyId);

  res.status(200).json({
    _id: user._id,
    name: user.name,
    email: user.email,
    role: membership.role,
    token: generateToken(user._id, user.tokenVersion ?? 0),
    company,
    membership
  });
});

module.exports = {
  register,
  login,
  inviteLogin,
  getMe,
  forgotPassword,
  verifyOTP,
  resetPassword,
  googleAuth,
  updateProfile,
  uploadAvatar,
  removeAvatar,
  updatePassword,
  logoutAllSessions
};
