const Operation = require('../models/Operation');
const { AppError } = require('../utils/appError');
const {
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  resolveOperationPermission,
} = require('../utils/permissionService');

const DEFAULT_FORBIDDEN_MESSAGE = 'You do not have permission to perform this action.';

/**
 * Resolves the authoritative authorization subject for permission checks:
 * uses req.membership when req.company is active; otherwise falls back cleanly to profile-only context when allowed.
 */
function getAuthSubject(req) {
  return req;
}

const requirePermission = (permission, message = DEFAULT_FORBIDDEN_MESSAGE) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Please sign in to continue.', { statusCode: 401, code: 'UNAUTHORIZED' }));
    }
    if (!hasPermission(getAuthSubject(req), permission)) {
      return next(new AppError(message, { statusCode: 403, code: 'PERMISSION_DENIED' }));
    }
    return next();
  };
};

const requireAnyPermission = (permissions = [], message = DEFAULT_FORBIDDEN_MESSAGE) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Please sign in to continue.', { statusCode: 401, code: 'UNAUTHORIZED' }));
    }
    if (!hasAnyPermission(getAuthSubject(req), permissions)) {
      return next(new AppError(message, { statusCode: 403, code: 'PERMISSION_DENIED' }));
    }
    return next();
  };
};

const requireAllPermissions = (permissions = [], message = DEFAULT_FORBIDDEN_MESSAGE) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Please sign in to continue.', { statusCode: 401, code: 'UNAUTHORIZED' }));
    }
    if (!hasAllPermissions(getAuthSubject(req), permissions)) {
      return next(new AppError(message, { statusCode: 403, code: 'PERMISSION_DENIED' }));
    }
    return next();
  };
};

/**
 * Resolves exact RBAC permission dynamically from operation type & status for shared /operations endpoints.
 * On :id routes, loads stored Operation so clients cannot spoof operation types.
 */
const requireOperationPermission = (action) => {
  return async (req, res, next) => {
    try {
      if (!req.user || !req.company) {
        return next(new AppError('Active company membership required.', { statusCode: 403, code: 'NO_COMPANY_MEMBERSHIP' }));
      }

      if (action === 'create') {
        const opType = req.body?.type;
        const needed = resolveOperationPermission(opType, 'create');
        if (!needed || !hasPermission(req, needed)) {
          return next(new AppError(DEFAULT_FORBIDDEN_MESSAGE, { statusCode: 403, code: 'PERMISSION_DENIED' }));
        }
        return next();
      }

      if (action === 'list') {
        const opType = req.query?.type;
        const needed = resolveOperationPermission(opType, 'view');
        if (!needed || !hasPermission(req, needed)) {
          return next(new AppError(DEFAULT_FORBIDDEN_MESSAGE, { statusCode: 403, code: 'PERMISSION_DENIED' }));
        }
        return next();
      }

      if (req.params?.id) {
        const existing = await Operation.findOne({ _id: req.params.id, company: req.company._id })
          .select('type status approvalStatus sourceWarehouse destinationWarehouse')
          .lean();

        if (!existing) {
          return next(new AppError('Operation not found.', { statusCode: 404, code: 'OPERATION_NOT_FOUND' }));
        }

        const needed = resolveOperationPermission(existing.type, action, existing);
        if (!needed || !hasPermission(req, needed)) {
          const msg =
            existing.type === 'ADJUSTMENT' && action === 'validate'
              ? 'Only a Manager or Company Admin can approve or apply stock adjustments.'
              : existing.type === 'TRANSFER' && existing.approvalStatus === 'PENDING' && action === 'validate'
              ? 'Transfer requires Company Admin or Manager approval before validation.'
              : DEFAULT_FORBIDDEN_MESSAGE;
          return next(new AppError(msg, { statusCode: 403, code: 'PERMISSION_DENIED' }));
        }

        req.targetOperationMeta = existing;
        return next();
      }

      return next(new AppError(DEFAULT_FORBIDDEN_MESSAGE, { statusCode: 403, code: 'PERMISSION_DENIED' }));
    } catch (err) {
      return next(err);
    }
  };
};

module.exports = {
  requirePermission,
  requireAnyPermission,
  requireAllPermissions,
  requireOperationPermission,
};
