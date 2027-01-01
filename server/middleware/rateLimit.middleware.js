const crypto = require('crypto');
const net = require('net');
const { AppError } = require('../utils/appError');
const { getRedisConfig } = require('../config/redis.config');
const { RATE_LIMIT_POLICIES, IN_MEMORY_MAX_BUCKETS } = require('../config/rateLimit.config');
const { connectRedis, getRedisClient, markRedisFailure, markRedisSuccess } = require('../services/redis.service');
const { buildRateLimitKey } = require('../services/cache/cache.keys');
const { recordMetric, recordRateLimitOutcome } = require('../services/cache/cache.metrics');

const buckets = new Map();
let rateLimitClientOverride = null;

/**
 * Atomic sliding-window Lua script using authoritative Redis server TIME.
 * Cleans expired timestamps, computes remaining quota, and sets deterministic key expiration.
 * Returns { allowed (1|0), currentCount, oldestTsMs, serverNowMs, remaining }.
 */
const SLIDING_WINDOW_LUA = `
local t = redis.call('TIME')
local nowMs = (tonumber(t[1]) * 1000) + math.floor(tonumber(t[2]) / 1000)
local key = KEYS[1]
local windowMs = tonumber(ARGV[1])
local maxLimit = tonumber(ARGV[2])
local member = ARGV[3]
local cutoff = nowMs - windowMs
redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local current = redis.call('ZCARD', key)
if current >= maxLimit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestTs = oldest[2] and tonumber(oldest[2]) or nowMs
  local ttlMs = math.max(1000, windowMs - (nowMs - oldestTs))
  redis.call('PEXPIRE', key, math.max(windowMs, ttlMs))
  return {0, current, oldestTs, nowMs, 0}
end
redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs)
local oldestAfter = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local oldestTs = oldestAfter[2] and tonumber(oldestAfter[2]) or nowMs
return {1, current + 1, oldestTs, nowMs, math.max(0, maxLimit - (current + 1))}
`;

function clearRateLimitsForTest() {
  buckets.clear();
}

function __setRateLimitClientOverrideForTests(mockClient) {
  rateLimitClientOverride = mockClient || null;
}

/**
 * Normalizes IPv4, IPv4-mapped IPv6 (::ffff:a.b.c.d), and IPv6 addresses consistently.
 * Reads Express-resolved req.ip / socket remoteAddress rather than raw client headers.
 */
function normalizeClientIp(rawIp) {
  let clean = String(rawIp || '').trim();
  if (!clean) return 'unknown';
  if (clean.startsWith('[') && clean.includes(']')) {
    clean = clean.slice(1, clean.indexOf(']'));
  }
  if (clean.toLowerCase().startsWith('::ffff:')) {
    const v4Candidate = clean.slice(7);
    if (net.isIPv4(v4Candidate)) {
      clean = v4Candidate;
    }
  }
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx > 0) {
    clean = clean.slice(0, zoneIdx);
  }
  if (net.isIPv4(clean)) return clean;
  if (net.isIPv6(clean)) return clean.toLowerCase();
  return clean.slice(0, 64);
}

function extractClientIp(req) {
  const candidate = req?.ip || req?.socket?.remoteAddress || req?.connection?.remoteAddress || '';
  return normalizeClientIp(candidate);
}

function evictBoundedBuckets(now) {
  for (const [k, entry] of buckets.entries()) {
    if (!entry || entry.expiresAt <= now) {
      buckets.delete(k);
    }
  }
  while (buckets.size >= IN_MEMORY_MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

function evaluateLocalSlidingWindow(localKey, windowMs, max) {
  const now = Date.now();
  const prevEntry = buckets.get(localKey);
  const prevStamps = Array.isArray(prevEntry?.stamps) ? prevEntry.stamps : [];
  const active = prevStamps.filter((ts) => now - ts < windowMs);

  if (active.length >= max) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    buckets.set(localKey, { stamps: active, expiresAt: now + windowMs });
    return {
      allowed: false,
      limit: max,
      remaining: 0,
      retryAfterSec,
      resetSec: retryAfterSec,
      backend: 'memory',
    };
  }

  active.push(now);
  if (!buckets.has(localKey) && buckets.size >= IN_MEMORY_MAX_BUCKETS) {
    evictBoundedBuckets(now);
  }
  buckets.set(localKey, { stamps: active, expiresAt: now + windowMs });

  const oldest = active[0] || now;
  const resetSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));

  return {
    allowed: true,
    limit: max,
    remaining: Math.max(0, max - active.length),
    retryAfterSec: 0,
    resetSec,
    backend: 'memory',
  };
}

/**
 * Evaluates an atomic sliding-window rate limit via Redis Lua (reusing singleton Redis command client),
 * falling back cleanly to bounded in-memory sliding window when Redis is disabled or unavailable.
 */
async function evaluateRateLimit({
  key,
  policy = 'custom',
  windowMs = 60 * 1000,
  max = 60,
} = {}) {
  const startedAt = Date.now();
  const localKey = String(key || 'default');
  const cfg = getRedisConfig();
  const useRedis = Boolean(rateLimitClientOverride || cfg.rateLimitEnabled);

  if (!useRedis) {
    const outcome = evaluateLocalSlidingWindow(localKey, windowMs, max);
    recordRateLimitOutcome({
      policy,
      allowed: outcome.allowed,
      backend: 'memory',
      latencyMs: Date.now() - startedAt,
      redisFailed: false,
    });
    return outcome;
  }

  const client = rateLimitClientOverride || getRedisClient() || (await connectRedis());
  if (!client || typeof client.eval !== 'function') {
    recordMetric('rateLimitFallbacks');
    const outcome = evaluateLocalSlidingWindow(localKey, windowMs, max);
    recordRateLimitOutcome({
      policy,
      allowed: outcome.allowed,
      backend: 'memory',
      latencyMs: Date.now() - startedAt,
      redisFailed: false,
    });
    return outcome;
  }

  try {
    const redisKey = buildRateLimitKey(localKey);
    const member = `${Date.now()}:${crypto.randomBytes(6).toString('hex')}`;
    const evalResult = await client.eval(
      SLIDING_WINDOW_LUA,
      1,
      redisKey,
      String(windowMs),
      String(max),
      member
    );

    markRedisSuccess();
    const allowed = Number(evalResult?.[0]) === 1;
    const oldestTsMs = Number(evalResult?.[2]) || Date.now();
    const serverNowMs = Number(evalResult?.[3]) || Date.now();
    const remaining = Math.max(0, Number(evalResult?.[4] ?? (allowed ? max - Number(evalResult?.[1] || 1) : 0)));
    const resetSec = Math.max(1, Math.ceil((windowMs - Math.max(0, serverNowMs - oldestTsMs)) / 1000));
    const retryAfterSec = allowed ? 0 : resetSec;

    recordRateLimitOutcome({
      policy,
      allowed,
      backend: 'redis',
      latencyMs: Date.now() - startedAt,
      redisFailed: false,
    });

    return {
      allowed,
      limit: max,
      remaining,
      retryAfterSec,
      resetSec,
      backend: 'redis',
    };
  } catch (err) {
    recordMetric('rateLimitFallbacks');
    recordMetric('redisErrors');
    markRedisFailure(err);

    const outcome = evaluateLocalSlidingWindow(localKey, windowMs, max);
    recordRateLimitOutcome({
      policy,
      allowed: outcome.allowed,
      backend: 'memory',
      latencyMs: Date.now() - startedAt,
      redisFailed: true,
    });
    return outcome;
  }
}

/**
 * Derives a multi-tenant rate-limit key using verified backend identities only.
 * Never trusts dynamic route IDs or unverified company headers.
 */
function resolvePolicyKey(policyCfg, req, customKeyGenerator = null) {
  if (typeof customKeyGenerator === 'function') {
    return String(customKeyGenerator(req) || 'default');
  }

  const name = policyCfg.name || 'custom';
  const ip = extractClientIp(req);
  const normalizedEmail = String(req?.body?.email || '').toLowerCase().trim();
  const companyId = req?.company?._id ? String(req.company._id) : null;
  const userId = req?.user?._id ? String(req.user._id) : null;

  switch (policyCfg.scope) {
    case 'ip_email':
      return `policy:${name}:ip:${ip}:acct:${normalizedEmail || '_missing_'}`;
    case 'email':
      return `policy:${name}:acct:${normalizedEmail || `ip:${ip}`}`;
    case 'user':
      return userId ? `policy:${name}:u:${userId}` : `policy:${name}:ip:${ip}`;
    case 'company_user':
      if (companyId && userId) {
        return `policy:${name}:co:${companyId}:u:${userId}`;
      }
      return userId ? `policy:${name}:u:${userId}` : `policy:${name}:ip:${ip}`;
    case 'company_or_user':
      if (companyId && userId) {
        return `policy:${name}:co:${companyId}:u:${userId}`;
      }
      if (userId) {
        return `policy:${name}:u:${userId}`;
      }
      return `policy:${name}:ip:${ip}`;
    case 'ip':
    default:
      return `policy:${name}:ip:${ip}`;
  }
}

/**
 * Factory accepting either a named policy object/key from rateLimit.config.js or custom options.
 * Preserves existing test flags (enforceInTest, ENABLE_RATE_LIMIT_IN_TEST=1).
 */
function createRateLimiter(policyOrOptions = {}) {
  const resolved =
    typeof policyOrOptions === 'string'
      ? RATE_LIMIT_POLICIES[policyOrOptions] || {}
      : policyOrOptions || {};

  const {
    name: policyName = 'custom',
    windowMs = 15 * 60 * 1000,
    max = 20,
    code = 'RATE_LIMIT_EXCEEDED',
    message = 'Too many requests. Please wait a moment before trying again.',
    scope = 'ip',
    keyGenerator = null,
    enforceInTest = false,
  } = resolved;

  const policyCfg = { name: policyName, windowMs, max, code, message, scope };

  return async function rateLimitMiddleware(req, res, next) {
    if (req.method === 'OPTIONS') {
      return next();
    }

    const isTestEnv = process.env.NODE_ENV === 'test';
    if (isTestEnv && !enforceInTest && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1') {
      return next();
    }

    // Never double-count the same request twice against the exact same policy name
    if (!req._kfRateLimitedPolicies) {
      req._kfRateLimitedPolicies = new Set();
    }
    if (req._kfRateLimitedPolicies.has(policyName)) {
      return next();
    }
    req._kfRateLimitedPolicies.add(policyName);

    const rawKey = resolvePolicyKey(policyCfg, req, keyGenerator);
    const outcome = await evaluateRateLimit({
      key: rawKey,
      policy: policyName,
      windowMs,
      max,
    });

    if (res && typeof res.setHeader === 'function') {
      res.setHeader('RateLimit-Limit', String(outcome.limit));
      res.setHeader('RateLimit-Remaining', String(outcome.remaining));
      res.setHeader('RateLimit-Reset', String(outcome.resetSec));
    }

    if (!outcome.allowed) {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('Retry-After', String(outcome.retryAfterSec));
      }
      return next(
        new AppError(message, {
          statusCode: 429,
          code,
          retryAfter: outcome.retryAfterSec,
        })
      );
    }

    return next();
  };
}

module.exports = {
  createRateLimiter,
  evaluateRateLimit,
  clearRateLimitsForTest,
  extractClientIp,
  normalizeClientIp,
  resolvePolicyKey,
  __setRateLimitClientOverrideForTests,
  SLIDING_WINDOW_LUA,
};
