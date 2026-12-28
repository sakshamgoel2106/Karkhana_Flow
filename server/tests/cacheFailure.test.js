require('./setupEnv');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const Invoice = require('../models/Invoice');
const { connectTestDB, disconnectTestDB } = require('./testDb');
const {
  cacheRemember,
  __setCacheClientOverrideForTests,
  __resetCacheStateForTests,
  getCacheMetrics,
  CACHE_GROUPS,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');

describe('Redis Outage, Failure Fallback & Transaction Safety Tests', () => {
  let token, companyId, warehouseId, productId, invoiceId;

  beforeAll(async () => {
    await connectTestDB();
  });

  afterAll(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();
    await disconnectTestDB();
  });

  beforeEach(async () => {
    __resetCacheStateForTests();
    await __resetRedisStateForTests();

    await Promise.all([
      User.deleteMany({}),
      Company.deleteMany({}),
      Membership.deleteMany({}),
      Warehouse.deleteMany({}),
      Product.deleteMany({}),
      Stock.deleteMany({}),
      StockLayer.deleteMany({}),
      Invoice.deleteMany({}),
    ]);

    const user = await User.create({ name: 'Fail Admin', email: 'fail@karkhana.local', password: 'Password123!' });
    const company = await Company.create({ name: 'Resilient Corp', code: 'RESIL01', createdBy: user._id });
    companyId = String(company._id);
    await Membership.create({ userId: user._id, companyId: company._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL' });

    const wh = await Warehouse.create({ company: company._id, owner: user._id, name: 'Resilient Hub', code: 'RES-WH', isActive: true });
    warehouseId = String(wh._id);

    const prod = await Product.create({ company: company._id, owner: user._id, name: 'Valve', sku: 'RES-VLV', category: 'Parts', costPrice: 100 });
    productId = String(prod._id);

    await Stock.create({ company: company._id, owner: user._id, product: prod._id, warehouse: wh._id, quantity: 5 });
    await StockLayer.create({ company: company._id, owner: user._id, product: prod._id, warehouse: wh._id, originalQuantity: 5, remainingQuantity: 5, unitCost: 100 });

    const inv = await Invoice.create({
      company: company._id, owner: user._id, createdBy: user._id, sourceWarehouse: wh._id,
      invoiceNumber: 'INV-RES-1', customer: { name: 'Buyer' },
      items: [{ product: prod._id, name: 'Valve', quantity: 1, unitPrice: 100, taxRate: 18, lineTotal: 118 }],
      subtotal: 100, totalAmount: 118, paidAmount: 0, status: 'SENT',
    });
    invoiceId = String(inv._id);
    token = jwt.sign({ id: user._id, tv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  test('falls back seamlessly to MongoDB when Redis times out or disconnects without executing loader twice', async () => {
    const failingRedis = {
      status: 'ready',
      async get() {
        throw Object.assign(new Error('Command timed out'), { code: 'ETIMEDOUT' });
      },
      async set() {
        throw Object.assign(new Error('OOM command not allowed'), { code: 'ERR' });
      },
      async del() {
        throw new Error('Disconnected');
      },
    };
    __setCacheClientOverrideForTests(failingRedis);

    let loaderExecutions = 0;
    const req = {
      user: { _id: 'u1' },
      company: { _id: companyId },
      membership: { role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] },
    };

    // Even when Redis fails on read & write, loader executes ONLY once
    const outcome = await cacheRemember({
      req,
      module: 'products',
      resource: 'list',
      group: CACHE_GROUPS.PRODUCTS,
      loader: async () => {
        loaderExecutions += 1;
        return [{ sku: 'RES-VLV' }];
      },
    });
    expect(loaderExecutions).toBe(1);
    expect(outcome.cacheStatus).toBe('FALLBACK');
    expect(outcome.data).toEqual([{ sku: 'RES-VLV' }]);

    // Real HTTP endpoints still return 200 with zero exposed Redis error strings
    const prodRes = await request(app)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId);
    expect(prodRes.statusCode).toBe(200);
    expect(prodRes.body.map((p) => p.sku)).toEqual(['RES-VLV']);
  });

  test('bypasses stale Redis data safely if post-commit invalidation fails, and keeps stock/payment validation in MongoDB', async () => {
    const store = new Map();
    let failWrites = false;
    const intermittentRedis = {
      status: 'ready',
      async get(key) {
        const e = store.get(key);
        return e ? e.value : null;
      },
      async set(key, value) {
        if (failWrites) throw Object.assign(new Error('Redis write failure'), { code: 'ECONNRESET' });
        store.set(key, { value });
        return 'OK';
      },
      async del(key) {
        store.delete(key);
        return 1;
      },
    };
    __setCacheClientOverrideForTests(intermittentRedis);

    // 1. Warm product cache cleanly
    const warm = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${token}`).set('x-company-id', companyId);
    expect(warm.headers['x-cache']).toBe('MISS');
    expect(warm.body).toHaveLength(1);

    const warmHit = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${token}`).set('x-company-id', companyId);
    expect(warmHit.headers['x-cache']).toBe('HIT');

    // 2. Simulate Redis outage during mutation commit invalidation
    failWrites = true;
    const created = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId)
      .send({ name: 'New Gasket', sku: 'RES-GSK', category: 'Parts', costPrice: 20 });
    expect(created.statusCode).toBe(201);
    expect(getCacheMetrics().invalidationFailures).toBeGreaterThanOrEqual(1);

    // 3. Even if Redis still has old cached payload, local safety bypass serves fresh MongoDB list (2 items!)
    failWrites = false;
    const afterOutageMutation = await request(app)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId);
    expect(afterOutageMutation.statusCode).toBe(200);
    expect(afterOutageMutation.headers['x-cache']).toBe('BYPASS');
    expect(afterOutageMutation.body.map((p) => p.sku)).toContain('RES-GSK');

    // 4. Stock over-dispatch & overpayment validation always remain authoritative in MongoDB
    const draftDelivery = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId)
      .send({ type: 'DELIVERY', sourceWarehouse: warehouseId, items: [{ product: productId, quantity: 99 }] });
    expect(draftDelivery.statusCode).toBe(201);

    const overDispatch = await request(app)
      .post(`/api/v1/inventory/operations/${draftDelivery.body._id}/validate`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId);
    expect(overDispatch.statusCode).toBe(400);

    const overPay = await request(app)
      .post(`/api/v1/invoices/${invoiceId}/payment`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId)
      .send({ amount: 500, paymentMethod: 'UPI' });
    expect(overPay.statusCode).toBe(400);
    expect(overPay.body.code).toBe('OVERPAYMENT_REJECTED');
  });
});
