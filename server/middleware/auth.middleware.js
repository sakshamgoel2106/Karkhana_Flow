const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const Membership = require('../models/Membership');
const tenantStorage = require('../utils/tenantStorage');
const { getJwtSecret } = require('../config/env');

const protect = asyncHandler(async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    let decoded;
    try {
      token = req.headers.authorization.split(' ')[1];
      decoded = jwt.verify(token, getJwtSecret());
    } catch (error) {
      res.status(401);
      throw new Error('Not authorized, token failed');
    }

    req.user = await User.findById(decoded.id).select('-password');
    if (!req.user) {
      res.status(401);
      throw new Error('Not authorized, user not found');
    }

    // Resolve company membership (supports legitimate company switching via x-company-id)
    const rawCompanyHeader = req.headers['x-company-id'];
    const requestedCompanyId = typeof rawCompanyHeader === 'string' ? rawCompanyHeader.trim() : '';
    let membership = null;

    if (requestedCompanyId) {
      const isValidCompanyId = mongoose.Types.ObjectId.isValid(requestedCompanyId) && /^[0-9a-fA-F]{24}$/.test(requestedCompanyId);
      if (!isValidCompanyId) {
        res.status(403);
        throw new Error('Invalid company identifier');
      }

      membership = await Membership.findOne({
        userId: req.user._id,
        companyId: requestedCompanyId,
        status: { $in: ['ACTIVE', 'PENDING_REMOVAL'] }
      }).populate('companyId');

      if (!membership || !membership.companyId) {
        res.status(403);
        throw new Error('Not authorized to access the requested company');
      }
    } else {
      membership = await Membership.findOne({
        userId: req.user._id,
        status: { $in: ['ACTIVE', 'PENDING_REMOVAL'] }
      }).sort({ createdAt: 1 }).populate('companyId');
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
    res.status(401);
    throw new Error('Not authorized, no token');
  }
});

// Middleware requiring an active company membership
const requireCompany = (req, res, next) => {
  if (!req.company || !req.membership || req.membership.status !== 'ACTIVE') {
    return res.status(403).json({
      code: 'NO_COMPANY_MEMBERSHIP',
      message: 'Active company membership required to access this resource. Please create or join a company.'
    });
  }
  next();
};

// Authorize based on business company roles: COMPANY_ADMIN, MANAGER, WORKER
const authorize = (...roles) => {
  return (req, res, next) => {
    const currentRole = req.membership ? req.membership.role : req.user.role;

    const normalizedRoles = roles.map(r => r === 'ADMIN' ? 'COMPANY_ADMIN' : r);
    const normalizedCurrent = currentRole === 'ADMIN' ? 'COMPANY_ADMIN' : currentRole;

    if (!normalizedRoles.includes(normalizedCurrent)) {
      res.status(403);
      throw new Error(`User role ${currentRole} is not authorized to access this resource`);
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

  const rawIds = req.membership?.warehouseIds || [];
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

const createForbiddenError = (message) => {
  const err = new Error(message);
  err.statusCode = 403;
  return err;
};

/**
 * Throws 403 if the user is warehouse-restricted and does not have access to warehouseId.
 */
const assertWarehouseAccess = (reqOrScope, warehouseId, label = 'warehouse') => {
  const scope = reqOrScope && typeof reqOrScope.isRestricted === 'boolean'
    ? reqOrScope
    : getWarehouseScope(reqOrScope);

  if (!scope.isRestricted) return true;
  if (!warehouseId) {
    throw createForbiddenError(`Access denied: You do not have permission for this ${label}`);
  }

  const targetStr = (warehouseId._id || warehouseId).toString();
  if (!scope.allowedSet.has(targetStr)) {
    throw createForbiddenError(`Access denied: You do not have permission for ${label} ${targetStr}`);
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
