const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret, validateConfig } = require('../config/env');
const intelligenceCache = require('../services/intelligenceCache.service');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');
const Audit = require('../models/Audit');
const Reservation = require('../models/Reservation');
const Invoice = require('../models/Invoice');

jest.setTimeout(120000);

beforeAll(async () => {
  await connectTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

afterEach(async () => {
  intelligenceCache.invalidate();
  await clearTestDB();
});

const generateToken = (id) => {
  return jwt.sign({ id }, getJwtSecret(), { expiresIn: '30d' });
};

describe('Multi-Company Isolation, Warehouse Scoping, Cache & Config Security', () => {
  let adminA, managerA1, adminB, multiUser;
  let tokenAdminA, tokenManagerA1, tokenAdminB, tokenMulti;
  let companyA, companyB;
  let whA1, whA2, whB1;
  let prodA, prodB;
  let opA2, auditA2, resA2, invA2;

  beforeEach(async () => {
    adminA = await User.create({ name: 'Admin A', email: 'admina@compa.com', password: 'Password123!', role: 'ADMIN' });
    managerA1 = await User.create({ name: 'Manager A1', email: 'managera1@compa.com', password: 'Password123!', role: 'MANAGER' });
    adminB = await User.create({ name: 'Admin B', email: 'adminb@compb.com', password: 'Password123!', role: 'ADMIN' });
    multiUser = await User.create({ name: 'Multi User', email: 'multi@shared.com', password: 'Password123!', role: 'WORKER' });

    tokenAdminA = generateToken(adminA._id);
    tokenManagerA1 = generateToken(managerA1._id);
    tokenAdminB = generateToken(adminB._id);
    tokenMulti = generateToken(multiUser._id);

    companyA = await Company.create({ name: 'Alpha Industries', code: 'ALPHA', createdBy: adminA._id });
    companyB = await Company.create({ name: 'Beta Manufacturing', code: 'BETA', createdBy: adminB._id });

    whA1 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Alpha Mumbai', code: 'A-BOM', transitLeadTimeDays: 1, transferCostPerUnit: 2 });
    whA2 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Alpha Delhi', code: 'A-DEL', transitLeadTimeDays: 1, transferCostPerUnit: 2 });
    whB1 = await Warehouse.create({ company: companyB._id, owner: adminB._id, name: 'Beta Bengaluru', code: 'B-BLR', transitLeadTimeDays: 1, transferCostPerUnit: 2 });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });
    await Membership.create({ userId: managerA1._id, companyId: companyA._id, role: 'MANAGER', status: 'ACTIVE', warehouseIds: [whA1._id] });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });

    // Multi-company user: restricted to whA1 in Company A, unrestricted MANAGER in Company B
    await Membership.create({ userId: multiUser._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseIds: [whA1._id] });
    await Membership.create({ userId: multiUser._id, companyId: companyB._id, role: 'MANAGER', status: 'ACTIVE', warehouseIds: [] });

    prodA = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Alpha Servo Motor',
      sku: 'MOT-ALPHA-01',
      prices: [{ currency: 'INR', amount: 1000 }],
      costPrice: 600,
      leadTimeDays: 4,
      safetyStockDays: 3,
      minOrderQuantity: 5
    });

    prodB = await Product.create({
      company: companyB._id,
      owner: adminB._id,
      name: 'Beta Induction Motor',
      sku: 'MOT-BETA-01',
      prices: [{ currency: 'INR', amount: 2500 }],
      costPrice: 1500,
      leadTimeDays: 5,
      safetyStockDays: 3,
      minOrderQuantity: 10
    });

    // Company A: whA1 critical shortage (10 units, 6/day demand), whA2 large surplus (150 units, 0 demand)
    await Stock.create({ company: companyA._id, owner: adminA._id, product: prodA._id, warehouse: whA1._id, quantity: 10, reservedQuantity: 0 });
    await Stock.create({ company: companyA._id, owner: adminA._id, product: prodA._id, warehouse: whA2._id, quantity: 150, reservedQuantity: 0 });

    // Company B: whB1 critical shortage (5 units, 4/day demand)
    await Stock.create({ company: companyB._id, owner: adminB._id, product: prodB._id, warehouse: whB1._id, quantity: 5, reservedQuantity: 0 });

    const now = new Date();
    for (let i = 1; i <= 10; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      await StockLedger.create({
        company: companyA._id,
        owner: adminA._id,
        operationType: 'DELIVERY',
        product: prodA._id,
        warehouse: whA1._id,
        quantityChange: -6,
        previousQuantity: 100,
        newQuantity: 94,
        createdAt: d
      });
      await StockLedger.create({
        company: companyB._id,
        owner: adminB._id,
        operationType: 'DELIVERY',
        product: prodB._id,
        warehouse: whB1._id,
        quantityChange: -4,
        previousQuantity: 50,
        newQuantity: 46,
        createdAt: d
      });
    }

    // Entities in whA2 (forbidden for managerA1)
    opA2 = await Operation.create({
      company: companyA._id,
      owner: adminA._id,
      type: 'RECEIPT',
      destinationWarehouse: whA2._id,
      items: [{ product: prodA._id, quantity: 15, unitCost: 600 }],
      status: 'DRAFT',
      createdBy: adminA._id
    });

    auditA2 = await Audit.create({
      company: companyA._id,
      owner: adminA._id,
      warehouse: whA2._id,
      status: 'DRAFT',
      items: [{ product: prodA._id, countedQuantity: null }],
      countedBy: adminA._id
    });

    resA2 = await Reservation.create({
      company: companyA._id,
      owner: adminA._id,
      product: prodA._id,
      warehouse: whA2._id,
      quantity: 5,
      orderReference: 'ORD-A2-1',
      status: 'ACTIVE',
      user: adminA._id
    });

    invA2 = await Invoice.create({
      company: companyA._id,
      owner: adminA._id,
      invoiceNumber: 'INV-2026-0001',
      sourceWarehouse: whA2._id,
      customer: { name: 'Delhi Client' },
      items: [{ product: prodA._id, name: prodA.name, sku: prodA.sku, quantity: 2, unitPrice: 1000, taxRate: 18, taxAmount: 360, lineTotal: 2360 }],
      subtotal: 2000,
      taxBreakdown: { cgst: 180, sgst: 180, igst: 0, totalTax: 360 },
      totalAmount: 2360,
      status: 'SENT'
    });
  });

  describe('1. Startup Config & JWT Secret Hardening', () => {
    it('rejects missing or default placeholder JWT secrets and missing production MONGO_URI', () => {
      const prevSecret = process.env.JWT_SECRET;
      const prevEnv = process.env.NODE_ENV;
      const prevUri = process.env.MONGO_URI;

      try {
        delete process.env.JWT_SECRET;
        expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

        process.env.JWT_SECRET = 'secret';
        expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

        process.env.NODE_ENV = 'production';
        process.env.JWT_SECRET = 'prod-strong-secret-value-123456';
        delete process.env.MONGO_URI;
        expect(() => validateConfig()).toThrow(/MONGO_URI/);

        process.env.MONGO_URI = 'mongodb://localhost:27017/test';
        expect(validateConfig()).toBe(true);
      } finally {
        process.env.JWT_SECRET = prevSecret;
        process.env.NODE_ENV = prevEnv;
        process.env.MONGO_URI = prevUri;
      }
    });

    it('rejects JWT signed with legacy hardcoded "secret" fallback', async () => {
      const forgedToken = jwt.sign({ id: adminA._id }, 'secret', { expiresIn: '1h' });
      const res = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${forgedToken}`);

      expect(res.status).toBe(401);
    });
  });

  describe('2. Cached & In-Flight Intelligence Scoping (Company + Warehouse)', () => {
    it('isolates cached overview, recommendations, transfers, and refresh across companies and warehouse scopes', async () => {
      // 1. Admin A warms Company A cache
      const resA1 = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenAdminA}`);
      expect(resA1.status).toBe(200);
      expect(resA1.body.meta.fromCache).toBe(false);
      expect(resA1.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-ALPHA-01']);
      expect(resA1.body.kpis.transferOpportunitiesCount).toBe(1); // A2 -> A1

      // 2. Admin B hits overview immediately while A is cached -> MUST NOT see A's cached result
      const resB = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenAdminB}`);
      expect(resB.status).toBe(200);
      expect(resB.body.meta.fromCache).toBe(false);
      expect(resB.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-BETA-01']);
      expect(resB.body.kpis.transferOpportunitiesCount).toBe(0);

      // 3. Manager A1 (restricted to whA1) hits overview -> MUST NOT reuse Admin A's all-warehouse cache
      const resM1 = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(resM1.status).toBe(200);
      expect(resM1.body.meta.fromCache).toBe(false);
      expect(resM1.body.topCriticalItems.map(i => i.warehouse.code)).toEqual(['A-BOM']);
      expect(resM1.body.kpis.excessCount).toBe(0); // whA2 excess hidden
      expect(resM1.body.kpis.transferOpportunitiesCount).toBe(0); // whA2 surplus hidden

      // 4. Refresh by Company B MUST NOT invalidate Company A's cache
      const refB = await request(app)
        .post('/api/v1/intelligence/refresh')
        .set('Authorization', `Bearer ${tokenAdminB}`);
      expect(refB.status).toBe(200);

      const resA2 = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenAdminA}`);
      expect(resA2.body.meta.fromCache).toBe(true);
    });

    it('isolates concurrent in-flight intelligence requests across companies and warehouse scopes', async () => {
      const [resA, resB, resM1] = await Promise.all([
        request(app).get('/api/v1/intelligence/overview').set('Authorization', `Bearer ${tokenAdminA}`),
        request(app).get('/api/v1/intelligence/overview').set('Authorization', `Bearer ${tokenAdminB}`),
        request(app).get('/api/v1/intelligence/overview').set('Authorization', `Bearer ${tokenManagerA1}`)
      ]);

      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);
      expect(resM1.status).toBe(200);

      expect(resA.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-ALPHA-01']);
      expect(resA.body.kpis.excessCount).toBe(1);

      expect(resB.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-BETA-01']);
      expect(resB.body.kpis.excessCount).toBe(0);

      expect(resM1.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-ALPHA-01']);
      expect(resM1.body.kpis.excessCount).toBe(0);
    });

    it('scopes copilot, forecast, simulation, and transfer proposals to active company and permitted warehouses', async () => {
      // Restricted Manager A1 asks Copilot -> only Alpha / A-BOM, never Beta or A-DEL
      const copilotM1 = await request(app)
        .post('/api/v1/intelligence/copilot/chat')
        .set('Authorization', `Bearer ${tokenManagerA1}`)
        .send({ message: 'Which products could run out within the next 7 days?' });
      expect(copilotM1.status).toBe(200);
      expect(copilotM1.body.reply).toContain('Alpha Servo Motor');
      expect(copilotM1.body.reply).not.toContain('Beta Induction Motor');

      // Restricted Manager A1 cannot request forecast/recommendations/simulation/proposal for whA2 or Company B
      const recForb = await request(app)
        .get(`/api/v1/intelligence/recommendations?warehouse=${whA2._id}`)
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(recForb.status).toBe(403);

      const fcForb = await request(app)
        .get(`/api/v1/intelligence/forecast/${prodA._id}?warehouseId=${whA2._id}`)
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(fcForb.status).toBe(403);

      const simForb = await request(app)
        .post('/api/v1/intelligence/simulate')
        .set('Authorization', `Bearer ${tokenManagerA1}`)
        .send({ productId: prodA._id, warehouseId: whA2._id });
      expect(simForb.status).toBe(403);

      const propForb = await request(app)
        .post('/api/v1/intelligence/transfers/propose')
        .set('Authorization', `Bearer ${tokenManagerA1}`)
        .send({ productId: prodA._id, sourceWarehouseId: whA2._id, destinationWarehouseId: whA1._id, quantity: 5 });
      expect(propForb.status).toBe(403);

      const fcCrossComp = await request(app)
        .get(`/api/v1/intelligence/forecast/${prodB._id}`)
        .set('Authorization', `Bearer ${tokenAdminA}`);
      expect(fcCrossComp.status).toBe(404);
    });
  });

  describe('3. Unified Access Rules on Search, List, Detail & Write Operations', () => {
    it('scopes stock search results by both company and permitted warehouses', async () => {
      const searchAdminA = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenAdminA}`);
      expect(searchAdminA.status).toBe(200);
      expect(searchAdminA.body.map(s => s.warehouse.code).sort()).toEqual(['A-BOM', 'A-DEL']);
      expect(searchAdminA.body.every(s => s.product.sku === 'MOT-ALPHA-01')).toBe(true);

      const searchManagerA1 = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(searchManagerA1.status).toBe(200);
      expect(searchManagerA1.body.map(s => s.warehouse.code)).toEqual(['A-BOM']);

      const searchAdminB = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenAdminB}`);
      expect(searchAdminB.status).toBe(200);
      expect(searchAdminB.body.map(s => s.warehouse.code)).toEqual(['B-BLR']);
      expect(searchAdminB.body.every(s => s.product.sku === 'MOT-BETA-01')).toBe(true);
    });

    it('blocks restricted user from list filter, detail, and write operations on unpermitted warehouse A-DEL', async () => {
      expect((await request(app).get(`/api/v1/inventory/stock?warehouse=${whA2._id}`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).get(`/api/v1/inventory/operations/${opA2._id}`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post(`/api/v1/inventory/operations/${opA2._id}/validate`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post('/api/v1/inventory/operations').set('Authorization', `Bearer ${tokenManagerA1}`).send({
        type: 'RECEIPT', destinationWarehouse: whA2._id, items: [{ product: prodA._id, quantity: 5 }]
      })).status).toBe(403);

      expect((await request(app).get(`/api/v1/audits/${auditA2._id}`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post('/api/v1/audits').set('Authorization', `Bearer ${tokenManagerA1}`).send({
        warehouse: whA2._id, productIds: [prodA._id]
      })).status).toBe(403);

      expect((await request(app).put(`/api/v1/reservations/${resA2._id}/cancel`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post('/api/v1/reservations').set('Authorization', `Bearer ${tokenManagerA1}`).send({
        product: prodA._id, warehouse: whA2._id, quantity: 2, orderReference: 'ORD-X'
      })).status).toBe(403);

      expect((await request(app).get(`/api/v1/invoices/${invA2._id}`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post('/api/v1/invoices').set('Authorization', `Bearer ${tokenManagerA1}`).send({
        customer: { name: 'Blocked Client' }, sourceWarehouse: whA2._id, items: [{ product: prodA._id, quantity: 1 }], deductStock: true
      })).status).toBe(403);

      // List endpoints only return whA1 items for managerA1
      const invListM1 = await request(app).get('/api/v1/invoices').set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(invListM1.status).toBe(200);
      expect(invListM1.body.length).toBe(0);

      const resListM1 = await request(app).get('/api/v1/reservations').set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(resListM1.status).toBe(200);
      expect(resListM1.body.length).toBe(0);
    });

    it('rejects spoofed x-company-id for unauthorized companies instead of falling back', async () => {
      const res = await request(app)
        .get('/api/v1/products')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .set('x-company-id', companyB._id.toString());

      expect(res.status).toBe(403);
    });
  });

  describe('4. Legitimate Company Switching Across Multiple Memberships', () => {
    it('switches dashboard, search, and cached intelligence cleanly between Company A and Company B', async () => {
      // 1. Check /auth/me lists both memberships
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenMulti}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.companies.length).toBe(2);

      // 2. Warm Admin A's Company A cache first
      await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      // 3. Multi-user switches to Company A (restricted to whA1)
      const stockA = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(stockA.status).toBe(200);
      expect(stockA.body.map(s => s.warehouse.code)).toEqual(['A-BOM']);

      const intelA = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(intelA.status).toBe(200);
      expect(intelA.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-ALPHA-01']);
      expect(intelA.body.kpis.excessCount).toBe(0); // whA2 hidden for multiUser in Company A

      // 4. Multi-user switches to Company B (MANAGER, whB1)
      const stockB = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyB._id.toString());
      expect(stockB.status).toBe(200);
      expect(stockB.body.map(s => s.warehouse.code)).toEqual(['B-BLR']);
      expect(stockB.body[0].product.sku).toBe('MOT-BETA-01');

      const intelB = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyB._id.toString());
      expect(intelB.status).toBe(200);
      expect(intelB.body.meta.fromCache).toBe(false);
      expect(intelB.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-BETA-01']);

      // 5. Switch back to Company A -> cached Company A whA1 scope intact
      const intelABack = await request(app)
        .get('/api/v1/intelligence/overview')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(intelABack.status).toBe(200);
      expect(intelABack.body.meta.fromCache).toBe(true);
      expect(intelABack.body.topCriticalItems.map(i => i.product.sku)).toEqual(['MOT-ALPHA-01']);
      expect(intelABack.body.kpis.excessCount).toBe(0);
    });
  });
});
