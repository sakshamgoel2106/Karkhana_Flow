const {
  cacheGet,
  cacheSet,
  cacheDelete,
  cacheRemember,
  getCacheMetrics,
  __setCacheClientOverrideForTests,
  __setMaxEntryBytesForTests,
  __resetCacheStateForTests,
  CACHE_GROUPS,
} = require('../services/cache/cache.service');
const {
  buildCacheKey,
  normalizeQueryParams,
} = require('../services/cache/cache.keys');
const { resolveTtlSeconds } = require('../services/cache/cache.ttl');
const { __resetRedisStateForTests } = require('../services/redis.service');

function createMockRedisClient() {
  const store = new Map();
  let getCount = 0;
  let setCount = 0;
  return {
    status: 'ready',
    store,
    get counts() {
      return { getCount, setCount };
    },
    async get(key) {
      getCount += 1;
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ...args) {
      setCount += 1;
      let ttlSec = null;
      let nx = false;
      for (let i = 0; i < args.length; i += 1) {
        if (String(args[i]).toUpperCase() === 'EX') ttlSec = Number(args[i + 1]);
        if (String(args[i]).toUpperCase() === 'NX') nx = true;
      }
      if (nx && store.has(key)) return null;
      store.set(key, {
        value,
        ttlSec,
        expiresAt: ttlSec ? Date.now() + ttlSec * 1000 : null,
      });
      return 'OK';
    },
    async del(key) {
      store.delete(key);
      return 1;
    },
  };
}

describe('Centralized Cache Service, Keys & Serialization', () => {
  let mockClient;

  beforeEach(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
    mockClient = createMockRedisClient();
    __setCacheClientOverrideForTests(mockClient);
  });

  afterAll(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
  });

  test('MISS -> HIT flow executes loader once and caches identical responses cleanly', async () => {
    let dbCalls = 0;
    const req = {
      user: { _id: 'user-1', role: 'COMPANY_ADMIN' },
      company: { _id: 'comp-A' },
      membership: { role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };

    const r1 = await cacheRemember({
      req,
      module: 'products',
      resource: 'list',
      group: CACHE_GROUPS.PRODUCTS,
      query: { status: 'ACTIVE', page: '1' },
      loader: async () => {
        dbCalls += 1;
        return [{ sku: 'SKU-1', qty: 10 }];
      },
    });
    expect(r1.cacheStatus).toBe('MISS');
    expect(dbCalls).toBe(1);

    const r2 = await cacheRemember({
      req,
      module: 'products',
      resource: 'list',
      group: CACHE_GROUPS.PRODUCTS,
      query: { page: '1', status: 'ACTIVE' },
      loader: async () => {
        dbCalls += 1;
        return [{ sku: 'SKU-1', qty: 10 }];
      },
    });
    expect(r2.cacheStatus).toBe('HIT');
    expect(r2.data).toEqual([{ sku: 'SKU-1', qty: 10 }]);
    expect(dbCalls).toBe(1);
    expect(getCacheMetrics().hits).toBe(1);
    expect(getCacheMetrics().misses).toBe(1);
  });

  test('preserves valid empty arrays, zero values, booleans, and expires after TTL', async () => {
    const req = {
      user: { _id: 'u1' },
      company: { _id: 'c1' },
      membership: { role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };

    let emptyLoaderCalls = 0;
    const a1 = await cacheRemember({
      req,
      module: 'products',
      resource: 'empty',
      group: CACHE_GROUPS.PRODUCTS,
      loader: async () => {
        emptyLoaderCalls += 1;
        return [];
      },
    });
    const a2 = await cacheRemember({
      req,
      module: 'products',
      resource: 'empty',
      group: CACHE_GROUPS.PRODUCTS,
      loader: async () => {
        emptyLoaderCalls += 1;
        return [];
      },
    });
    expect(a1.cacheStatus).toBe('MISS');
    expect(a2.cacheStatus).toBe('HIT');
    expect(a2.data).toEqual([]);
    expect(emptyLoaderCalls).toBe(1);

    const keyZero = buildCacheKey({
      companyId: 'c1',
      module: 'invoices',
      resource: 'zero',
      scope: { role: 'MANAGER' },
      query: {},
      generation: 'g1',
    });
    await cacheSet(keyZero, 0, 60);
    const readZero = await cacheGet(keyZero);
    expect(readZero.hit).toBe(true);
    expect(readZero.value).toBe(0);

    // Expire explicitly and verify miss on next read
    mockClient.store.set(keyZero, {
      value: mockClient.store.get(keyZero).value,
      expiresAt: Date.now() - 10,
    });
    const expiredRead = await cacheGet(keyZero);
    expect(expiredRead.hit).toBe(false);
    expect(expiredRead.reason).toBe('miss');
  });

  test('deletes corrupted JSON entries safely and skips oversized payloads cleanly', async () => {
    const corruptKey = 'karkhana:test:v1:company:c1:products:corrupt:abc:def:g1';
    mockClient.store.set(corruptKey, { value: '{not-valid-json', expiresAt: null });

    const corrupted = await cacheGet(corruptKey);
    expect(corrupted.hit).toBe(false);
    expect(corrupted.reason).toBe('corrupt');
    expect(mockClient.store.has(corruptKey)).toBe(false);

    // Override internal maxEntryBytes cleanly via test hook (no extra env var needed)
    __setMaxEntryBytesForTests(1024);
    const bigPayload = { data: 'X'.repeat(5000) };
    const setRes = await cacheSet('karkhana:test:v1:company:c1:products:big:1:1:g1', bigPayload, 60);
    __setMaxEntryBytesForTests(null);

    expect(setRes.written).toBe(false);
    expect(setRes.reason).toBe('oversized');
    expect(getCacheMetrics().oversizedSkipped).toBe(1);

    await cacheDelete(corruptKey);
  });

  test('normalizes queries deterministically, strips sensitive params, and bounds TTL jitter', () => {
    const n1 = normalizeQueryParams({
      b: ' 2 ',
      a: '1',
      status: 'ALL',
      empty: '',
      password: 'do-not-include',
      token: 'jwt-secret',
    });
    const n2 = normalizeQueryParams({ a: '1', b: '2' });
    expect(n1).toEqual(n2);
    expect(JSON.stringify(n1)).not.toContain('do-not-include');
    expect(JSON.stringify(n1)).not.toContain('jwt-secret');

    const k1 = buildCacheKey({
      companyId: 'c1',
      module: 'invoices',
      resource: 'list',
      scope: { role: 'WORKER', warehouseAccessMode: 'SELECTED', allowedWarehouseIds: [] },
      query: { page: '1', limit: '20' },
      generation: 'abc',
    });
    const k2 = buildCacheKey({
      companyId: 'c1',
      module: 'invoices',
      resource: 'list',
      scope: { role: 'WORKER', warehouseAccessMode: 'SELECTED', allowedWarehouseIds: [] },
      query: { limit: '20', page: '2' },
      generation: 'abc',
    });
    expect(k1).not.toEqual(k2);

    const ttl = resolveTtlSeconds({ group: CACHE_GROUPS.INVOICE_STATS, ttlSeconds: 30, jitterPercent: 10 });
    expect(ttl).toBeGreaterThanOrEqual(30);
    expect(ttl).toBeLessThanOrEqual(33);
  });
});
