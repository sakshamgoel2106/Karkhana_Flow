const { getRedisConfig } = require('../../config/redis.config');
const {
  connectRedis,
  getRedisClient,
  markRedisSuccess,
  markRedisFailure,
} = require('../redis.service');
const { CACHE_GROUPS } = require('./cache.constants');
const { CACHE_TTL_DEFAULTS, resolveTtlSeconds } = require('./cache.ttl');
const {
  buildCacheKey,
  buildVerifiedRequestScope,
} = require('./cache.keys');
const {
  resolveGroupGeneration,
  invalidateCacheGroups,
  invalidateByEvent,
  getLocalEpoch,
  isGroupBypassed,
  __resetInvalidationStateForTests,
} = require('./cache.invalidation');
const {
  recordMetric,
  recordReadDuration,
  recordWriteDuration,
  getCacheMetrics,
  resetCacheMetrics,
} = require('./cache.metrics');

const CACHE_ENVELOPE_TAG = '__kf_v1';
const MAX_INFLIGHT_COALESCE = 500;

let clientOverride = null;
const inFlightRequests = new Map();

function __setCacheClientOverrideForTests(mockClient) {
  clientOverride = mockClient || null;
}

let maxEntryBytesOverride = null;
function __setMaxEntryBytesForTests(bytes) {
  maxEntryBytesOverride = bytes ?? null;
}

function __resetCacheStateForTests() {
  clientOverride = null;
  maxEntryBytesOverride = null;
  inFlightRequests.clear();
  resetCacheMetrics();
  __resetInvalidationStateForTests();
}

function getActiveCacheClient() {
  if (clientOverride) return clientOverride;
  return getRedisClient();
}

async function ensureCacheClient() {
  if (clientOverride) return clientOverride;
  return connectRedis();
}

function serializeEnvelope(payload) {
  return JSON.stringify({
    [CACHE_ENVELOPE_TAG]: 1,
    payload,
  });
}

function deserializeEnvelope(rawString) {
  if (typeof rawString !== 'string' || !rawString) {
    return { valid: false, payload: undefined };
  }
  const parsed = JSON.parse(rawString);
  if (parsed && typeof parsed === 'object' && parsed[CACHE_ENVELOPE_TAG] === 1 && Object.prototype.hasOwnProperty.call(parsed, 'payload')) {
    return { valid: true, payload: parsed.payload };
  }
  return { valid: false, payload: undefined };
}

function isTimeoutError(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'ETIMEDOUT' || msg.includes('timed out') || msg.includes('timeout');
}

async function cacheGet(key, { client: explicitClient = null } = {}) {
  const startedAt = Date.now();
  const client = explicitClient || getActiveCacheClient() || (await ensureCacheClient());
  if (!client) {
    return { hit: false, value: undefined, reason: 'unavailable' };
  }

  try {
    const raw = await client.get(key);
    recordReadDuration(Date.now() - startedAt);
    markRedisSuccess();
    if (raw === null || raw === undefined) {
      return { hit: false, value: undefined, reason: 'miss' };
    }

    try {
      const decoded = deserializeEnvelope(raw);
      if (!decoded.valid) {
        recordMetric('redisErrors');
        if (typeof client.del === 'function') {
          client.del(key).catch(() => {});
        }
        return { hit: false, value: undefined, reason: 'corrupt' };
      }
      return { hit: true, value: decoded.payload, reason: 'hit' };
    } catch {
      recordMetric('redisErrors');
      if (typeof client.del === 'function') {
        client.del(key).catch(() => {});
      }
      return { hit: false, value: undefined, reason: 'corrupt' };
    }
  } catch (err) {
    recordReadDuration(Date.now() - startedAt);
    recordMetric(isTimeoutError(err) ? 'commandTimeouts' : 'redisErrors');
    markRedisFailure(err);
    return { hit: false, value: undefined, reason: 'error' };
  }
}

async function cacheSet(key, payload, ttlSeconds = 300, { client: explicitClient = null, group = null } = {}) {
  const cfg = getRedisConfig();
  if (!clientOverride && !cfg.cacheEnabled) {
    return { written: false, reason: 'disabled' };
  }

  const client = explicitClient || getActiveCacheClient() || (await ensureCacheClient());
  if (!client) {
    return { written: false, reason: 'unavailable' };
  }

  let serialized;
  try {
    serialized = serializeEnvelope(payload);
  } catch {
    return { written: false, reason: 'unserializable' };
  }

  const byteLen = Buffer.byteLength(serialized, 'utf8');
  const maxBytes = maxEntryBytesOverride ?? CACHE_TTL_DEFAULTS.maxEntryBytes;
  if (byteLen > maxBytes) {
    recordMetric('oversizedSkipped');
    return { written: false, reason: 'oversized', bytes: byteLen };
  }

  const effectiveTtl = resolveTtlSeconds({ group, ttlSeconds });
  const startedAt = Date.now();
  try {
    await client.set(key, serialized, 'EX', effectiveTtl);
    recordWriteDuration(Date.now() - startedAt);
    markRedisSuccess();
    recordMetric('writes');
    return { written: true, ttl: effectiveTtl, bytes: byteLen };
  } catch (err) {
    recordWriteDuration(Date.now() - startedAt);
    recordMetric(isTimeoutError(err) ? 'commandTimeouts' : 'redisErrors');
    markRedisFailure(err);
    return { written: false, reason: 'error' };
  }
}

async function cacheDelete(key, { client: explicitClient = null } = {}) {
  const client = explicitClient || getActiveCacheClient();
  if (!client || typeof client.del !== 'function') {
    return false;
  }
  try {
    await client.del(key);
    return true;
  } catch (err) {
    recordMetric(isTimeoutError(err) ? 'commandTimeouts' : 'redisErrors');
    markRedisFailure(err);
    return false;
  }
}

/**
 * Cache-aside helper with strict authorization scoping, request coalescing per exact authorized key,
 * stale pre-mutation write prevention, and clean MongoDB fallback.
 */
async function cacheRemember({
  req = null,
  companyId = null,
  scope = null,
  module,
  resource,
  group,
  ttlSeconds = null,
  query = {},
  relevantPermissions = [],
  includeUserId = false,
  isCacheable = true,
  shouldCacheResult = null,
  loader,
} = {}) {
  if (typeof loader !== 'function') {
    throw new Error('cacheRemember requires a loader function');
  }

  const cfg = getRedisConfig();
  const cachingActive = Boolean(clientOverride || (cfg.enabled && cfg.cacheEnabled && cfg.canUseRedis));

  if (!cachingActive || !isCacheable) {
    recordMetric('bypasses');
    return { data: await loader(), cacheStatus: 'BYPASS' };
  }

  const resolvedScope = scope || (req ? buildVerifiedRequestScope(req, { includeUserId, relevantPermissions }) : null);
  const resolvedCompanyId = companyId || resolvedScope?.companyId || (req?.company?._id ? String(req.company._id) : null);

  if (!resolvedCompanyId || !resolvedScope) {
    recordMetric('bypasses');
    return { data: await loader(), cacheStatus: 'BYPASS' };
  }

  if (isGroupBypassed(resolvedCompanyId, group)) {
    recordMetric('bypasses');
    return { data: await loader(), cacheStatus: 'BYPASS' };
  }

  const client = getActiveCacheClient() || (await ensureCacheClient());
  if (!client) {
    recordMetric('mongoFallbacks');
    return { data: await loader(), cacheStatus: 'FALLBACK' };
  }

  const generation = await resolveGroupGeneration(resolvedCompanyId, group, client);
  if (!generation) {
    recordMetric('mongoFallbacks');
    return { data: await loader(), cacheStatus: 'FALLBACK' };
  }

  const cacheKey = buildCacheKey({
    companyId: resolvedCompanyId,
    module,
    resource,
    scope: resolvedScope,
    query,
    generation,
  });

  const cached = await cacheGet(cacheKey, { client });
  if (cached.hit) {
    recordMetric('hits');
    return { data: cached.value, cacheStatus: 'HIT', key: cacheKey };
  }

  recordMetric('misses');
  if (cached.reason === 'error' || cached.reason === 'unavailable') {
    recordMetric('mongoFallbacks');
    // Still execute MongoDB loader once without attempting failing cache write
    return { data: await loader(), cacheStatus: 'FALLBACK' };
  }

  // Coalesce concurrent cache misses ONLY for the exact same authorized cacheKey
  if (inFlightRequests.has(cacheKey)) {
    recordMetric('coalescedRequests');
    const sharedResult = await inFlightRequests.get(cacheKey);
    return { data: sharedResult, cacheStatus: 'COALESCED', key: cacheKey };
  }

  const epochAtStart = getLocalEpoch(resolvedCompanyId, group);
  const loadPromise = (async () => {
    const freshData = await loader();
    const resultCacheAllowed = typeof shouldCacheResult === 'function' ? Boolean(shouldCacheResult(freshData)) : true;
    // Prevent stale pre-mutation loader from populating cache if a mutation committed meanwhile
    const epochAfter = getLocalEpoch(resolvedCompanyId, group);
    if (resultCacheAllowed && epochAfter === epochAtStart && !isGroupBypassed(resolvedCompanyId, group)) {
      await cacheSet(cacheKey, freshData, ttlSeconds, { client, group });
    }
    return freshData;
  })();

  if (inFlightRequests.size < MAX_INFLIGHT_COALESCE) {
    inFlightRequests.set(cacheKey, loadPromise);
  }

  try {
    const data = await loadPromise;
    return { data, cacheStatus: 'MISS', key: cacheKey };
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

async function invalidateCacheGroup(companyId, group, opts = {}) {
  return invalidateCacheGroups(companyId, [group], {
    redisClientOverride: opts.redisClientOverride || clientOverride,
  });
}

async function invalidateCompanyCache(companyId, groups = Object.values(CACHE_GROUPS), opts = {}) {
  return invalidateCacheGroups(companyId, groups, {
    redisClientOverride: opts.redisClientOverride || clientOverride,
  });
}

async function invalidateWarehouseCache(companyId, _warehouseId = null, opts = {}) {
  return invalidateCacheGroups(
    companyId,
    [
      CACHE_GROUPS.WAREHOUSES,
      CACHE_GROUPS.WAREHOUSE_SUMMARIES,
      CACHE_GROUPS.INVENTORY,
      CACHE_GROUPS.STOCK_VALUATION,
      CACHE_GROUPS.STOCK_AGING,
      CACHE_GROUPS.DASHBOARD,
    ],
    { redisClientOverride: opts.redisClientOverride || clientOverride }
  );
}

async function invalidateUserCache(_userId, companyIds = [], opts = {}) {
  const results = [];
  for (const cid of companyIds) {
    results.push(
      await invalidateCacheGroups(
        cid,
        [CACHE_GROUPS.COMPANY_METADATA, CACHE_GROUPS.WAREHOUSES, CACHE_GROUPS.WAREHOUSE_SUMMARIES],
        { redisClientOverride: opts.redisClientOverride || clientOverride }
      )
    );
  }
  return results;
}

async function invalidateByMutation(reqOrCompanyId, eventName, opts = {}) {
  const companyId = reqOrCompanyId?.company?._id
    ? String(reqOrCompanyId.company._id)
    : reqOrCompanyId
    ? String(reqOrCompanyId)
    : null;
  if (!companyId) return { ok: true, skipped: true };
  return invalidateByEvent(companyId, eventName, {
    redisClientOverride: opts.redisClientOverride || clientOverride,
  });
}

module.exports = {
  CACHE_GROUPS,
  cacheGet,
  cacheSet,
  cacheDelete,
  cacheRemember,
  invalidateCacheGroup,
  invalidateCacheGroups,
  invalidateCompanyCache,
  invalidateWarehouseCache,
  invalidateUserCache,
  invalidateByMutation,
  getCacheMetrics,
  resetCacheMetrics,
  __setCacheClientOverrideForTests,
  __setMaxEntryBytesForTests,
  __resetCacheStateForTests,
};
