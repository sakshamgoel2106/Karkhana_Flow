const crypto = require('crypto');
const {
  createRateLimiter,
  clearRateLimitsForTest,
  __setRateLimitClientOverrideForTests,
} = require('../middleware/rateLimit.middleware');
const {
  invalidateCacheGroups,
  __resetCacheStateForTests,
  CACHE_GROUPS,
  getCacheMetrics,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');

/**
 * Simulates Redis ZSET + atomic Lua execution across multiple Node instances sharing one store.
 */
function createSharedAtomicRedisMock({ failEval = false } = {}) {
  const zsets = new Map();
  const kv = new Map();
  return {
    status: 'ready',
    zsets,
    kv,
    async eval(_script, _numKeys, redisKey, nowStr, windowMsStr, maxStr, member) {
      if (failEval) {
        throw Object.assign(new Error('Redis eval timeout'), { code: 'ETIMEDOUT' });
      }
      const now = Number(nowStr);
      const windowMs = Number(windowMsStr);
      const max = Number(maxStr);
      const cutoff = now - windowMs;

      const list = (zsets.get(redisKey) || []).filter((item) => item.score > cutoff);
      if (list.length >= max) {
        zsets.set(redisKey, list);
        const oldestTs = list[0]?.score ?? now;
        return [0, list.length, oldestTs];
      }
      list.push({ member, score: now });
      zsets.set(redisKey, list);
      return [1, list.length, now];
    },
    async set(key, value) {
      kv.set(key, value);
      return 'OK';
    },
    async get(key) {
      return kv.get(key) || null;
    },
  };
}

function invokeLimiter(limiter, reqOverrides = {}) {
  return new Promise((resolve) => {
    const headers = {};
    const req = {
      ip: '203.0.113.10',
      baseUrl: '/api/v1/auth',
      path: '/login',
      body: { email: 'sensitive.user@example.com' },
      ...reqOverrides,
    };
    const res = {
      setHeader(name, val) {
        headers[name] = val;
      },
    };
    limiter(req, res, (err) => {
      resolve({ err: err || null, headers });
    });
  });
}

describe('Redis Distributed Sliding-Window Rate Limiter Tests', () => {
  beforeEach(async () => {
    clearRateLimitsForTest();
    __setRateLimitClientOverrideForTests(null);
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
  });

  afterAll(async () => {
    clearRateLimitsForTest();
    __setRateLimitClientOverrideForTests(null);
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
  });

  test('enforces atomic concurrent limit across simulated backend instances with hashed keys and Retry-After', async () => {
    const sharedRedis = createSharedAtomicRedisMock();
    __setRateLimitClientOverrideForTests(sharedRedis);

    // Two independent middleware instances representing two serverless/container workers
    const instance1 = createRateLimiter({
      windowMs: 60000,
      max: 3,
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many sign-in attempts.',
      keyGenerator: (req) => `login:${req.ip}:${String(req.body?.email || '').toLowerCase()}`,
      enforceInTest: true,
    });
    const instance2 = createRateLimiter({
      windowMs: 60000,
      max: 3,
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many sign-in attempts.',
      keyGenerator: (req) => `login:${req.ip}:${String(req.body?.email || '').toLowerCase()}`,
      enforceInTest: true,
    });

    const concurrentHits = await Promise.all([
      invokeLimiter(instance1),
      invokeLimiter(instance2),
      invokeLimiter(instance1),
      invokeLimiter(instance2),
      invokeLimiter(instance1),
    ]);

    const passed = concurrentHits.filter((r) => !r.err);
    const blocked = concurrentHits.filter((r) => r.err);
    expect(passed).toHaveLength(3);
    expect(blocked).toHaveLength(2);
    expect(blocked[0].err.statusCode).toBe(429);
    expect(blocked[0].err.code).toBe('AUTH_RATE_LIMITED');
    expect(Number(blocked[0].headers['Retry-After'])).toBeGreaterThanOrEqual(1);

    // Verify no raw email is stored in Redis keys and cache invalidation leaves rate limits intact
    const keys = Array.from(sharedRedis.zsets.keys());
    expect(keys).toHaveLength(1);
    expect(keys[0]).toContain(':ratelimit:');
    expect(keys[0]).not.toContain('sensitive.user@example.com');

    await invalidateCacheGroups('comp-1', Object.values(CACHE_GROUPS), { redisClientOverride: sharedRedis });
    const afterCacheClear = await invokeLimiter(instance2);
    expect(afterCacheClear.err).not.toBeNull();
    expect(afterCacheClear.err.statusCode).toBe(429);
  });

  test('falls back cleanly to local sliding-window limiter when Redis eval fails', async () => {
    const failingRedis = createSharedAtomicRedisMock({ failEval: true });
    __setRateLimitClientOverrideForTests(failingRedis);

    const limiter = createRateLimiter({
      windowMs: 60000,
      max: 2,
      code: 'RATE_LIMIT_EXCEEDED',
      enforceInTest: true,
    });

    const r1 = await invokeLimiter(limiter);
    const r2 = await invokeLimiter(limiter);
    const r3 = await invokeLimiter(limiter);

    expect(r1.err).toBeNull();
    expect(r2.err).toBeNull();
    expect(r3.err).not.toBeNull();
    expect(r3.err.statusCode).toBe(429);
    expect(getCacheMetrics().rateLimitFallbacks).toBeGreaterThanOrEqual(3);
  });
});
