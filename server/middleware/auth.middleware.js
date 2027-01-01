const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const Membership = require('../models/Membership');
const tenantStorage = require('../utils/tenantStorage');
const { getJwtSecret } = require('../config/env');
const { AppError } = require('../utils/appError');
const { normalizeRole } = require('../utils/permissionService');
const { extractAuthCookieToken } = require('../utils/authCookie');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function assertCookieCsrf(req) {
  if (!MUTATING_METHODS.has(String(req.method || 'GET').toUpperCase())) {
    return;
  }

  const requestedWith = String(req.headers?.['x-requested-with'] || '').trim();
  if (!requestedWith) {
    throw new AppError('Security verification failed for cookie session. Please refresh and try again.', {
      statusCode: 403,
      code: 'CSRF_VALIDATION_FAILED',
    });
  }

  const rawOrigin = req.headers?.origin || req.headers?.referer;
  const allowlistFn = req.app?.locals?.allowedOrigins;
  if (rawOrigin && typeof allowlistFn === 'function') {
    let requestOrigin = '';
    try {
      requestOrigin = new URL(String(rawOrigin)).origin;
    } catch {
      requestOrigin = '';
    }
    const allowed = allowlistFn();
    if (!requestOrigin || (Array.isArray(allowed) && allowed.length > 0 && !allowed.includes(requestOrigin))) {
      throw new AppError('Request origin not allowed for cookie session.', {
        statusCode: 403,
        code: 'CSRF_ORIGIN_DENIED',
      });
    }
  }
}

const protect = asyncHandler(async (req, res, next) => {
  let token = '';
  let authSource = null;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
    authSource = 'bearer';
    if (!token || token === 'null' || token === 'undefined') {
      throw new AppError('Please sign in to continue.', {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
    }
  } else {
    const cookieToken = extractAuthCookieToken(req);
    if (cookieToken) {
      token = cookieToken;
      authSource = 'cookie';
    }
  }

  if (token) {
    if (authSource === 'cookie') {
      assertCookieCsrf(req);
    }
    req.authSource = authSource;

    // Distinguish server JWT configuration failure (500 SERVER_CONFIG_ERROR) from user token failure (401)
    const jwtSecret = getJwtSecret();

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret);
    } catch (error) {
      if (error?.name === 'TokenExpiredError') {
        throw new AppError('Your session has expired. Please sign in again.', {
          statusCode: 401,
          code: 'SESSION_EXPIRED',
        });
      }
      throw new AppError('Invalid authentication session. Please sign in again.', {
        statusCode: 401,
        code: 'INVALID_TOKEN',
      });
    }

    req.user = await User.findById(decoded.id).select('-password');
    if (!req.user) {
      throw new AppError('Your account session is no longer valid. Please sign in again.', {
        statusCode: 401,
        code: 'USER_NOT_FOUND',
      });
    }

    // Invalidate tokens minted prior to password change/reset or global sign-out
    const currentTokenVersion = req.user.tokenVersion ?? 0;
    if (decoded.tv !== undefined && decoded.tv !== currentTokenVersion) {
      throw new AppError('Your session has been invalidated. Please sign in again.', {
        statusCode: 401,
        code: 'SESSION_INVALIDATED',
      });
    }
    if (
      req.user.passwordChangedAt &&
      decoded.iat &&
      decoded.iat * 1000 < req.user.passwordChangedAt.getTime() - 1000
    ) {
      throw new AppError('Your session has expired due to a password change. Please sign in again.', {
        statusCode: 401,
        code: 'SESSION_INVALIDATED',
      });
    }

    // Resolve company membership (supports legitimate company switching via x-company-id)
    const rawCompanyHeader = req.headers['x-company-id'];
    const requestedCompanyId = typeof rawCompanyHeader === 'string' ? rawCompanyHeader.trim() : '';
    let membership = null;

    if (requestedCompanyId) {
      const isValidCompanyId = mongoose.Types.ObjectId.isValid(requestedCompanyId) && /^[0-9a-fA-F]{24}$/.test(requestedCompanyId);
      if (!isValidCompanyId) {
        throw new AppError('Invalid company identifier selected.', {
          statusCode: 403,
          code: 'INVALID_COMPANY_HEADER',
        });
      }

      const rawMembership = await Membership.findOne({
        userId: req.user._id,
        companyId: requestedCompanyId,
      }).populate('companyId');

      if (!rawMembership || !rawMembership.companyId) {
        throw new AppError('Not authorized to access the requested company.', {
          statusCode: 403,
          code: 'COMPANY_ACCESS_DENIED',
        });
      }
      if (rawMembership.status === 'SUSPENDED') {
        throw new AppError('Your membership is currently suspended.', {
          statusCode: 403,
          code: 'MEMBERSHIP_SUSPENDED',
        });
      }
      if (rawMembership.status === 'PENDING_REMOVAL') {
        throw new AppError('Your membership is currently pending removal review and restricted.', {
          statusCode: 403,
          code: 'MEMBERSHIP_PENDING_REMOVAL',
        });
      }
      if (rawMembership.status !== 'ACTIVE') {
        throw new AppError('Active company membership required to access this resource.', {
          statusCode: 403,
          code: 'NO_COMPANY_MEMBERSHIP',
        });
      }
      membership = rawMembership;
    } else {
      membership = await Membership.findOne({
        userId: req.user._id,
        status: 'ACTIVE',
      })
        .sort({ joinedAt: 1, createdAt: 1 })
        .populate('companyId');
    }

    if (membership && membership.companyId) {
      req.membership = membership;
      req.company = membership.companyId;
      // Tenant storage runs with the active Company ID for strict company-level isolation
      return tenantStorage.run(req.company._id, () => {
        next();
      });
    }

    req.membership = null;
    req.company = null;
    // If user has not yet joined or created a company, isolate by user ID
    return tenantStorage.run(req.user._id, () => {
      next();
    });
  }

  if (!token) {
    throw new AppError('Please sign in to access this resource.', {
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  }
});

// Middleware requiring an active company membership (legacy PENDING_REMOVAL stays operational until reviewed)
const requireCompany = (req, res, next) => {
  if (!req.company || !req.membership) {
    return res.status(403).json({
      code: 'NO_COMPANY_MEMBERSHIP',
      message: 'Active company membership required to access this resource. Please create or join a company.'
    });
  }
  if (req.membership.status === 'SUSPENDED') {
    return res.status(403).json({
      code: 'MEMBERSHIP_SUSPENDED',
      message: 'Your membership is currently suspended.'
    });
  }
  if (req.membership.status !== 'ACTIVE' && req.membership.status !== 'PENDING_REMOVAL') {
    return res.status(403).json({
      code: 'NO_COMPANY_MEMBERSHIP',
      message: 'Active company membership required to access this resource. Please create or join a company.'
    });
  }
  next();
};

// Authorize based on normalized business company roles: COMPANY_ADMIN, MANAGER, WORKER
const authorize = (...roles) => {
  return (req, res, next) => {
    const currentRole = req.membership ? req.membership.role : req.user?.role;
    const normalizedRoles = roles.map((r) => normalizeRole(r)).filter(Boolean);
    const normalizedCurrent = normalizeRole(currentRole);

    if (!normalizedCurrent || !normalizedRoles.includes(normalizedCurrent)) {
      return next(new AppError('You do not have permission to perform this action.', {
        statusCode: 403,
        code: 'PERMISSION_DENIED',
      }));
    }
    next();
  };
};

/**
 * Resolves the user's warehouse access scope within the active company.
 * - COMPANY_ADMIN (or ADMIN) and members with empty warehouseIds have unrestricted company-wide access.
 * - Restricted members (non-empty warehouseIds) are limited strictly to those warehouse IDs.
 */
const getWarehouseScope = (req) => {
  const role = req.membership ? req.membership.role : req.user?.role;
  if (role === 'COMPANY_ADMIN' || role === 'ADMIN') {
    return { isRestricted: false, allowedWarehouseIds: null, allowedSet: null };
  }

  const accessMode = req.membership?.warehouseAccessMode;
  const rawIds = req.membership?.warehouseIds || [];

  // Prevent accidental unrestricted access when SELECTED mode has no warehouses assigned
  if (accessMode === 'SELECTED') {
    const allowedWarehouseIds = rawIds.map(id =>
      id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)
    );
    const allowedSet = new Set(allowedWarehouseIds.map(id => id.toString()));
    return {
      isRestricted: true,
      allowedWarehouseIds,
      allowedSet
    };
  }

  if (rawIds.length === 0) {
    return { isRestricted: false, allowedWarehouseIds: null, allowedSet: null };
  }

  const allowedWarehouseIds = rawIds.map(id =>
    id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)
  );
  const allowedSet = new Set(allowedWarehouseIds.map(id => id.toString()));

  return {
    isRestricted: true,
    allowedWarehouseIds,
    allowedSet
  };
};

const createForbiddenError = (message) =>
  new AppError(message || 'This warehouse is outside your assigned access.', { statusCode: 403, code: 'FORBIDDEN_WAREHOUSE' });

/**
 * Throws 403 if the user is warehouse-restricted and does not have access to warehouseId.
 */
const assertWarehouseAccess = (reqOrScope, warehouseId, label = 'warehouse') => {
  const scope = reqOrScope && typeof reqOrScope.isRestricted === 'boolean'
    ? reqOrScope
    : getWarehouseScope(reqOrScope);

  if (!scope.isRestricted) return true;
  if (!warehouseId) {
    throw createForbiddenError(`This ${label} is outside your assigned access.`);
  }

  const targetStr = (warehouseId._id || warehouseId).toString();
  if (!scope.allowedSet.has(targetStr)) {
    throw createForbiddenError(`This ${label} (${targetStr}) is outside your assigned access.`);
  }
  return true;
};

/**
 * Returns a MongoDB filter value for warehouse fields based on user scope and optional requestedWarehouseId.
 * Throws 403 if a restricted user requests an unpermitted warehouse.
 */
const applyWarehouseFilter = (reqOrScope, requestedWarehouseId = null, asObjectId = false) => {
  const scope = reqOrScope && typeof reqOrScope.isRestricted === 'boolean'
    ? reqOrScope
    : getWarehouseScope(reqOrScope);

  if (requestedWarehouseId) {
    assertWarehouseAccess(scope, requestedWarehouseId);
    return asObjectId ? new mongoose.Types.ObjectId(requestedWarehouseId) : requestedWarehouseId;
  }

  if (scope.isRestricted) {
    return { $in: scope.allowedWarehouseIds };
  }

  return undefined;
};

// Check warehouse access scope for restricted workers or managers
const checkWarehouseScope = (warehouseId) => {
  return (req, res, next) => {
    if (!req.membership) return next();
    const targetId = typeof warehouseId === 'function' ? warehouseId(req) : warehouseId;
    if (!targetId) return next();

    try {
      assertWarehouseAccess(req, targetId);
      next();
    } catch (err) {
      res.status(403);
      next(err);
    }
  };
};

module.exports = {
  protect,
  requireCompany,
  authorize,
  checkWarehouseScope,
  getWarehouseScope,
  assertWarehouseAccess,
  applyWarehouseFilter
};
