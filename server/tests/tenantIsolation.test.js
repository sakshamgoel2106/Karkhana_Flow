const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret, validateConfig } = require('../config/env');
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
const Invoice = require('../models/Invoice');

jest.setTimeout(120000);

beforeAll(async () => {
  await connectTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

const generateToken = (id) => {
  return jwt.sign({ id }, getJwtSecret(), { expiresIn: '30d' });
};

describe('Multi-Company Isolation, Warehouse Scoping & Config Security', () => {
  let adminA, managerA1, adminB, multiUser;
  let tokenAdminA, tokenManagerA1, tokenAdminB, tokenMulti;
  let companyA, companyB;
  let whA1, whA2, whB1;
  let prodA, prodB;
  let opA2, auditA2, invA2;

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
        .get('/api/v1/products')
        .set('Authorization', `Bearer ${forgedToken}`);

      expect(res.status).toBe(401);
    });
  });

  describe('2. Removed Planning Endpoints & Warehouse Scoping on Valuation/Summary', () => {
    it('returns 404 for removed planning, intelligence, reservation, production, and service-job routes', async () => {
      const removedRoutes = [
        '/api/v1/planning/overview',
        '/api/v1/intelligence/overview',
        '/api/v1/reservations',
        '/api/v1/production',
        '/api/v1/service-jobs',
        '/api/v1/inventory/forecast',
      ];
      for (const route of removedRoutes) {
        const res = await request(app).get(route).set('Authorization', `Bearer ${tokenAdminA}`);
        expect(res.status).toBe(404);
      }
    });

    it('scopes warehouse summary and ledger endpoints to active company and permitted warehouses', async () => {
      const sumAllowed = await request(app)
        .get(`/api/v1/warehouses/${whA1._id}/summary`)
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(sumAllowed.status).toBe(200);

      const sumForbidden = await request(app)
        .get(`/api/v1/warehouses/${whA2._id}/summary`)
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(sumForbidden.status).toBe(403);

      const ledgerM1 = await request(app)
        .get('/api/v1/inventory/ledger')
        .set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(ledgerM1.status).toBe(200);
      expect(ledgerM1.body.every((entry) => entry.warehouse?._id?.toString() === whA1._id.toString())).toBe(true);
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

      expect((await request(app).get(`/api/v1/invoices/${invA2._id}`).set('Authorization', `Bearer ${tokenManagerA1}`)).status).toBe(403);
      expect((await request(app).post('/api/v1/invoices').set('Authorization', `Bearer ${tokenManagerA1}`).send({
        customer: { name: 'Blocked Client' }, sourceWarehouse: whA2._id, items: [{ product: prodA._id, quantity: 1 }], deductStock: true
      })).status).toBe(403);

      // List endpoints only return whA1 items for managerA1
      const invListM1 = await request(app).get('/api/v1/invoices').set('Authorization', `Bearer ${tokenManagerA1}`);
      expect(invListM1.status).toBe(200);
      expect(invListM1.body.length).toBe(0);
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
    it('switches products, stock search, and ledger cleanly between Company A and Company B', async () => {
      // 1. Check /auth/me lists both memberships
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenMulti}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.companies.length).toBe(2);

      // 2. Multi-user switches to Company A (restricted to whA1)
      const stockA = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(stockA.status).toBe(200);
      expect(stockA.body.map(s => s.warehouse.code)).toEqual(['A-BOM']);

      const prodListA = await request(app)
        .get('/api/v1/products')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(prodListA.status).toBe(200);
      expect(prodListA.body.map(p => p.sku)).toEqual(['MOT-ALPHA-01']);

      // 3. Multi-user switches to Company B (MANAGER, whB1)
      const stockB = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyB._id.toString());
      expect(stockB.status).toBe(200);
      expect(stockB.body.map(s => s.warehouse.code)).toEqual(['B-BLR']);
      expect(stockB.body[0].product.sku).toBe('MOT-BETA-01');

      const prodListB = await request(app)
        .get('/api/v1/products')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyB._id.toString());
      expect(prodListB.status).toBe(200);
      expect(prodListB.body.map(p => p.sku)).toEqual(['MOT-BETA-01']);

      // 4. Switch back to Company A -> Company A scope intact
      const stockABack = await request(app)
        .get('/api/v1/inventory/stock?search=Motor')
        .set('Authorization', `Bearer ${tokenMulti}`)
        .set('x-company-id', companyA._id.toString());
      expect(stockABack.status).toBe(200);
      expect(stockABack.body.map(s => s.warehouse.code)).toEqual(['A-BOM']);
    });
  });
});
