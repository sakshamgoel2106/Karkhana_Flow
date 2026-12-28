require('./setupEnv');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const Operation = require('../models/Operation');
const Audit = require('../models/Audit');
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

describe('Dependency-Aware Cache Invalidation Integration Tests', () => {
  let adminToken, companyId, wh1Id, wh2Id, supplierId;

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
    __setCacheClientOverrideForTests(createInMemoryRedisAdapter());

    const models = [User, Company, Membership, Warehouse, Product, Supplier, PurchaseOrder, Stock, StockLayer, Operation, Audit, Invoice];
    await Promise.all(models.map((M) => M.deleteMany({})));

    const admin = await User.create({ name: 'Inv Admin', email: 'inval@karkhana.local', password: 'Password123!' });
    const company = await Company.create({ name: 'InvCorp', code: 'INVCORP', createdBy: admin._id });
    companyId = String(company._id);

    await Membership.create({ userId: admin._id, companyId: company._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    const [wh1, wh2] = await Promise.all([
      Warehouse.create({ company: company._id, owner: admin._id, name: 'Main Hub', code: 'WH-M1', isActive: true }),
      Warehouse.create({ company: company._id, owner: admin._id, name: 'Branch Hub', code: 'WH-B2', isActive: true }),
    ]);
    wh1Id = String(wh1._id);
    wh2Id = String(wh2._id);

    const sup = await Supplier.create({ company: company._id, owner: admin._id, name: 'Metro Steel', code: 'SUP-001', status: 'ACTIVE' });
    supplierId = String(sup._id);

    adminToken = jwt.sign({ id: admin._id, tv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  const authGet = (url) =>
    request(app).get(url).set('Authorization', `Bearer ${adminToken}`).set('x-company-id', companyId);
  const authPost = (url, body = {}) =>
    request(app).post(url).set('Authorization', `Bearer ${adminToken}`).set('x-company-id', companyId).send(body);
  const authPut = (url, body = {}) =>
    request(app).put(url).set('Authorization', `Bearer ${adminToken}`).set('x-company-id', companyId).send(body);
  const authDelete = (url) =>
    request(app).delete(url).set('Authorization', `Bearer ${adminToken}`).set('x-company-id', companyId);

  test('refreshes product & category caches across create, update, bulk import, and delete', async () => {
    const emptyList = await authGet('/api/v1/products');
    expect(emptyList.headers['x-cache']).toBe('MISS');
    expect(emptyList.body).toEqual([]);

    const warmHit = await authGet('/api/v1/products');
    expect(warmHit.headers['x-cache']).toBe('HIT');

    const created = await authPost('/api/v1/products', {
      name: 'Steel Rod',
      sku: 'STL-01',
      category: 'Metals',
      prices: [{ currency: 'INR', amount: 250 }],
      costPrice: 180,
    });
    expect(created.statusCode).toBe(201);

    const afterCreate = await authGet('/api/v1/products');
    expect(afterCreate.headers['x-cache']).toBe('MISS');
    expect(afterCreate.body.map((p) => p.sku)).toEqual(['STL-01']);

    await authGet('/api/v1/products/categories');
    const bulkRes = await authPost('/api/v1/products/bulk', {
      products: [{ name: 'Copper Wire', sku: 'COP-02', category: 'Electrical', price: 120 }],
    });
    expect(bulkRes.statusCode).toBe(201);

    const catsAfter = await authGet('/api/v1/products/categories');
    expect(catsAfter.headers['x-cache']).toBe('MISS');
    expect(catsAfter.body).toEqual(['Electrical', 'Metals']);

    await authPut(`/api/v1/products/${created.body._id}`, { name: 'Steel Rod Pro' });
    const detailAfter = await authGet(`/api/v1/products/${created.body._id}`);
    expect(detailAfter.body.name).toBe('Steel Rod Pro');

    await authDelete(`/api/v1/products/${created.body._id}`);
    const afterDelete = await authGet('/api/v1/products');
    expect(afterDelete.body.map((p) => p.sku)).toEqual(['COP-02']);
  });

  test('refreshes supplier, PO, stock, warehouse summaries (src+dest), invoices, payments & audits after commits', async () => {
    const prodRes = await authPost('/api/v1/products', {
      name: 'Industrial Pump',
      sku: 'PUMP-100',
      category: 'Machinery',
      costPrice: 500,
      prices: [{ currency: 'INR', amount: 900 }],
    });
    const prodId = prodRes.body._id;

    // Warm warehouse summary, stock, valuation, supplier summary, and invoice stats
    expect((await authGet(`/api/v1/warehouses/${wh1Id}/summary`)).headers['x-cache']).toBe('MISS');
    expect((await authGet(`/api/v1/warehouses/${wh2Id}/summary`)).headers['x-cache']).toBe('MISS');
    expect((await authGet('/api/v1/inventory/stock')).headers['x-cache']).toBe('MISS');
    expect((await authGet(`/api/v1/suppliers/${supplierId}/summary`)).headers['x-cache']).toBe('MISS');
    expect((await authGet('/api/v1/invoices/stats')).headers['x-cache']).toBe('MISS');

    // Create + Approve + Receive PO (60 units at wh1)
    const po = await authPost('/api/v1/purchase-orders', {
      supplier: supplierId,
      destinationWarehouse: wh1Id,
      items: [{ product: prodId, orderedQuantity: 100, unitCost: 500 }],
    });
    expect(po.statusCode).toBe(201);
    expect((await authPut(`/api/v1/purchase-orders/${po.body._id}/approve`)).statusCode).toBe(200);

    const rec = await authPost(`/api/v1/purchase-orders/${po.body._id}/receive`, {
      items: [{ product: prodId, quantity: 60 }],
    });
    expect(rec.statusCode).toBe(201);

    const supSummary = await authGet(`/api/v1/suppliers/${supplierId}/summary`);
    expect(supSummary.headers['x-cache']).toBe('MISS');
    expect(supSummary.body.totalReceivedValue).toBe(30000);

    const wh1AfterRec = await authGet(`/api/v1/warehouses/${wh1Id}/summary`);
    expect(wh1AfterRec.headers['x-cache']).toBe('MISS');
    expect(wh1AfterRec.body.inventoryValuation).toBe(30000);

    // Transfer 20 units wh1 -> wh2, approve & validate -> both summaries must refresh!
    const tr = await authPost('/api/v1/inventory/operations', {
      type: 'TRANSFER',
      sourceWarehouse: wh1Id,
      destinationWarehouse: wh2Id,
      items: [{ product: prodId, quantity: 20 }],
    });
    expect(tr.statusCode).toBe(201);
    expect((await authPut(`/api/v1/inventory/operations/${tr.body._id}/approve`)).statusCode).toBe(200);
    expect((await authPost(`/api/v1/inventory/operations/${tr.body._id}/validate`)).statusCode).toBe(200);

    expect((await authGet(`/api/v1/warehouses/${wh1Id}/summary`)).body.inventoryValuation).toBe(20000);
    expect((await authGet(`/api/v1/warehouses/${wh2Id}/summary`)).body.inventoryValuation).toBe(10000);

    // Deliver 5 units + Invoice + Payment -> invalidates stock + invoice stats + payment summaries
    const invRes = await authPost('/api/v1/invoices', {
      sourceWarehouse: wh1Id,
      deductStock: true,
      customer: { name: 'Acme Factory' },
      items: [{ product: prodId, quantity: 5, unitPrice: 1000, taxRate: 18 }],
    });
    expect(invRes.statusCode).toBe(201);

    const statsAfterInv = await authGet('/api/v1/invoices/stats');
    expect(statsAfterInv.headers['x-cache']).toBe('MISS');
    expect(statsAfterInv.body.totalBilled).toBe(5900);
    expect(statsAfterInv.body.totalOutstanding).toBe(5900);

    const payRes = await authPost(`/api/v1/invoices/${invRes.body._id}/payment`, {
      amount: 2000,
      paymentMethod: 'UPI',
      transactionReference: 'UTR-123',
    });
    expect(payRes.statusCode).toBe(200);

    const statsAfterPay = await authGet('/api/v1/invoices/stats');
    expect(statsAfterPay.headers['x-cache']).toBe('MISS');
    expect(statsAfterPay.body.totalPaid).toBe(2000);
    expect(statsAfterPay.body.totalOutstanding).toBe(3900);

    // Completed Audit listing & approval refreshes stock & audits
    const audit = await authPost('/api/v1/audits', { warehouse: wh2Id, productIds: [prodId] });
    expect(audit.statusCode).toBe(201);
    const auditItemId = audit.body.items[0]._id;
    await authPut(`/api/v1/audits/${audit.body._id}/count`, { items: [{ _id: auditItemId, countedQuantity: 18 }] });
    await authPost(`/api/v1/audits/${audit.body._id}/submit`);
    const appAudit = await authPost(`/api/v1/audits/${audit.body._id}/approve`, {
      overrideSeparationOfDuties: true,
      reasons: { [auditItemId]: { reason: 'Damaged' } },
    });
    expect(appAudit.statusCode).toBe(200);

    const stockAfterAudit = await authGet(`/api/v1/inventory/stock?warehouse=${wh2Id}`);
    expect(stockAfterAudit.headers['x-cache']).toBe('MISS');
    expect(stockAfterAudit.body[0].quantity).toBe(18);

    // Company settings change refreshes presets/metadata cleanly
    const compUpdate = await authPut('/api/v1/companies/current', { name: 'InvCorp Updated' });
    expect(compUpdate.statusCode).toBe(200);
  });
});
