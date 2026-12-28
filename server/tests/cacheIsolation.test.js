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
  __setCacheClientOverrideForTests,
  __resetCacheStateForTests,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');

function createInMemoryRedisAdapter() {
  const store = new Map();
  return {
    status: 'ready',
    store,
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ...args) {
      let ttlSec = null;
      let nx = false;
      for (let i = 0; i < args.length; i += 1) {
        if (String(args[i]).toUpperCase() === 'EX') ttlSec = Number(args[i + 1]);
        if (String(args[i]).toUpperCase() === 'NX') nx = true;
      }
      if (nx && store.has(key)) return null;
      store.set(key, { value, expiresAt: ttlSec ? Date.now() + ttlSec * 1000 : null });
      return 'OK';
    },
    async del(key) {
      store.delete(key);
      return 1;
    },
  };
}

describe('Multi-Company, Warehouse & RBAC Cache Isolation Integration Tests', () => {
  let companyA, companyB, companyC;
  let whA1, whA2, whB1, whB2, whC1;
  let user1, user2, user3, userEmptyWorker;
  let tok1, tok2, tok3, tokEmpty;
  let mUser3InA, mUser1InB;
  let adapter;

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
    adapter = createInMemoryRedisAdapter();
    __setCacheClientOverrideForTests(adapter);

    const models = [User, Company, Membership, Warehouse, Product, Stock, StockLayer, Invoice];
    await Promise.all(models.map((M) => M.deleteMany({})));

    [user1, user2, user3, userEmptyWorker] = await Promise.all([
      User.create({ name: 'User One', email: 'u1@karkhana.local', password: 'Password123!' }),
      User.create({ name: 'User Two', email: 'u2@karkhana.local', password: 'Password123!' }),
      User.create({ name: 'User Three', email: 'u3@karkhana.local', password: 'Password123!' }),
      User.create({ name: 'Empty Worker', email: 'u4@karkhana.local', password: 'Password123!' }),
    ]);

    [companyA, companyB, companyC] = await Promise.all([
      Company.create({ name: 'Sai Industries', code: 'SAIIND', createdBy: user1._id }),
      Company.create({ name: 'ABC Traders', code: 'ABCTRD', createdBy: user3._id }),
      Company.create({ name: 'XYZ Enterprises', code: 'XYZENT', createdBy: user1._id }),
    ]);

    [whA1, whA2, whB1, whB2, whC1] = await Promise.all([
      Warehouse.create({ company: companyA._id, owner: user1._id, name: 'Sai Main A1', code: 'SAI-A1', isActive: true }),
      Warehouse.create({ company: companyA._id, owner: user1._id, name: 'Sai Branch A2', code: 'SAI-A2', isActive: true }),
      Warehouse.create({ company: companyB._id, owner: user3._id, name: 'ABC Hub B1', code: 'ABC-B1', isActive: true }),
      Warehouse.create({ company: companyB._id, owner: user3._id, name: 'ABC Hub B2', code: 'ABC-B2', isActive: true }),
      Warehouse.create({ company: companyC._id, owner: user1._id, name: 'XYZ Hub C1', code: 'XYZ-C1', isActive: true }),
    ]);

    const [m1A, _m2A] = await Promise.all([
      Membership.create({ userId: user1._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] }),
      Membership.create({ userId: user2._id, companyId: companyA._id, role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] }),
    ]);
    mUser3InA = await Membership.create({
      userId: user3._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED', warehouseIds: [whA1._id],
    });
    mUser1InB = await Membership.create({
      userId: user1._id, companyId: companyB._id, role: 'WORKER', status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED', warehouseIds: [whB1._id],
    });
    await Promise.all([
      Membership.create({ userId: user1._id, companyId: companyC._id, role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [whC1._id] }),
      Membership.create({ userId: user3._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL', warehouseIds: [] }),
      Membership.create({ userId: userEmptyWorker._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [] }),
    ]);

    const [prodA, prodB, prodC] = await Promise.all([
      Product.create({ company: companyA._id, owner: user1._id, name: 'Sai Bolt', sku: 'SAI-BLT-1', category: 'SaiCat', costPrice: 100 }),
      Product.create({ company: companyB._id, owner: user3._id, name: 'ABC Cable', sku: 'ABC-CBL-1', category: 'AbcCat', costPrice: 200 }),
      Product.create({ company: companyC._id, owner: user1._id, name: 'XYZ Valve', sku: 'XYZ-VLV-1', category: 'XyzCat', costPrice: 300 }),
    ]);

    await Promise.all([
      Stock.create({ company: companyA._id, owner: user1._id, product: prodA._id, warehouse: whA1._id, quantity: 10 }),
      Stock.create({ company: companyA._id, owner: user1._id, product: prodA._id, warehouse: whA2._id, quantity: 20 }),
      StockLayer.create({ company: companyA._id, owner: user1._id, product: prodA._id, warehouse: whA1._id, originalQuantity: 10, remainingQuantity: 10, unitCost: 100 }),
      StockLayer.create({ company: companyA._id, owner: user1._id, product: prodA._id, warehouse: whA2._id, originalQuantity: 20, remainingQuantity: 20, unitCost: 100 }),
      Stock.create({ company: companyB._id, owner: user3._id, product: prodB._id, warehouse: whB1._id, quantity: 5 }),
      Stock.create({ company: companyC._id, owner: user1._id, product: prodC._id, warehouse: whC1._id, quantity: 7 }),
      Invoice.create({
        company: companyA._id, owner: user1._id, createdBy: user1._id, sourceWarehouse: whA1._id,
        invoiceNumber: 'INV-SAI-1', customer: { name: 'Buyer A' },
        items: [{ product: prodA._id, name: 'Sai Bolt', quantity: 1, unitPrice: 100, taxRate: 18, lineTotal: 118 }],
        subtotal: 100, totalAmount: 118, paidAmount: 50,
        payments: [{ receiptNumber: 'RC-1', amount: 50, paymentMethod: 'UPI', status: 'SUCCESS' }],
        status: 'PARTIALLY_PAID',
      }),
    ]);

    const secret = process.env.JWT_SECRET;
    tok1 = jwt.sign({ id: user1._id, tv: 0 }, secret, { expiresIn: '1h' });
    tok2 = jwt.sign({ id: user2._id, tv: 0 }, secret, { expiresIn: '1h' });
    tok3 = jwt.sign({ id: user3._id, tv: 0 }, secret, { expiresIn: '1h' });
    tokEmpty = jwt.sign({ id: userEmptyWorker._id, tv: 0 }, secret, { expiresIn: '1h' });
  });

  test('isolates company catalogs across Sai Industries, ABC Traders, and XYZ Enterprises', async () => {
    const aRes = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyA._id));
    expect(aRes.statusCode).toBe(200);
    expect(aRes.headers['x-cache']).toBe('MISS');
    expect(aRes.body.map((p) => p.sku)).toEqual(['SAI-BLT-1']);

    const bRes = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyB._id));
    expect(bRes.statusCode).toBe(200);
    expect(bRes.headers['x-cache']).toBe('MISS');
    expect(bRes.body.map((p) => p.sku)).toEqual(['ABC-CBL-1']);

    const cRes = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyC._id));
    expect(cRes.statusCode).toBe(200);
    expect(cRes.body.map((p) => p.sku)).toEqual(['XYZ-VLV-1']);

    // Repeat A -> hits cache with strictly Sai data
    const aHit = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyA._id));
    expect(aHit.headers['x-cache']).toBe('HIT');
    expect(aHit.body.map((p) => p.sku)).toEqual(['SAI-BLT-1']);
  });

  test('prevents Admin valuation/payment cache from leaking to Workers and enforces warehouse scope + empty SELECTED', async () => {
    // 1. User 1 (Company A Admin) warms warehouse A1 summary (includes inventoryValuation) & invoice stats (includes totalPaymentTransactions)
    const adminWhSum = await request(app)
      .get(`/api/v1/warehouses/${whA1._id}/summary`)
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyA._id));
    expect(adminWhSum.statusCode).toBe(200);
    expect(adminWhSum.headers['x-cache']).toBe('MISS');
    expect(adminWhSum.body.inventoryValuation).toBe(1000);

    const adminStats = await request(app)
      .get('/api/v1/invoices/stats')
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyA._id));
    expect(adminStats.statusCode).toBe(200);
    expect(adminStats.body.totalPaymentTransactions).toBe(1);

    // 2. User 3 (Company A Worker, WH A1 only) must NOT receive Admin's cached valuation or totalPaymentTransactions
    const workerWhSum = await request(app)
      .get(`/api/v1/warehouses/${whA1._id}/summary`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(workerWhSum.statusCode).toBe(200);
    expect(workerWhSum.headers['x-cache']).toBe('MISS');
    expect(workerWhSum.body.inventoryValuation).toBeNull();

    const workerStats = await request(app)
      .get('/api/v1/invoices/stats')
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(workerStats.statusCode).toBe(200);
    expect(workerStats.headers['x-cache']).toBe('MISS');
    expect(workerStats.body.totalPaymentTransactions).toBeUndefined();

    // 3. Warehouse isolation: User 3 cannot access whA2 summary even though Admin cached whA2 or listed it
    await request(app).get(`/api/v1/warehouses/${whA2._id}/summary`).set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyA._id));
    const forbiddenWh = await request(app)
      .get(`/api/v1/warehouses/${whA2._id}/summary`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(forbiddenWh.statusCode).toBe(403);

    // 4. Empty SELECTED([]) worker must NOT share Admin/ALL warehouses cache and must see []
    await request(app).get('/api/v1/warehouses').set('Authorization', `Bearer ${tok1}`).set('x-company-id', String(companyA._id));
    const emptyRes = await request(app)
      .get('/api/v1/warehouses')
      .set('Authorization', `Bearer ${tokEmpty}`)
      .set('x-company-id', String(companyA._id));
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.headers['x-cache']).toBe('MISS');
    expect(emptyRes.body).toEqual([]);

    // 5. Unauthorized company access (User 2 has no membership in Company B) never returns cached B data
    await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok3}`).set('x-company-id', String(companyB._id));
    const u2Forbidden = await request(app).get('/api/v1/products').set('Authorization', `Bearer ${tok2}`).set('x-company-id', String(companyB._id));
    expect(u2Forbidden.statusCode).toBe(403);
  });

  test('enforces immediate suspension, membership removal, and role changes without serving stale cache', async () => {
    // Warm Worker summary for User 3 in A
    const before = await request(app)
      .get(`/api/v1/warehouses/${whA1._id}/summary`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(before.statusCode).toBe(200);
    expect(before.body.inventoryValuation).toBeNull();

    // Promote User 3 -> MANAGER via Company Admin endpoint
    const promoteRes = await request(app)
      .put(`/api/v1/companies/members/${mUser3InA._id}/role`)
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyA._id))
      .send({ role: 'MANAGER' });
    expect(promoteRes.statusCode).toBe(200);

    // Next read reflects MANAGER scope immediately (includes valuation)
    const afterRole = await request(app)
      .get(`/api/v1/warehouses/${whA1._id}/summary`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(afterRole.statusCode).toBe(200);
    expect(afterRole.headers['x-cache']).toBe('MISS');
    expect(afterRole.body.inventoryValuation).toBe(1000);

    // Suspend User 3 -> immediate 403 even on warmed endpoint
    const suspRes = await request(app)
      .put(`/api/v1/companies/members/${mUser3InA._id}/status`)
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyA._id))
      .send({ status: 'SUSPENDED' });
    expect(suspRes.statusCode).toBe(200);

    const blockedSuspended = await request(app)
      .get(`/api/v1/warehouses/${whA1._id}/summary`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(blockedSuspended.statusCode).toBe(403);
    expect(blockedSuspended.body.code).toBe('MEMBERSHIP_SUSPENDED');

    // Remove User 1's membership from Company B -> immediate 403
    const rmRes = await request(app)
      .delete(`/api/v1/companies/members/${mUser1InB._id}`)
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyB._id));
    expect(rmRes.statusCode).toBe(200);

    const blockedRemoved = await request(app)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyB._id));
    expect(blockedRemoved.statusCode).toBe(403);
  });

  test('sanitized /companies/system-health restricts non-admins and reveals zero secrets', async () => {
    const workerHealth = await request(app)
      .get('/api/v1/companies/system-health')
      .set('Authorization', `Bearer ${tok3}`)
      .set('x-company-id', String(companyA._id));
    expect(workerHealth.statusCode).toBe(403);

    const adminHealth = await request(app)
      .get('/api/v1/companies/system-health')
      .set('Authorization', `Bearer ${tok1}`)
      .set('x-company-id', String(companyA._id));
    expect(adminHealth.statusCode).toBe(200);
    expect(adminHealth.body.redis).toBeDefined();
    expect(adminHealth.body.cache).toBeDefined();
    expect(JSON.stringify(adminHealth.body)).not.toContain(process.env.JWT_SECRET);
  });
});
