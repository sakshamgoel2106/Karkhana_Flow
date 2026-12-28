const EventEmitter = require('events');
const {
  getRedisConfig,
  parseRedisUrl,
  resolveCacheEnvironment,
  buildSanitizedConfigSummary,
} = require('../config/redis.config');
const {
  connectRedis,
  getRedisClient,
  isRedisReady,
  disconnectRedis,
  getRedisHealth,
  __setRedisClientFactoryForTests,
  __resetRedisStateForTests,
} = require('../services/redis.service');

class FakeRedisClient extends EventEmitter {
  constructor({ delayMs = 0, shouldFailConnect = false, failError = null } = {}) {
    super();
    this.status = 'wait';
    this.delayMs = delayMs;
    this.shouldFailConnect = shouldFailConnect;
    this.failError = failError || Object.assign(new Error('Connection refused'), { code: 'ECONNREFUSED' });
    this.quitCalled = false;
    this.disconnectCalled = false;
  }

  async connect() {
    this.status = 'connecting';
    this.emit('connect');
    if (this.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.delayMs));
    }
    if (this.shouldFailConnect) {
      this.status = 'close';
      this.emit('error', this.failError);
      this.emit('close');
      throw this.failError;
    }
    this.status = 'ready';
    this.emit('ready');
  }

  async quit() {
    this.quitCalled = true;
    this.status = 'end';
    this.emit('end');
    return 'OK';
  }

  disconnect() {
    this.disconnectCalled = true;
    this.status = 'end';
  }
}

describe('Redis Configuration (REDIS_ENABLED & REDIS_URL) & Connection Manager', () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(async () => {
    await __resetRedisStateForTests();
    process.env = { ...ORIGINAL_ENV, NODE_ENV: 'test', JWT_SECRET: ORIGINAL_ENV.JWT_SECRET || 'test-secret-123' };
  });

  afterAll(async () => {
    await __resetRedisStateForTests();
    process.env = ORIGINAL_ENV;
  });

  test('uses REDIS_ENABLED as master switch with internal defaults and distributed rate limit disabled initially', async () => {
    process.env.REDIS_ENABLED = 'false';
    process.env.REDIS_URL = 'rediss://default:secret@redis-1.example.com:12345';

    const cfg = getRedisConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.canUseRedis).toBe(false);
    expect(cfg.cacheEnabled).toBe(false);
    expect(cfg.rateLimitEnabled).toBe(false);

    const client = await connectRedis();
    expect(client).toBeNull();
    expect(isRedisReady()).toBe(false);
    expect(getRedisHealth().status).toBe('disabled');
  });

  test('distinguishes redis:// vs rediss:// and separates development, preview, test, and production namespaces', () => {
    const plain = parseRedisUrl('redis://localhost:6379');
    expect(plain.valid).toBe(true);
    expect(plain.tlsEnabled).toBe(false);

    const tls = parseRedisUrl('rediss://default:pass123@redis-cloud.example.com:18443');
    expect(tls.valid).toBe(true);
    expect(tls.tlsEnabled).toBe(true);

    expect(resolveCacheEnvironment({ NODE_ENV: 'test' })).toBe('test');
    expect(resolveCacheEnvironment({ NODE_ENV: 'development' })).toBe('development');
    expect(resolveCacheEnvironment({ NODE_ENV: 'production', VERCEL_ENV: 'preview' })).toBe('preview');
    expect(resolveCacheEnvironment({ NODE_ENV: 'production', VERCEL_ENV: 'production' })).toBe('production');
  });

  test('rejects missing or invalid REDIS_URL cleanly without crashing or exposing credentials', async () => {
    process.env.REDIS_ENABLED = 'true';
    process.env.REDIS_URL = 'not-a-valid-url';

    const cfg = getRedisConfig();
    expect(cfg.isConfigValid).toBe(false);
    expect(cfg.canUseRedis).toBe(false);
    expect(cfg.issues.length).toBeGreaterThanOrEqual(1);

    const client = await connectRedis();
    expect(client).toBeNull();
    expect(getRedisHealth().degraded).toBe(true);
    expect(getRedisHealth().lastErrorCategory).toBe('INVALID_CONFIG');
  });

  test('requires rediss:// TLS for public production hosts and never exposes REDIS_URL in summary', () => {
    process.env.NODE_ENV = 'production';
    process.env.REDIS_ENABLED = 'true';
    process.env.REDIS_URL = 'redis://default:super-secret-redis-password@redis-12345.c1.ap-south-1-1.ec2.cloud.redislabs.com:12345';

    const cfg = getRedisConfig();
    expect(cfg.isConfigValid).toBe(false);
    expect(cfg.canUseRedis).toBe(false);
    expect(cfg.issues.some((i) => i.includes('rediss://'))).toBe(true);

    const summary = buildSanitizedConfigSummary(cfg);
    expect(JSON.stringify(summary)).not.toContain('super-secret-redis-password');
    expect(JSON.stringify(summary)).not.toContain('redis-12345');

    // Public production with rediss:// enables strict TLS certificate verification
    process.env.REDIS_URL = 'rediss://default:super-secret-redis-password@redis-12345.c1.ap-south-1-1.ec2.cloud.redislabs.com:12345';
    const validProd = getRedisConfig();
    expect(validProd.isConfigValid).toBe(true);
    expect(validProd.cacheEnabled).toBe(true);
    expect(validProd.rateLimitEnabled).toBe(false);
    expect(validProd.connection.tls.rejectUnauthorized).toBe(true);
  });

  test('shares a single lazy connection across concurrent connectRedis() calls and supports graceful shutdown', async () => {
    process.env.REDIS_ENABLED = 'true';
    process.env.REDIS_URL = 'rediss://default:secret-password-never-exposed@redis-cloud.example.com:15555';

    let factoryCalls = 0;
    let instanceRef = null;
    __setRedisClientFactoryForTests(() => {
      factoryCalls += 1;
      instanceRef = new FakeRedisClient({ delayMs: 25 });
      return instanceRef;
    });

    const [c1, c2, c3] = await Promise.all([connectRedis(), connectRedis(), connectRedis()]);
    expect(factoryCalls).toBe(1);
    expect(c1).toBe(instanceRef);
    expect(c2).toBe(instanceRef);
    expect(c3).toBe(instanceRef);
    expect(getRedisClient()).toBe(instanceRef);
    expect(isRedisReady()).toBe(true);

    const health = getRedisHealth();
    expect(health.ready).toBe(true);
    expect(health.connected).toBe(true);
    expect(health.status).toBe('ready');
    expect(health.tlsEnabled).toBe(true);
    expect(JSON.stringify(health)).not.toContain('secret-password-never-exposed');

    await disconnectRedis();
    expect(instanceRef.quitCalled).toBe(true);
    expect(isRedisReady()).toBe(false);
    expect(getRedisHealth().status).toBe('disconnected');
  });

  test('enters bounded outage cooldown on connection timeout and recovers cleanly once reconnected', async () => {
    process.env.REDIS_ENABLED = 'true';
    process.env.REDIS_URL = 'redis://localhost:6379';

    let failMode = true;
    let factoryCalls = 0;
    __setRedisClientFactoryForTests(() => {
      factoryCalls += 1;
      return new FakeRedisClient({
        delayMs: failMode ? 40 : 5,
        shouldFailConnect: failMode,
        failError: Object.assign(new Error('Redis connect timeout'), { code: 'ETIMEDOUT' }),
      });
    });

    const first = await connectRedis();
    expect(first).toBeNull();
    expect(getRedisHealth().degraded).toBe(true);
    expect(getRedisHealth().lastErrorCategory).toBe('TIMEOUT');

    // Immediate subsequent call must short-circuit due to cooldown without hammering Redis
    const second = await connectRedis();
    expect(second).toBeNull();
    expect(factoryCalls).toBe(1);

    // Recover cleanly after reset/reconnect
    failMode = false;
    await disconnectRedis();
    const recovered = await connectRedis();
    expect(recovered).not.toBeNull();
    expect(isRedisReady()).toBe(true);
    expect(getRedisHealth().degraded).toBe(false);
  });

  if (process.env.LIVE_REDIS_TEST_ENABLED === '1') {
    test('opt-in live isolated Redis Cloud PING/SET/GET round-trip and key cleanup', async () => {
      process.env.REDIS_ENABLED = 'true';
      const client = await connectRedis();
      expect(client).not.toBeNull();
      const pong = await client.ping();
      expect(pong).toBe('PONG');
      const key = `karkhana:test:live:${Date.now()}`;
      await client.set(key, 'ok', 'EX', 15);
      expect(await client.get(key)).toBe('ok');
      await client.del(key);
      await disconnectRedis();
    });
  }
});
