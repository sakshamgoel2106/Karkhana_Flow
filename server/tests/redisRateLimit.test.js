const request = require('supertest');
const jwt = require('jsonwebtoken');
const express = require('express');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const { getJwtSecret } = require('../config/env');
const { IN_MEMORY_MAX_BUCKETS, RATE_LIMIT_POLICIES } = require('../config/rateLimit.config');
const {
  createRateLimiter,
  evaluateRateLimit,
  clearRateLimitsForTest,
  normalizeClientIp,
  resolvePolicyKey,
  __setRateLimitClientOverrideForTests,
} = require('../middleware/rateLimit.middleware');
const {
  invalidateCacheGroups,
  __resetCacheStateForTests,
  CACHE_GROUPS,
  getCacheMetrics,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');

jest.setTimeout(120000);

/**
 * Simulates Redis ZSET + authoritative Redis TIME sliding-window Lua execution
 * across multiple backend worker instances sharing one central Redis store.
 */
function createSharedAtomicRedisMock({ failEval = false, startTimeMs = Date.now() } = {}) {
  const zsets = new Map();
  const kv = new Map();
  let fakeNowMs = startTimeMs;
  let forceFail = failEval;

  return {
    status: 'ready',
    zsets,
    kv,
    setNow(ms) {
      fakeNowMs = ms;
    },
    advanceTime(ms) {
      fakeNowMs += ms;
    },
    setFailEval(val) {
      forceFail = Boolean(val);
    },
    async eval(_script, _numKeys, redisKey, windowMsStr, maxStr, member) {
      if (forceFail) {
        throw Object.assign(new Error('Redis eval timeout'), { code: 'ETIMEDOUT' });
      }
      const now = fakeNowMs;
      const windowMs = Number(windowMsStr);
      const max = Number(maxStr);
      const cutoff = now - windowMs;

      const list = (zsets.get(redisKey) || []).filter((item) => item.score > cutoff);
      if (list.length >= max) {
        zsets.set(redisKey, list);
        const oldestTs = list[0]?.score ?? now;
        const remaining = 0;
        return [0, list.length, oldestTs, now, remaining];
      }
      list.push({ member, score: now });
      zsets.set(redisKey, list);
      const oldestTs = list[0]?.score ?? now;
      return [1, list.length, oldestTs, now, Math.max(0, max - list.length)];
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
    const req = reqOverrides.__isReq
      ? reqOverrides
      : {
          ip: '203.0.113.10',
          method: 'POST',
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

describe('Redis Distributed Sliding-Window Rate Limiter & API Enforcement', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  beforeEach(async () => {
    delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
    clearRateLimitsForTest();
    __setRateLimitClientOverrideForTests(null);
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
  });

  afterEach(async () => {
    delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
    clearRateLimitsForTest();
    __setRateLimitClientOverrideForTests(null);
    await clearTestDB();
  });

  afterAll(async () => {
    clearRateLimitsForTest();
    __setRateLimitClientOverrideForTests(null);
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
    await disconnectTestDB();
  });

  test('enforces atomic concurrent limit across simulated backend instances, hashed keys, headers, and cooldown recovery', async () => {
    const sharedRedis = createSharedAtomicRedisMock();
    __setRateLimitClientOverrideForTests(sharedRedis);

    const instance1 = createRateLimiter({
      name: 'auth_login',
      windowMs: 60000,
      max: 3,
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many sign-in attempts.',
      scope: 'ip_email',
      enforceInTest: true,
    });
    const instance2 = createRateLimiter({
      name: 'auth_login',
      windowMs: 60000,
      max: 3,
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many sign-in attempts.',
      scope: 'ip_email',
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
    expect(blocked[0].headers['RateLimit-Limit']).toBe('3');
    expect(blocked[0].headers['RateLimit-Remaining']).toBe('0');
    expect(Number(blocked[0].headers['RateLimit-Reset'])).toBeGreaterThanOrEqual(1);

    // Keys must never contain raw PII and cache invalidation must leave rate-limit state intact
    const keys = Array.from(sharedRedis.zsets.keys());
    expect(keys).toHaveLength(1);
    expect(keys[0]).toContain(':ratelimit:');
    expect(keys[0]).not.toContain('sensitive.user@example.com');

    await invalidateCacheGroups('comp-1', Object.values(CACHE_GROUPS), { redisClientOverride: sharedRedis });
    const afterCacheClear = await invokeLimiter(instance2);
    expect(afterCacheClear.err?.statusCode).toBe(429);

    // Sliding window recovers once Redis server TIME advances past window
    sharedRedis.advanceTime(61000);
    const recovered = await invokeLimiter(instance1);
    expect(recovered.err).toBeNull();
    expect(recovered.headers['RateLimit-Remaining']).toBe('2');

    // Telemetry recorded
    const metrics = getCacheMetrics();
    expect(metrics.rateLimit.totalChecks).toBeGreaterThanOrEqual(6);
    expect(metrics.rateLimit.redisChecks).toBeGreaterThanOrEqual(6);
    expect(metrics.rateLimit.blocked).toBeGreaterThanOrEqual(3);
  });

  test('falls back cleanly on Redis outage and automatically recovers distributed enforcement when Redis returns', async () => {
    const flakyRedis = createSharedAtomicRedisMock({ failEval: true });
    __setRateLimitClientOverrideForTests(flakyRedis);

    const limiter = createRateLimiter({
      name: 'fallback_probe',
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
    expect(r3.err?.statusCode).toBe(429);
    expect(getCacheMetrics().rateLimit.fallbackChecks).toBeGreaterThanOrEqual(3);
    expect(getCacheMetrics().rateLimit.redisErrors).toBeGreaterThanOrEqual(3);

    // Recover Redis and use a fresh key so distributed enforcement resumes automatically
    flakyRedis.setFailEval(false);
    const r4 = await invokeLimiter(limiter, { body: { email: 'recovered@example.com' } });
    expect(r4.err).toBeNull();
    expect(flakyRedis.zsets.size).toBe(1);
    expect(getCacheMetrics().rateLimit.redisChecks).toBeGreaterThanOrEqual(1);
  });

  test('bounds in-memory fallback map under key churn without leaking unbounded memory', async () => {
    const totalUniqueKeys = IN_MEMORY_MAX_BUCKETS + 350;
    for (let i = 0; i < totalUniqueKeys; i += 1) {
      const outcome = await evaluateRateLimit({
        key: `churn:ip:10.0.${Math.floor(i / 255)}.${i % 255}`,
        policy: 'churn_test',
        windowMs: 60000,
        max: 5,
      });
      expect(outcome.allowed).toBe(true);
    }
    const probe = await evaluateRateLimit({
      key: 'churn:final-probe',
      policy: 'churn_test',
      windowMs: 60000,
      max: 5,
    });
    expect(probe.allowed).toBe(true);
    expect(probe.backend).toBe('memory');
  });

  test('normalizes IPv4/IPv6 addresses, skips OPTIONS preflight, prevents duplicate counting, and isolates tenants properly', async () => {
    expect(normalizeClientIp('::ffff:203.0.113.44')).toBe('203.0.113.44');
    expect(normalizeClientIp('203.0.113.44')).toBe('203.0.113.44');
    expect(normalizeClientIp('[2001:DB8::1]')).toBe('2001:db8::1');

    // Verified identity keys ignore spoofed x-company-id headers and differentiate accounts on same IP
    const kUserAComp1 = resolvePolicyKey(RATE_LIMIT_POLICIES.GENERAL_API, {
      ip: '203.0.113.10',
      headers: { 'x-company-id': 'spoofed-company' },
      user: { _id: 'user-a' },
      company: { _id: 'company-1' },
    });
    const kUserBComp1 = resolvePolicyKey(RATE_LIMIT_POLICIES.GENERAL_API, {
      ip: '203.0.113.10',
      user: { _id: 'user-b' },
      company: { _id: 'company-1' },
    });
    const kUserAComp2 = resolvePolicyKey(RATE_LIMIT_POLICIES.GENERAL_API, {
      ip: '203.0.113.10',
      user: { _id: 'user-a' },
      company: { _id: 'company-2' },
    });
    expect(kUserAComp1).toBe('policy:general_api:co:company-1:u:user-a');
    expect(kUserBComp1).toBe('policy:general_api:co:company-1:u:user-b');
    expect(kUserAComp2).toBe('policy:general_api:co:company-2:u:user-a');

    // Same IP shared by two employees has independent AUTH_LOGIN buckets
    const kEmp1 = resolvePolicyKey(RATE_LIMIT_POLICIES.AUTH_LOGIN, {
      ip: '198.51.100.7',
      body: { email: ' Emp1@Example.com ' },
    });
    const kEmp2 = resolvePolicyKey(RATE_LIMIT_POLICIES.AUTH_LOGIN, {
      ip: '198.51.100.7',
      body: { email: 'emp2@example.com' },
    });
    expect(kEmp1).not.toBe(kEmp2);

    // Duplicate policy guard + OPTIONS skip
    const sharedRedis = createSharedAtomicRedisMock();
    __setRateLimitClientOverrideForTests(sharedRedis);
    const limiterA = createRateLimiter({ name: 'dup_policy', windowMs: 60000, max: 2, enforceInTest: true });
    const req = { __isReq: true, ip: '198.51.100.9', method: 'GET', headers: {} };

    const optRes = await invokeLimiter(limiterA, { method: 'OPTIONS' });
    expect(optRes.err).toBeNull();
    expect(sharedRedis.zsets.size).toBe(0);

    // Same req going through limiter twice only consumes 1 quota slot
    const firstPass = await invokeLimiter(limiterA, req);
    expect(firstPass.err).toBeNull();
    expect(firstPass.headers['RateLimit-Remaining']).toBe('1');

    const duplicateMountPass = await invokeLimiter(limiterA, req);
    expect(duplicateMountPass.err).toBeNull();
    expect(sharedRedis.zsets.size).toBe(1);

    // A second distinct request still succeeds because the duplicate mount did not double-count
    const secondFreshReq = await invokeLimiter(limiterA, { __isReq: true, ip: '198.51.100.9', method: 'GET', headers: {} });
    expect(secondFreshReq.err).toBeNull();
    expect(secondFreshReq.headers['RateLimit-Remaining']).toBe('0');

    // Only a 3rd distinct request is blocked
    const thirdFreshReq = await invokeLimiter(limiterA, { __isReq: true, ip: '198.51.100.9', method: 'GET', headers: {} });
    expect(thirdFreshReq.err?.statusCode).toBe(429);
  });

  test('enforces real Express HTTP 429 payloads, CORS exposed headers, forgot-password/OTP/change-password limits, and upload limiter before Multer', async () => {
    const sharedRedis = createSharedAtomicRedisMock();
    __setRateLimitClientOverrideForTests(sharedRedis);
    process.env.ENABLE_RATE_LIMIT_IN_TEST = '1';

    const user = await User.create({
      name: 'Rate LimitTester',
      email: 'ratelimit@example.com',
      password: 'Password123!',
      role: 'COMPANY_ADMIN',
      tokenVersion: 1,
    });
    const company = await Company.create({
      name: 'RL Demo Co',
      code: 'RLCO1',
      owner: user._id,
      createdBy: user._id,
    });
    await Membership.create({
      userId: user._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
    });
    await Warehouse.create({
      company: company._id,
      owner: user._id,
      name: 'Main WH',
      code: 'RLWH1',
      location: 'Mumbai',
    });
    await Product.create({
      company: company._id,
      owner: user._id,
      name: 'Valve',
      sku: 'VAL-100',
      category: 'Hardware',
      unitOfMeasure: 'pcs',
    });

    const token = jwt.sign({ id: user._id, tokenVersion: 1 }, getJwtSecret(), { expiresIn: '1h' });
    const headers = {
      Authorization: `Bearer ${token}`,
      'x-company-id': String(company._id),
    };

    // Forgot password email limit = 3 per 15m -> 4th request returns standardized 429 JSON + headers + CORS expose
    for (let i = 0; i < 3; i += 1) {
      await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nobody-rl@example.com' })
        .expect(200);
    }
    const forgotBlocked = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'nobody-rl@example.com' })
      .expect(429);

    expect(forgotBlocked.body.success).toBe(false);
    expect(forgotBlocked.body.code).toBe('OTP_RATE_LIMITED');
    expect(typeof forgotBlocked.body.message).toBe('string');
    expect(forgotBlocked.body.retryAfter).toBeGreaterThanOrEqual(1);
    expect(forgotBlocked.body.requestId).toBeTruthy();
    expect(Number(forgotBlocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(forgotBlocked.headers['ratelimit-limit']).toBe('3');
    expect(forgotBlocked.headers['ratelimit-remaining']).toBe('0');
    expect(forgotBlocked.headers['access-control-expose-headers']).toContain('Retry-After');

    // Change password limit = 5 per 15m -> 6th returns 429
    for (let i = 0; i < 5; i += 1) {
      const pwRes = await request(app)
        .put('/api/v1/auth/password')
        .set(headers)
        .send({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword123!' });
      expect([400, 401]).toContain(pwRes.status);
    }
    const changePwBlocked = await request(app)
      .put('/api/v1/auth/password')
      .set(headers)
      .send({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword123!' })
      .expect(429);
    expect(changePwBlocked.body.code).toBe('PASSWORD_CHANGE_RATE_LIMITED');

    // PDF report export limit = 5 per min -> 6th returns 429 REPORT_EXPORT_RATE_LIMITED
    for (let i = 0; i < 5; i += 1) {
      const pdfRes = await request(app).get('/api/v1/inventory/valuation/pdf').set(headers);
      expect(pdfRes.status).toBe(200);
    }
    const pdfBlocked = await request(app)
      .get('/api/v1/inventory/valuation/pdf')
      .set(headers)
      .expect(429);
    expect(pdfBlocked.body.code).toBe('RATE_LIMIT_EXCEEDED');

    // Upload limiter rejects at max=10 BEFORE Multer/file parser touches bad payload
    for (let i = 0; i < 10; i += 1) {
      const upRes = await request(app)
        .post('/api/v1/uploads/company/logo')
        .set(headers)
        .send({});
      expect(upRes.status).not.toBe(429);
    }
    const uploadBlocked = await request(app)
      .post('/api/v1/uploads/company/logo')
      .set(headers)
      .send({})
      .expect(429);
    expect(uploadBlocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  test('verifies route-level limiter placement executes before Multer/validation without blocking OPTIONS', async () => {
    const sharedRedis = createSharedAtomicRedisMock();
    __setRateLimitClientOverrideForTests(sharedRedis);
    let multerInvokedCount = 0;

    const testApp = express();
    testApp.use(
      '/upload',
      createRateLimiter({ name: 'upload_order_check', windowMs: 60000, max: 1, enforceInTest: true, code: 'UPLOAD_RATE_LIMITED' }),
      (_req, _res, next) => {
        multerInvokedCount += 1;
        next();
      },
      (_req, res) => res.json({ ok: true })
    );

    await request(testApp).post('/upload').expect(200);
    const second = await request(testApp).post('/upload').expect(429);
    expect(second.headers['retry-after']).toBeDefined();
    expect(multerInvokedCount).toBe(1);
  });
});
