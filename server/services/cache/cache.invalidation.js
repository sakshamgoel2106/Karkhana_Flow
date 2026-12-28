const crypto = require('crypto');
const { getRedisConfig } = require('../../config/redis.config');
const { connectRedis, getRedisClient, markRedisFailure } = require('../redis.service');
const { CACHE_GROUPS, MUTATION_INVALIDATION_MAP, DEFAULT_GROUP_TTLS } = require('./cache.constants');
const { buildGenerationKey } = require('./cache.keys');
const { recordMetric } = require('./cache.metrics');

const GENERATION_KEY_TTL_SECONDS = 86400 * 7; // 7 days

// Process-local monotonic epochs & safety bypass windows per companyId::group
const localEpochs = new Map();
const localGenerations = new Map();
const failureBypassUntil = new Map();
const pendingRedisBumps = new Set();

function newGenerationToken() {
  return crypto.randomBytes(6).toString('hex');
}

function scopeKey(companyId, group) {
  return `${String(companyId || 'global')}::${String(group)}`;
}

function bumpLocalEpoch(companyId, group) {
  const sk = scopeKey(companyId, group);
  const next = (localEpochs.get(sk) || 0) + 1;
  localEpochs.set(sk, next);
  return next;
}

function getLocalEpoch(companyId, group) {
  return localEpochs.get(scopeKey(companyId, group)) || 0;
}

function markBypassWindow(companyId, group) {
  const sk = scopeKey(companyId, group);
  const groupTtlSec = DEFAULT_GROUP_TTLS[group] || getRedisConfig().cache.defaultTtl || 300;
  // Bypass stale Redis reads at least until the group's TTL boundary expires or recovery invalidation succeeds
  const bypassMs = Math.max(15000, groupTtlSec * 1000);
  failureBypassUntil.set(sk, Date.now() + bypassMs);
}

function clearBypassWindow(companyId, group) {
  failureBypassUntil.delete(scopeKey(companyId, group));
}

function isGroupBypassed(companyId, group) {
  const until = failureBypassUntil.get(scopeKey(companyId, group));
  if (!until) return false;
  if (Date.now() > until) {
    failureBypassUntil.delete(scopeKey(companyId, group));
    return false;
  }
  return true;
}

async function flushPendingBumps(client) {
  if (!client || pendingRedisBumps.size === 0) return;
  const pending = Array.from(pendingRedisBumps);
  for (const sk of pending) {
    const sep = sk.indexOf('::');
    if (sep <= 0) {
      pendingRedisBumps.delete(sk);
      continue;
    }
    const companyId = sk.slice(0, sep);
    const group = sk.slice(sep + 2);
    try {
      const nextToken = newGenerationToken();
      await client.set(buildGenerationKey(companyId, group), nextToken, 'EX', GENERATION_KEY_TTL_SECONDS);
      localGenerations.set(sk, nextToken);
      clearBypassWindow(companyId, group);
      pendingRedisBumps.delete(sk);
    } catch {
      break;
    }
  }
}

/**
 * Retrieves current collision-resistant generation token for (companyId, group).
 * On cold start or metadata eviction, creates a fresh random token via SET NX EX
 * so previously evicted generation cache entries can never become active again.
 */
async function resolveGroupGeneration(companyId, group, redisClientOverride = null) {
  const sk = scopeKey(companyId, group);
  const client = redisClientOverride || getRedisClient() || (await connectRedis());
  if (!client) {
    return null;
  }

  await flushPendingBumps(client);

  if (isGroupBypassed(companyId, group)) {
    return null;
  }

  const genKey = buildGenerationKey(companyId, group);
  try {
    let gen = await client.get(genKey);
    if (!gen) {
      const candidate = newGenerationToken();
      if (typeof client.set === 'function') {
        const setRes = await client.set(genKey, candidate, 'EX', GENERATION_KEY_TTL_SECONDS, 'NX');
        gen = setRes === 'OK' ? candidate : (await client.get(genKey)) || candidate;
      } else {
        gen = candidate;
      }
    }
    localGenerations.set(sk, gen);
    return gen;
  } catch (err) {
    const isTimeout = err?.code === 'ETIMEDOUT' || String(err?.message || '').toLowerCase().includes('timeout');
    recordMetric(isTimeout ? 'commandTimeouts' : 'redisErrors');
    markRedisFailure(err);
    return null;
  }
}

/**
 * Atomically rotates cache generation token(s) for company-scoped cache groups.
 * Never throws: records invalidationFailure + activates safe local bypass window on outage
 * so committed database writes are never masked or followed by stale cached reads.
 */
async function invalidateCacheGroups(companyId, groups = [], { redisClientOverride = null } = {}) {
  if (!companyId || !Array.isArray(groups) || groups.length === 0) {
    return { ok: true, groups: [], failed: [] };
  }

  const uniqueGroups = [...new Set(groups.filter(Boolean))];
  for (const g of uniqueGroups) {
    bumpLocalEpoch(companyId, g);
  }

  const cfg = getRedisConfig();
  if (!cfg.cacheEnabled && !redisClientOverride) {
    return { ok: true, skipped: true, groups: uniqueGroups, failed: [] };
  }

  const client = redisClientOverride || getRedisClient() || (await connectRedis());
  if (!client) {
    for (const g of uniqueGroups) {
      markBypassWindow(companyId, g);
      pendingRedisBumps.add(scopeKey(companyId, g));
      recordMetric('invalidationFailures');
    }
    return { ok: false, fallbackBypassed: true, groups: uniqueGroups, failed: uniqueGroups };
  }

  const failed = [];
  for (const g of uniqueGroups) {
    const sk = scopeKey(companyId, g);
    const nextToken = newGenerationToken();
    const genKey = buildGenerationKey(companyId, g);
    try {
      await client.set(genKey, nextToken, 'EX', GENERATION_KEY_TTL_SECONDS);
      localGenerations.set(sk, nextToken);
      clearBypassWindow(companyId, g);
      pendingRedisBumps.delete(sk);
      recordMetric('invalidations');
    } catch (err) {
      markBypassWindow(companyId, g);
      pendingRedisBumps.add(sk);
      failed.push(g);
      recordMetric('invalidationFailures');
      const isTimeout = err?.code === 'ETIMEDOUT' || String(err?.message || '').toLowerCase().includes('timeout');
      recordMetric(isTimeout ? 'commandTimeouts' : 'redisErrors');
      markRedisFailure(err);
    }
  }

  return {
    ok: failed.length === 0,
    groups: uniqueGroups,
    failed,
  };
}

async function invalidateByEvent(companyId, eventName, opts = {}) {
  const groups = MUTATION_INVALIDATION_MAP[eventName] || [];
  return invalidateCacheGroups(companyId, groups, opts);
}

function __resetInvalidationStateForTests() {
  localEpochs.clear();
  localGenerations.clear();
  failureBypassUntil.clear();
  pendingRedisBumps.clear();
}

module.exports = {
  CACHE_GROUPS,
  GENERATION_KEY_TTL_SECONDS,
  resolveGroupGeneration,
  invalidateCacheGroups,
  invalidateByEvent,
  getLocalEpoch,
  isGroupBypassed,
  __resetInvalidationStateForTests,
};
