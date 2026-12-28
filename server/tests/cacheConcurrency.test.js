const {
  cacheRemember,
  cacheGet,
  invalidateCacheGroups,
  getCacheMetrics,
  __setCacheClientOverrideForTests,
  __resetCacheStateForTests,
  CACHE_GROUPS,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');

function createInMemoryRedisAdapter() {
  const store = new Map();
  return {
    status: 'ready',
    store,
    async get(key) {
      const e = store.get(key);
      return e ? e.value : null;
    },
    async set(key, value, ...args) {
      const nx = args.some((a) => String(a).toUpperCase() === 'NX');
      if (nx && store.has(key)) return null;
      store.set(key, { value });
      return 'OK';
    },
    async del(key) {
      store.delete(key);
      return 1;
    },
  };
}

describe('Cache Stampede Coalescing & Concurrent Invalidation Safety', () => {
  let adapter;

  beforeEach(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
    adapter = createInMemoryRedisAdapter();
    __setCacheClientOverrideForTests(adapter);
  });

  afterAll(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
  });

  test('coalesces identical concurrent misses while keeping different scopes/companies strictly unshared', async () => {
    const reqAdminA = {
      user: { _id: 'u-admin' },
      company: { _id: 'comp-A' },
      membership: { role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };
    const reqWorkerA = {
      user: { _id: 'u-worker' },
      company: { _id: 'comp-A' },
      membership: { role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: ['507f1f77bcf86cd799439011'] },
    };
    const reqAdminB = {
      user: { _id: 'u-admin' },
      company: { _id: 'comp-B' },
      membership: { role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };

    let adminACalls = 0;
    let workerACalls = 0;
    let adminBCalls = 0;

    const results = await Promise.all([
      cacheRemember({
        req: reqAdminA,
        module: 'inventory',
        resource: 'valuation',
        group: CACHE_GROUPS.STOCK_VALUATION,
        loader: async () => {
          adminACalls += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { scope: 'ADMIN_A' };
        },
      }),
      cacheRemember({
        req: reqAdminA,
        module: 'inventory',
        resource: 'valuation',
        group: CACHE_GROUPS.STOCK_VALUATION,
        loader: async () => {
          adminACalls += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { scope: 'ADMIN_A' };
        },
      }),
      cacheRemember({
        req: reqWorkerA,
        module: 'inventory',
        resource: 'valuation',
        group: CACHE_GROUPS.STOCK_VALUATION,
        loader: async () => {
          workerACalls += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { scope: 'WORKER_A' };
        },
      }),
      cacheRemember({
        req: reqAdminB,
        module: 'inventory',
        resource: 'valuation',
        group: CACHE_GROUPS.STOCK_VALUATION,
        loader: async () => {
          adminBCalls += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { scope: 'ADMIN_B' };
        },
      }),
    ]);

    expect(adminACalls).toBe(1);
    expect(workerACalls).toBe(1);
    expect(adminBCalls).toBe(1);
    expect(results[0].data).toEqual({ scope: 'ADMIN_A' });
    expect(results[1].data).toEqual({ scope: 'ADMIN_A' });
    expect(results[2].data).toEqual({ scope: 'WORKER_A' });
    expect(results[3].data).toEqual({ scope: 'ADMIN_B' });
    expect(getCacheMetrics().coalescedRequests).toBe(1);
  });

  test('prevents slow pre-mutation read from repopulating cache after concurrent invalidation commit', async () => {
    const req = {
      user: { _id: 'u1' },
      company: { _id: 'comp-race' },
      membership: { role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };

    let currentDbVersion = 'OLD_BEFORE_MUTATION';

    // Start slow read before mutation commits
    const slowReadPromise = cacheRemember({
      req,
      module: 'products',
      resource: 'list',
      group: CACHE_GROUPS.PRODUCTS,
      loader: async () => {
        const snapshot = currentDbVersion;
        await new Promise((r) => setTimeout(r, 60));
        return [snapshot];
      },
    });

    // Simulate DB mutation committing at t=20ms and invalidating cache while slow read is in flight
    await new Promise((r) => setTimeout(r, 20));
    currentDbVersion = 'NEW_COMMITTED_STATE';
    await invalidateCacheGroups('comp-race', [CACHE_GROUPS.PRODUCTS]);

    const slowRes = await slowReadPromise;
    expect(slowRes.data).toEqual(['OLD_BEFORE_MUTATION']);

    // Check key from slowRes is NOT present in Redis, AND subsequent read gets fresh committed state!
    const storedCheck = await cacheGet(slowRes.key);
    expect(storedCheck.hit).toBe(false);

    const freshRead = await cacheRemember({
      req,
      module: 'products',
      resource: 'list',
      group: CACHE_GROUPS.PRODUCTS,
      loader: async () => [currentDbVersion],
    });
    expect(freshRead.cacheStatus).toBe('MISS');
    expect(freshRead.data).toEqual(['NEW_COMMITTED_STATE']);
  });
});
