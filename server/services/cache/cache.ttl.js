const { DEFAULT_GROUP_TTLS } = require('./cache.constants');

/**
 * Centralized internal cache TTL, jitter, and entry size limits.
 * Maintained in backend config rather than proliferated as environment variables.
 */
const CACHE_TTL_DEFAULTS = Object.freeze({
  defaultTtlSeconds: 300,
  maxTtlSeconds: 3600,
  ttlJitterPercent: 10,
  maxEntryBytes: 262144, // 256 KB
});

/**
 * Resolves bounded effective TTL in seconds with configurable jitter to prevent cache avalanche.
 */
function resolveTtlSeconds({
  group = null,
  ttlSeconds = null,
  jitterPercent = null,
  maxTtl = CACHE_TTL_DEFAULTS.maxTtlSeconds,
} = {}) {
  const baseDefault = CACHE_TTL_DEFAULTS.defaultTtlSeconds;
  const resolvedMax = Math.max(baseDefault, Number(maxTtl) || CACHE_TTL_DEFAULTS.maxTtlSeconds);
  const groupTtl = group && DEFAULT_GROUP_TTLS[group] ? DEFAULT_GROUP_TTLS[group] : baseDefault;

  const rawTtl = ttlSeconds !== null && ttlSeconds !== undefined
    ? Number(ttlSeconds)
    : groupTtl;

  const boundedBase = Math.max(5, Math.min(resolvedMax, Number.isFinite(rawTtl) ? Math.floor(rawTtl) : baseDefault));
  const jitterPct = jitterPercent !== null && jitterPercent !== undefined
    ? Math.max(0, Math.min(50, Number(jitterPercent)))
    : CACHE_TTL_DEFAULTS.ttlJitterPercent;

  if (jitterPct <= 0 || boundedBase <= 10) {
    return boundedBase;
  }

  const maxSpread = Math.max(1, Math.floor((boundedBase * jitterPct) / 100));
  const offset = Math.floor(Math.random() * (maxSpread + 1));
  return Math.max(5, Math.min(resolvedMax, boundedBase + offset));
}

module.exports = {
  CACHE_TTL_DEFAULTS,
  resolveTtlSeconds,
};
