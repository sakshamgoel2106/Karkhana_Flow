const crypto = require('crypto');
const { AppError } = require('../utils/appError');
const { getRedisConfig } = require('../config/redis.config');
const { connectRedis, getRedisClient, markRedisFailure } = require('../services/redis.service');
const { buildRateLimitKey } = require('../services/cache/cache.keys');
const { recordMetric } = require('../services/cache/cache.metrics');

const buckets = new Map();
let rateLimitClientOverride = null;

// Atomic sliding-window Lua script: removes expired hits, checks limit, and adds unique member cleanly
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxLimit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - windowMs
redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local current = redis.call('ZCARD', key)
if current >= maxLimit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestTs = now
  if oldest[2] then oldestTs = tonumber(oldest[2]) end
  return {0, current, oldestTs}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return {1, current + 1, now}
`;

function clearRateLimitsForTest() {
  buckets.clear();
}

function __setRateLimitClientOverrideForTests(mockClient) {
  rateLimitClientOverride = mockClient || null;
}

function applyLocalSlidingWindow(key, windowMs, max, code, message, res, next) {
  const now = Date.now();
  const prev = buckets.get(key) || [];
  const active = prev.filter((ts) => now - ts < windowMs);

  if (active.length >= max) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return next(
      new AppError(message, {
        statusCode: 429,
        code,
      })
    );
  }

  active.push(now);
  buckets.set(key, active);

  // Opportunistic bounded sweep to prevent unbounded map growth on long-lived workers
  if (buckets.size > 5000) {
    for (const [k, stamps] of buckets.entries()) {
      if (!stamps.some((ts) => now - ts < windowMs)) {
        buckets.delete(k);
      }
    }
  }

  return next();
}

/**
 * Sliding-window rate limiter factory supporting optional Redis Cloud distributed atomic enforcement
 * with automatic fallback to local in-memory buckets when Redis is disabled or unavailable.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  code = 'RATE_LIMIT_EXCEEDED',
  message = 'Too many requests. Please wait a moment before trying again.',
  keyGenerator = null,
  enforceInTest = false,
} = {}) {
  return async function rateLimitMiddleware(req, res, next) {
    const isTestEnv = process.env.NODE_ENV === 'test';
    if (isTestEnv && !enforceInTest && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1') {
      return next();
    }

    const rawKey = typeof keyGenerator === 'function'
      ? keyGenerator(req)
      : `${req.ip || 'unknown'}:${req.baseUrl || ''}${req.path || ''}`;
    const localKey = String(rawKey || 'default');

    const cfg = getRedisConfig();
    const useRedisLimiter = Boolean(rateLimitClientOverride || cfg.rateLimitEnabled);

    if (!useRedisLimiter) {
      return applyLocalSlidingWindow(localKey, windowMs, max, code, message, res, next);
    }

    const client = rateLimitClientOverride || getRedisClient() || (await connectRedis());
    if (!client || typeof client.eval !== 'function') {
      recordMetric('rateLimitFallbacks');
      return applyLocalSlidingWindow(localKey, windowMs, max, code, message, res, next);
    }

    try {
      const redisKey = buildRateLimitKey(localKey);
      const now = Date.now();
      const member = `${now}:${crypto.randomBytes(4).toString('hex')}`;
      const evalResult = await client.eval(
        SLIDING_WINDOW_LUA,
        1,
        redisKey,
        String(now),
        String(windowMs),
        String(max),
        member
      );

      const allowed = Number(evalResult?.[0]) === 1;
      const oldestTs = Number(evalResult?.[2]) || now;

      if (!allowed) {
        const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldestTs)) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return next(
          new AppError(message, {
            statusCode: 429,
            code,
          })
        );
      }

      return next();
    } catch (err) {
      recordMetric('rateLimitFallbacks');
      recordMetric('redisErrors');
      markRedisFailure(err);
      return applyLocalSlidingWindow(localKey, windowMs, max, code, message, res, next);
    }
  };
}

module.exports = {
  createRateLimiter,
  clearRateLimitsForTest,
  __setRateLimitClientOverrideForTests,
  SLIDING_WINDOW_LUA,
};
