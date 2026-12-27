const {
  BUSINESS_ROLES,
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  PERMISSION_MODULES,
  ALL_PERMISSIONS,
  ROLE_PERMISSIONS_MAP,
} = require('../config/permissions');

/**
 * Normalizes legacy ADMIN -> COMPANY_ADMIN and returns null for unknown roles.
 */
function normalizeRole(role) {
  if (!role || typeof role !== 'string') return null;
  const upper = role.trim().toUpperCase();
  if (upper === 'ADMIN' || upper === 'COMPANY_ADMIN') return 'COMPANY_ADMIN';
  if (upper === 'MANAGER') return 'MANAGER';
  if (upper === 'WORKER') return 'WORKER';
  return null;
}

function isValidPermission(permission) {
  return typeof permission === 'string' && ALL_PERMISSIONS.has(permission);
}

/**
 * Extracts effective role cleanly from a req, membership, or raw role string.
 * Rejects suspended / removed memberships by returning null.
 */
function resolveSubjectRole(subject) {
  if (!subject) return null;

  if (typeof subject === 'string') {
    return normalizeRole(subject);
  }

  // Express req object
  if (subject.membership !== undefined || subject.user !== undefined) {
    if (subject.membership) {
      const mStatus = subject.membership.status;
      if (mStatus !== 'ACTIVE' && mStatus !== 'PENDING_REMOVAL') {
        return null;
      }
      return normalizeRole(subject.membership.role);
    }
    // No active company membership yet (e.g., onboarding / personal profile routes)
    return normalizeRole(subject.user?.role);
  }

  // Direct Membership document/object
  if (subject.status && subject.status !== 'ACTIVE' && subject.status !== 'PENDING_REMOVAL') {
    return null;
  }
  return normalizeRole(subject.role);
}

function getRolePermissions(role) {
  const normalized = normalizeRole(role);
  if (!normalized || !ROLE_PERMISSIONS_MAP[normalized]) {
    return [];
  }
  return Array.from(ROLE_PERMISSIONS_MAP[normalized]);
}

function getEffectivePermissions(subject) {
  const role = resolveSubjectRole(subject);
  if (!role || !ROLE_PERMISSIONS_MAP[role]) {
    return [];
  }
  return Array.from(ROLE_PERMISSIONS_MAP[role]);
}

function hasPermission(subject, permission) {
  if (!isValidPermission(permission)) return false;
  const role = resolveSubjectRole(subject);
  if (!role || !ROLE_PERMISSIONS_MAP[role]) return false;
  return ROLE_PERMISSIONS_MAP[role].has(permission);
}

function hasAnyPermission(subject, permissions = []) {
  if (!Array.isArray(permissions) || permissions.length === 0) return false;
  return permissions.some((perm) => hasPermission(subject, perm));
}

function hasAllPermissions(subject, permissions = []) {
  if (!Array.isArray(permissions) || permissions.length === 0) return false;
  return permissions.every((perm) => hasPermission(subject, perm));
}

/**
 * Resolves exact RBAC permission required for shared inventory operation endpoints.
 */
function resolveOperationPermission(operationType, action = 'view', existingOp = null) {
  const t = String(operationType || '').toUpperCase();
  const a = String(action || 'view').toLowerCase();

  if (a === 'view') {
    if (t === 'RECEIPT') return 'receipts.view';
    if (t === 'DELIVERY') return 'deliveries.view';
    if (t === 'TRANSFER') return 'transfers.view';
    if (t === 'ADJUSTMENT') return 'adjustments.view';
    if (t === 'RETURN') return 'returns.view';
    return 'inventory.view';
  }

  if (a === 'create') {
    if (t === 'RECEIPT') return 'receipts.create';
    if (t === 'DELIVERY') return 'deliveries.create';
    if (t === 'TRANSFER') return 'transfers.create';
    if (t === 'ADJUSTMENT') return 'adjustments.request';
    if (t === 'RETURN') return 'returns.create';
    return null;
  }

  if (a === 'update') {
    if (t === 'RECEIPT') return 'receipts.update';
    if (t === 'DELIVERY') return 'deliveries.update';
    if (t === 'TRANSFER') return 'transfers.approve';
    if (t === 'ADJUSTMENT') return 'adjustments.approve';
    return null;
  }

  if (a === 'approve') {
    return t === 'ADJUSTMENT' ? 'adjustments.approve' : 'transfers.approve';
  }

  if (a === 'reject') {
    return t === 'ADJUSTMENT' ? 'adjustments.reject' : 'transfers.reject';
  }

  if (a === 'validate') {
    if (t === 'RECEIPT') return 'receipts.create';
    if (t === 'DELIVERY') return 'deliveries.create';
    if (t === 'RETURN') return 'returns.create';
    if (t === 'ADJUSTMENT') return 'adjustments.approve';
    if (t === 'TRANSFER') {
      if (existingOp?.approvalStatus === 'PENDING') {
        return 'transfers.approve';
      }
      return 'transfers.create';
    }
    return null;
  }

  return null;
}

/**
 * Generates an authoritative permission catalog for frontend Team Management & UI consumption.
 * Eliminates duplicated hardcoded role matrices in React.
 */
function getPermissionCatalogForClient() {
  return {
    roles: BUSINESS_ROLES.map((r) => ({
      role: r,
      label: ROLE_LABELS[r],
      description: ROLE_DESCRIPTIONS[r],
      permissions: getRolePermissions(r),
      highlights: buildRoleHighlights(r),
    })),
    modules: PERMISSION_MODULES.map((mod) => ({
      key: mod.key,
      label: mod.label,
      permissions: mod.permissions.map((p) => ({
        key: p.key,
        label: p.label,
        roles: [...p.roles],
      })),
      roleSummaries: {
        COMPANY_ADMIN: summarizeModuleAccessForRole(mod, 'COMPANY_ADMIN'),
        MANAGER: summarizeModuleAccessForRole(mod, 'MANAGER'),
        WORKER: summarizeModuleAccessForRole(mod, 'WORKER'),
      },
    })),
  };
}

function summarizeModuleAccessForRole(mod, role) {
  const granted = mod.permissions.filter((p) => p.roles.includes(role));
  if (granted.length === 0) return 'Restricted';
  if (granted.length === mod.permissions.length) {
    if (mod.key === 'warehouses' && role !== 'COMPANY_ADMIN') return 'Assigned Warehouses';
    if (mod.key === 'dashboard') return 'View';
    if (mod.key === 'inventory') return 'Assigned Warehouses';
    return 'Full Access';
  }
  const actions = [];
  if (granted.some((p) => p.key.endsWith('.view') || p.key.endsWith('.viewOwn') || p.key === 'inventory.view')) {
    actions.push('View');
  }
  if (granted.some((p) => p.key.endsWith('.create') || p.key.endsWith('.createFromDelivery') || p.key.endsWith('.request') || p.key.endsWith('.count') || p.key.endsWith('.submit'))) {
    actions.push(mod.key === 'adjustments' ? 'Request' : mod.key === 'audits' ? 'Count' : 'Create');
  }
  if (granted.some((p) => p.key.endsWith('.update') || p.key.endsWith('.updateOwn') || p.key.endsWith('.updateClearance'))) {
    actions.push('Edit');
  }
  if (granted.some((p) => p.key.endsWith('.approve') || p.key.endsWith('.approveRemoval'))) {
    actions.push('Approve');
  }
  if (granted.some((p) => p.key.endsWith('.requestRemoval'))) {
    actions.push('Request Removal');
  }
  if (granted.some((p) => p.key.endsWith('.export'))) {
    actions.push('Export');
  }
  return actions.length > 0 ? actions.join(', ') : granted.map((g) => g.label).join(', ');
}

function buildRoleHighlights(role) {
  return PERMISSION_MODULES
    .map((m) => {
      const summary = summarizeModuleAccessForRole(m, role);
      if (summary === 'Restricted') return null;
      return `${m.label}: ${summary}`;
    })
    .filter(Boolean);
}

module.exports = {
  BUSINESS_ROLES,
  normalizeRole,
  isValidPermission,
  resolveSubjectRole,
  getRolePermissions,
  getEffectivePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  resolveOperationPermission,
  getPermissionCatalogForClient,
};
