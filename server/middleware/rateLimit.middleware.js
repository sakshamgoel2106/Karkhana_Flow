const { AppError } = require('../utils/appError');

const buckets = new Map();

function clearRateLimitsForTest() {
  buckets.clear();
}

/**
 * Lightweight in-memory sliding-window rate limiter factory.
 * Bypasses only in automated test runs unless ENABLE_RATE_LIMIT_IN_TEST=1 is set
 * or the caller supplies enforceInTest: true.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  code = 'RATE_LIMIT_EXCEEDED',
  message = 'Too many requests. Please wait a moment before trying again.',
  keyGenerator = null,
  enforceInTest = false,
} = {}) {
  return function rateLimitMiddleware(req, res, next) {
    const isTestEnv = process.env.NODE_ENV === 'test';
    if (isTestEnv && !enforceInTest && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1') {
      return next();
    }

    const now = Date.now();
    const rawKey = typeof keyGenerator === 'function'
      ? keyGenerator(req)
      : `${req.ip || 'unknown'}:${req.baseUrl || ''}${req.path || ''}`;
    const key = String(rawKey || 'default');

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
  };
}

module.exports = {
  createRateLimiter,
  clearRateLimitsForTest,
};
