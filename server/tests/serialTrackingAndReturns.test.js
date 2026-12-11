const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const SerialUnit = require('../models/SerialUnit');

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

const generateToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '30d' });

describe('End-to-End Serial Number Tracking, Customer Returns & Security', () => {
  let adminA, workerB1, adminB;
  let tokenAdminA, tokenWorkerB1, tokenAdminB;
  let companyA, companyB;
  let wh1, wh2, whB;
  let phoneProduct, cableProduct;

  beforeEach(async () => {
    adminA = await User.create({ name: 'Admin A', email: 'serial-admin@a.test', password: 'Password123!', role: 'ADMIN' });
    workerB1 = await User.create({ name: 'Branch 1 Worker', email: 'b1@a.test', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Admin B', email: 'serial-admin@b.test', password: 'Password123!', role: 'ADMIN' });

    tokenAdminA = generateToken(adminA._id);
    tokenWorkerB1 = generateToken(workerB1._id);
    tokenAdminB = generateToken(adminB._id);

    companyA = await Company.create({
      name: 'Electronix Co',
      code: 'ELECA',
      createdBy: adminA._id,
      settings: { industryPreset: 'ELECTRONICS', requireTransferApproval: false },
    });
    companyB = await Company.create({
      name: 'Other Co',
      code: 'OTHRB',
      createdBy: adminB._id,
      settings: { industryPreset: 'ELECTRONICS' },
    });

    wh1 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Main Branch', code: 'BR-1' });
    wh2 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Second Branch', code: 'BR-2' });
    whB = await Warehouse.create({ company: companyB._id, owner: adminB._id, name: 'Comp B Hub', code: 'CB-1' });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });
    await Membership.create({ userId: workerB1._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseIds: [wh1._id] });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });

    phoneProduct = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'SmartPhone X',
      sku: 'PHN-X1',
      trackingMode: 'SERIAL',
      costPrice: 20000,
      prices: [{ currency: 'INR', amount: 25000 }],
    });

    cableProduct = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'USB-C Cable 1m',
      sku: 'CBL-1M',
      trackingMode: 'QUANTITY',
      costPrice: 100,
      prices: [{ currency: 'INR', amount: 250 }],
    });
  });

  const headersA = () => ({ Authorization: `Bearer ${tokenAdminA}`, 'x-company-id': companyA._id.toString() });

  it('1. Executes full acceptance flow: mixed receipt -> transfer -> serial search -> delivery -> return for inspection & sellable return', async () => {
    // 1. Receive 2 phones (PHN-001, PHN-002) and 10 ordinary cables into Main Branch (wh1)
    const rcptRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [
          { product: phoneProduct._id, quantity: 2, unitCost: 20000, serialNumbers: ['PHN-001', 'PHN-002'] },
          { product: cableProduct._id, quantity: 10, unitCost: 100 },
        ],
      });
    expect(rcptRes.statusCode).toBe(201);

    const valRcpt = await request(app)
      .post(`/api/v1/inventory/operations/${rcptRes.body._id}/validate`)
      .set(headersA());
    expect(valRcpt.statusCode).toBe(200);

    expect((await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh1._id })).quantity).toBe(2);
    expect((await Stock.findOne({ company: companyA._id, product: cableProduct._id, warehouse: wh1._id })).quantity).toBe(10);

    // 2. Transfer 1 phone (PHN-002) and 3 cables to Second Branch (wh2)
    const xferRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'TRANSFER',
        sourceWarehouse: wh1._id,
        destinationWarehouse: wh2._id,
        items: [
          { product: phoneProduct._id, quantity: 1, serialNumbers: ['PHN-002'] },
          { product: cableProduct._id, quantity: 3 },
        ],
      });
    expect(xferRes.statusCode).toBe(201);

    const valXfer = await request(app)
      .post(`/api/v1/inventory/operations/${xferRes.body._id}/validate`)
      .set(headersA());
    expect(valXfer.statusCode).toBe(200);

    expect((await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh1._id })).quantity).toBe(1);
    expect((await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh2._id })).quantity).toBe(1);
    expect((await Stock.findOne({ company: companyA._id, product: cableProduct._id, warehouse: wh1._id })).quantity).toBe(7);
    expect((await Stock.findOne({ company: companyA._id, product: cableProduct._id, warehouse: wh2._id })).quantity).toBe(3);

    // 3. Search transferred phone PHN-002 and verify receipt + transfer history & location
    const lookupRes = await request(app)
      .get('/api/v1/inventory/serials/PHN-002')
      .set(headersA());
    expect(lookupRes.statusCode).toBe(200);
    expect(lookupRes.body.product.sku).toBe('PHN-X1');
    expect(lookupRes.body.status).toBe('IN_STOCK');
    expect(lookupRes.body.currentWarehouse._id).toBe(wh2._id.toString());
    expect(lookupRes.body.history.map((h) => h.operationType)).toEqual(['RECEIPT', 'TRANSFER']);
    expect(lookupRes.body.history[1].fromWarehouse._id).toBe(wh1._id.toString());
    expect(lookupRes.body.history[1].toWarehouse._id).toBe(wh2._id.toString());

    const ledgerRes = await request(app)
      .get(`/api/v1/inventory/ledger?product=${phoneProduct._id}`)
      .set(headersA());
    expect(ledgerRes.statusCode).toBe(200);
    expect(ledgerRes.body.some((e) => e.operationType === 'RECEIPT' && e.serialNumbers.includes('PHN-002'))).toBe(true);
    expect(ledgerRes.body.some((e) => e.operationType === 'TRANSFER' && e.serialNumbers.includes('PHN-002'))).toBe(true);

    // 4. Deliver PHN-002 from Second Branch (wh2)
    const delivRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh2._id,
        items: [{ product: phoneProduct._id, quantity: 1, unitCost: 25000, serialNumbers: ['PHN-002'] }],
        customer: { name: 'Customer One', companyName: 'Buyer Co' },
      });
    expect(delivRes.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${delivRes.body._id}/validate`).set(headersA()).expect(200);

    const stockWh2AfterDeliv = await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh2._id });
    expect(stockWh2AfterDeliv.quantity).toBe(0);

    const afterDelivSerial = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'PHN-002' });
    expect(afterDelivSerial.status).toBe('DELIVERED');
    expect(afterDelivSerial.currentWarehouse).toBeNull();

    // 5. Record customer return for INSPECTION linked to the delivery
    const retInspRes = await request(app)
      .post('/api/v1/inventory/returns')
      .set(headersA())
      .send({
        originalOperation: delivRes.body._id,
        destinationWarehouse: wh2._id,
        returnDisposition: 'INSPECTION',
        items: [{ product: phoneProduct._id, quantity: 1, serialNumbers: ['PHN-002'] }],
      });
    expect(retInspRes.statusCode).toBe(201);

    // Sellable stock remains 0 while inspection stock = 1, serial = IN_INSPECTION
    const stockWh2AfterReturn = await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh2._id });
    expect(stockWh2AfterReturn.quantity).toBe(0);
    expect(stockWh2AfterReturn.inspectionQuantity).toBe(1);

    const afterReturnLookup = await request(app).get('/api/v1/inventory/serials/PHN-002').set(headersA());
    expect(afterReturnLookup.statusCode).toBe(200);
    expect(afterReturnLookup.body.status).toBe('IN_INSPECTION');
    expect(afterReturnLookup.body.currentWarehouse._id).toBe(wh2._id.toString());
    expect(afterReturnLookup.body.history.map((h) => h.action)).toEqual([
      'RECEIVED',
      'TRANSFERRED',
      'DELIVERED',
      'RETURNED_INSPECTION',
    ]);

    // Serial in inspection cannot be delivered again
    const delivInspAttempt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh2._id,
        items: [{ product: phoneProduct._id, quantity: 1, serialNumbers: ['PHN-002'] }],
      });
    expect(delivInspAttempt.statusCode).toBe(400);

    // 6. Verify SELLABLE return option restocks sellable Stock + FIFO layer + IN_STOCK serial
    const delivPhn1 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh1._id,
        items: [{ product: phoneProduct._id, quantity: 1, unitCost: 25000, serialNumbers: ['PHN-001'] }],
      });
    await request(app).post(`/api/v1/inventory/operations/${delivPhn1.body._id}/validate`).set(headersA()).expect(200);

    const sellableReturn = await request(app)
      .post('/api/v1/inventory/returns')
      .set(headersA())
      .send({
        originalOperation: delivPhn1.body._id,
        destinationWarehouse: wh1._id,
        returnDisposition: 'SELLABLE',
        items: [{ product: phoneProduct._id, quantity: 1, serialNumbers: ['PHN-001'] }],
      });
    expect(sellableReturn.statusCode).toBe(201);
    const wh1Stock = await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh1._id });
    expect(wh1Stock.quantity).toBe(1);
    const unit1 = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'PHN-001' });
    expect(unit1.status).toBe('IN_STOCK');
  });

  it('2. Blocks duplicate serials, unavailable serials, and repeated confirmation without creating extra stock', async () => {
    // Initial valid receipt of PHN-001
    const rcpt1 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [{ product: phoneProduct._id, quantity: 1, unitCost: 20000, serialNumbers: ['PHN-001'] }],
      });
    expect(rcpt1.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${rcpt1.body._id}/validate`).set(headersA()).expect(200);

    // Duplicate serial in new receipt -> rejected cleanly (409)
    const dupRcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh2._id,
        items: [{ product: phoneProduct._id, quantity: 1, unitCost: 20000, serialNumbers: ['phn-001'] }],
      });
    expect(dupRcpt.statusCode).toBe(409);

    // Duplicate serial inside the same item -> rejected cleanly (400)
    const selfDupRcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [{ product: phoneProduct._id, quantity: 2, unitCost: 20000, serialNumbers: ['PHN-900', 'PHN-900'] }],
      });
    expect(selfDupRcpt.statusCode).toBe(400);

    // Unavailable serial (wrong warehouse wh2 instead of wh1) -> rejected cleanly (400)
    const unavailXfer = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh2._id,
        items: [{ product: phoneProduct._id, quantity: 1, serialNumbers: ['PHN-001'] }],
      });
    expect(unavailXfer.statusCode).toBe(400);

    // Repeated / concurrent confirmation of the same receipt must NEVER double-post stock
    const rcpt2 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [
          { product: phoneProduct._id, quantity: 1, unitCost: 20000, serialNumbers: ['PHN-002'] },
          { product: cableProduct._id, quantity: 5, unitCost: 100 },
        ],
      });
    expect(rcpt2.statusCode).toBe(201);

    const [v1, v2] = await Promise.all([
      request(app).post(`/api/v1/inventory/operations/${rcpt2.body._id}/validate`).set(headersA()),
      request(app).post(`/api/v1/inventory/operations/${rcpt2.body._id}/validate`).set(headersA()),
    ]);
    const codes = [v1.statusCode, v2.statusCode].sort();
    expect(codes).toEqual([200, 400]);

    // Total phones = 2 (PHN-001 + PHN-002), total cables = 5
    expect((await Stock.findOne({ company: companyA._id, product: phoneProduct._id, warehouse: wh1._id })).quantity).toBe(2);
    expect((await Stock.findOne({ company: companyA._id, product: cableProduct._id, warehouse: wh1._id })).quantity).toBe(5);
    expect(await SerialUnit.countDocuments({ company: companyA._id })).toBe(2);
    expect(await StockLayer.countDocuments({ company: companyA._id, product: phoneProduct._id })).toBe(2);
  });

  it('3. Enforces company isolation and warehouse permissions on serial lookup', async () => {
    const rcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [{ product: phoneProduct._id, quantity: 2, unitCost: 20000, serialNumbers: ['SEC-001', 'SEC-002'] }],
      });
    await request(app).post(`/api/v1/inventory/operations/${rcpt.body._id}/validate`).set(headersA()).expect(200);

    // Move SEC-002 to wh2 (Branch 1 worker has NO permission for wh2)
    const xfer = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'TRANSFER',
        sourceWarehouse: wh1._id,
        destinationWarehouse: wh2._id,
        items: [{ product: phoneProduct._id, quantity: 1, serialNumbers: ['SEC-002'] }],
      });
    await request(app).post(`/api/v1/inventory/operations/${xfer.body._id}/validate`).set(headersA()).expect(200);

    // Branch 1 worker sees SEC-001 (in wh1) but NOT SEC-002 (now in wh2)
    const workerSearch = await request(app)
      .get('/api/v1/inventory/serials')
      .set({ Authorization: `Bearer ${tokenWorkerB1}`, 'x-company-id': companyA._id.toString() });
    expect(workerSearch.statusCode).toBe(200);
    expect(workerSearch.body.map((u) => u.serialNumber)).toEqual(['SEC-001']);

    const workerDetailDenied = await request(app)
      .get('/api/v1/inventory/serials/SEC-002')
      .set({ Authorization: `Bearer ${tokenWorkerB1}`, 'x-company-id': companyA._id.toString() });
    expect(workerDetailDenied.statusCode).toBe(403);

    const workerWh2QueryDenied = await request(app)
      .get(`/api/v1/inventory/serials?warehouse=${wh2._id}`)
      .set({ Authorization: `Bearer ${tokenWorkerB1}`, 'x-company-id': companyA._id.toString() });
    expect(workerWh2QueryDenied.statusCode).toBe(403);

    // Company B Admin cannot access Company A serials
    const crossCompanyList = await request(app)
      .get('/api/v1/inventory/serials?search=SEC-001')
      .set({ Authorization: `Bearer ${tokenAdminB}`, 'x-company-id': companyB._id.toString() });
    expect(crossCompanyList.statusCode).toBe(200);
    expect(crossCompanyList.body).toEqual([]);

    const crossCompanyDetail = await request(app)
      .get('/api/v1/inventory/serials/SEC-001')
      .set({ Authorization: `Bearer ${tokenAdminB}`, 'x-company-id': companyB._id.toString() });
    expect(crossCompanyDetail.statusCode).toBe(404);
  });
});
