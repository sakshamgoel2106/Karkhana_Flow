const crypto = require('crypto');
const mongoose = require('mongoose');
const { getWarehouseScope } = require('../../middleware/auth.middleware');
const { normalizeRole, hasPermission } = require('../../utils/permissionService');
const { getRedisConfig } = require('../../config/redis.config');
const { SENSITIVE_KEY_EXCLUSIONS } = require('./cache.constants');

function canonicalizeValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (typeof value === 'object' && typeof value.toHexString === 'function') {
    return value.toHexString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (typeof value === 'object') {
    const out = {};
    const keys = Object.keys(value).sort();
    for (const k of keys) {
      if (value[k] === undefined) continue;
      if (SENSITIVE_KEY_EXCLUSIONS.has(String(k).toLowerCase())) continue;
      out[k] = canonicalizeValue(value[k]);
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return String(value);
  }
  return value;
}

function canonicalStringify(value) {
  return JSON.stringify(canonicalizeValue(value));
}

function sha256Short(input, length = 16) {
  return crypto.createHash('sha256').update(String(input || '')).digest('hex').slice(0, length);
}

function normalizeQueryParams(rawQuery = {}) {
  if (!rawQuery || typeof rawQuery !== 'object') return {};
  const normalized = {};
  for (const key of Object.keys(rawQuery).sort()) {
    if (SENSITIVE_KEY_EXCLUSIONS.has(key.toLowerCase())) continue;
    const val = rawQuery[key];
    if (val === undefined || val === null || val === '') continue;
    if (val === 'ALL') continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) continue;
      normalized[key] = trimmed;
    } else if (Array.isArray(val)) {
      normalized[key] = [...val].map((v) => String(v).trim()).filter(Boolean).sort();
    } else {
      normalized[key] = val;
    }
  }
  return normalized;
}

/**
 * Extracts verified tenant, role, permission, and warehouse scope strictly from backend req context.
 * Distinguishes SELECTED([]) from ALL warehouse access cleanly.
 * Returns null if safe tenant scope cannot be verified (forcing cache bypass).
 */
function buildVerifiedRequestScope(req, { includeUserId = false, relevantPermissions = [] } = {}) {
  if (!req || !req.user || !req.company?._id || !req.membership) {
    return null;
  }
  if (req.membership.status !== 'ACTIVE') {
    return null;
  }

  const companyId = String(req.company._id);
  const role = normalizeRole(req.membership.role) || 'WORKER';
  const whScope = getWarehouseScope(req);
  const allowedWarehouseIds = whScope.isRestricted
    ? (whScope.allowedWarehouseIds || []).map((id) => String(id)).sort()
    : [];

  const permFlags = {};
  if (Array.isArray(relevantPermissions) && relevantPermissions.length > 0) {
    for (const perm of [...relevantPermissions].sort()) {
      permFlags[perm] = hasPermission(req, perm);
    }
  }

  return {
    companyId,
    role,
    warehouseAccessMode: whScope.isRestricted ? 'SELECTED' : 'ALL',
    allowedWarehouseIds,
    permFlags,
    ...(includeUserId ? { userId: String(req.user._id) } : {}),
  };
}

function sanitizeSegment(raw, fallback = 'default') {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  return clean || fallback;
}

function buildCacheKey({
  companyId,
  module,
  resource,
  scope = {},
  query = {},
  generation = '0',
} = {}) {
  const cfg = getRedisConfig();
  const safeCompanyId = sanitizeSegment(companyId, 'unknown');
  const safeModule = sanitizeSegment(module, 'general');
  const safeResource = sanitizeSegment(resource, 'item');
  const safeGen = sanitizeSegment(generation, '0');

  const scopeHash = sha256Short(canonicalStringify(scope), 16);
  const queryHash = sha256Short(canonicalStringify(normalizeQueryParams(query)), 16);

  return `${cfg.cache.keyPrefix}:${cfg.nodeEnv}:${cfg.cache.version}:company:${safeCompanyId}:${safeModule}:${safeResource}:${scopeHash}:${queryHash}:g${safeGen}`;
}

function buildGenerationKey(companyId, group) {
  const cfg = getRedisConfig();
  const safeCompany = sanitizeSegment(companyId, 'global');
  const safeGroup = sanitizeSegment(group, 'DEFAULT');
  return `${cfg.cache.keyPrefix}:${cfg.nodeEnv}:${cfg.cache.version}:gen:company:${safeCompany}:${safeGroup}`;
}

function buildRateLimitKey(rawIdentifier) {
  const cfg = getRedisConfig();
  const hashedId = sha256Short(String(rawIdentifier || 'default'), 32);
  return `${cfg.cache.keyPrefix}:${cfg.nodeEnv}:ratelimit:${hashedId}`;
}

module.exports = {
  canonicalizeValue,
  canonicalStringify,
  sha256Short,
  normalizeQueryParams,
  buildVerifiedRequestScope,
  buildCacheKey,
  buildGenerationKey,
  buildRateLimitKey,
};
