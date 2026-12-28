const { cacheRemember } = require('../services/cache/cache.service');
const { getRedisHealth } = require('../services/redis.service');
const { getCacheMetrics } = require('../services/cache/cache.metrics');

/**
 * Wraps a read-only GET handler (placed AFTER protect, requireCompany, and requirePermission middleware)
 * or lets controllers call executeWithCache directly. Never caches non-2xx responses.
 */
async function respondWithCache({
  req,
  res,
  statusCode = 200,
  module,
  resource,
  group,
  ttlSeconds = null,
  query = req?.query || {},
  relevantPermissions = [],
  includeUserId = false,
  isCacheable = true,
  shouldCacheResult = null,
  companyId = null,
  scope = null,
  loader,
}) {
  const outcome = await cacheRemember({
    req,
    companyId,
    scope,
    module,
    resource,
    group,
    ttlSeconds,
    query,
    relevantPermissions,
    includeUserId,
    isCacheable,
    shouldCacheResult,
    loader,
  });

  if (res && !res.headersSent) {
    res.setHeader('X-Cache', outcome.cacheStatus);
  }
  return res.status(statusCode).json(outcome.data);
}

/**
 * Sanitized internal diagnostics helper for authorized Company Admin status views.
 * Never returns credentials, connection URLs, cache keys, or tenant data.
 */
function getSanitizedCacheDiagnostics() {
  return {
    redis: getRedisHealth(),
    cache: getCacheMetrics(),
  };
}

module.exports = {
  respondWithCache,
  getSanitizedCacheDiagnostics,
};
