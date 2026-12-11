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
const StockLot = require('../models/StockLot');
const StockLedger = require('../models/StockLedger');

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

describe('Lot & Expiry Tracking, FEFO Physical Picking vs FIFO Accounting Valuation, Transfers & Returns', () => {
  let adminA, workerB1, adminB;
  let tokenAdminA, tokenWorkerB1, tokenAdminB;
  let companyA, companyB;
  let wh1, wh2, whB;
  let reagentProduct;

  beforeEach(async () => {
    adminA = await User.create({ name: 'Grocery Admin', email: 'lot-admin@a.test', password: 'Password123!', role: 'ADMIN' });
    workerB1 = await User.create({ name: 'Branch 1 Worker', email: 'lot-b1@a.test', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Other Admin', email: 'lot-admin@b.test', password: 'Password123!', role: 'ADMIN' });

    tokenAdminA = generateToken(adminA._id);
    tokenWorkerB1 = generateToken(workerB1._id);
    tokenAdminB = generateToken(adminB._id);

    companyA = await Company.create({
      name: 'FreshGoods Co',
      code: 'FRSH',
      createdBy: adminA._id,
      settings: { industryPreset: 'GROCERY_FOOD', requireTransferApproval: false, valuationMethod: 'FIFO' },
    });
    companyB = await Company.create({
      name: 'Comp B',
      code: 'CMPB',
      createdBy: adminB._id,
      settings: { industryPreset: 'GROCERY_FOOD' },
    });

    wh1 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Cold Hub 1', code: 'CH-1' });
    wh2 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Store Hub 2', code: 'SH-2' });
    whB = await Warehouse.create({ company: companyB._id, owner: adminB._id, name: 'B Hub', code: 'BH-1' });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });
    await Membership.create({ userId: workerB1._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseIds: [wh1._id] });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseIds: [] });

    reagentProduct = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Organic Almond Milk 1L',
      sku: 'MLK-ORG-1L',
      trackingMode: 'LOT_BATCH',
      costPrice: 100,
      prices: [{ currency: 'INR', amount: 180 }],
    });
  });

  const headersA = () => ({ Authorization: `Bearer ${tokenAdminA}`, 'x-company-id': companyA._id.toString() });

  it('1. Receives two lots in ONE order with opposite expiry order, dispatches earliest expiry (FEFO) physically while valuing FIFO layers separately', async () => {
    // Receive TWO lots in ONE Receipt order:
    // - Line 1 (arrives first, T+0): LOT-LATER-EXP, Qty 4, Cost ₹100, Expiry 2028-06-01
    // - Line 2 (arrives second, T+1ms): LOT-EARLIER-EXP, Qty 4, Cost ₹150, Expiry 2027-02-01
    const rcptRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [
          {
            product: reagentProduct._id,
            quantity: 4,
            unitCost: 100,
            lotNumber: 'LOT-LATER-EXP',
            expiryDate: '2028-06-01',
          },
          {
            product: reagentProduct._id,
            quantity: 4,
            unitCost: 150,
            lotNumber: 'LOT-EARLIER-EXP',
            expiryDate: '2027-02-01',
          },
        ],
      });
    expect(rcptRes.statusCode).toBe(201);

    await request(app)
      .post(`/api/v1/inventory/operations/${rcptRes.body._id}/validate`)
      .set(headersA())
      .expect(200);

    // FEFO suggestion for 4 units must choose LOT-EARLIER-EXP (2027-02-01) over LOT-LATER-EXP (2028-06-01)
    const fefoRes = await request(app)
      .get(`/api/v1/inventory/lots/fefo-suggest?product=${reagentProduct._id}&warehouse=${wh1._id}&quantity=4`)
      .set(headersA());
    expect(fefoRes.statusCode).toBe(200);
    expect(fefoRes.body.physicalPickingRule).toBe('FEFO');
    expect(fefoRes.body.accountingValuationMethod).toBe('FIFO');
    expect(fefoRes.body.suggestedAllocations).toHaveLength(1);
    expect(fefoRes.body.suggestedAllocations[0].lotNumber).toBe('LOT-EARLIER-EXP');
    expect(fefoRes.body.suggestedAllocations[0].quantity).toBe(4);
    expect(fefoRes.body.explanation).toMatch(/LOT-EARLIER-EXP/);
    expect(fefoRes.body.explanation).toMatch(/FIFO/);

    // Deliver 4 units using FEFO (omitting manual override so backend auto-picks FEFO)
    const delivRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh1._id,
        items: [{ product: reagentProduct._id, quantity: 4, unitCost: 180 }],
        customer: { name: 'Cafe One', companyName: 'Cafe Co' },
      });
    expect(delivRes.statusCode).toBe(201);

    const valDeliv = await request(app)
      .post(`/api/v1/inventory/operations/${delivRes.body._id}/validate`)
      .set(headersA());
    expect(valDeliv.statusCode).toBe(200);

    // Operation & Ledger confirm LOT-EARLIER-EXP was dispatched
    expect(valDeliv.body.operation.items[0].lotAllocations[0].lotNumber).toBe('LOT-EARLIER-EXP');
    expect(valDeliv.body.operation.items[0].lotAllocations[0].quantity).toBe(4);

    // Physical lots: LOT-EARLIER-EXP is 0 (dispatched); LOT-LATER-EXP remains at 4!
    const earlierLot = await StockLot.findOne({ company: companyA._id, warehouse: wh1._id, lotNumber: 'LOT-EARLIER-EXP' });
    const laterLot = await StockLot.findOne({ company: companyA._id, warehouse: wh1._id, lotNumber: 'LOT-LATER-EXP' });
    expect(earlierLot.quantity).toBe(0);
    expect(laterLot.quantity).toBe(4);
    expect(laterLot.expiryDate.toISOString().slice(0, 10)).toBe('2028-06-01');

    // Financial accounting valuation (FIFO) stays separate from FEFO physical picking:
    // First arrived layer (₹100) was consumed financially, leaving second arrived layer (4 × ₹150 = ₹600)!
    const valRes = await request(app)
      .get(`/api/v1/inventory/valuation?warehouse=${wh1._id}&product=${reagentProduct._id}`)
      .set(headersA());
    expect(valRes.statusCode).toBe(200);
    expect(valRes.body).toHaveLength(1);
    expect(valRes.body[0].totalQuantity).toBe(4);
    expect(valRes.body[0].totalValue).toBe(600);

    const layers = await StockLayer.find({ company: companyA._id, warehouse: wh1._id, product: reagentProduct._id }).sort({ receivedAt: 1 });
    expect(layers.map((l) => ({ cost: l.unitCost, remaining: l.remainingQuantity }))).toEqual([
      { cost: 100, remaining: 0 },
      { cost: 150, remaining: 4 },
    ]);

    // Ledger captures lotAllocations on receipt and delivery
    const ledgerRes = await request(app)
      .get(`/api/v1/inventory/ledger?product=${reagentProduct._id}`)
      .set(headersA());
    expect(ledgerRes.statusCode).toBe(200);
    const delivLedger = ledgerRes.body.find((e) => e.operationType === 'DELIVERY');
    expect(delivLedger.lotAllocations[0].lotNumber).toBe('LOT-EARLIER-EXP');
    expect(delivLedger.lotAllocations[0].quantity).toBe(4);
  });

  it('2. Preserves lot identity & expiry across transfers, blocks expired dispatch, and handles linked returns & warehouse scoping', async () => {
    // Receive one expired lot (2024-01-01) and one eligible lot (2027-05-15)
    const rcptRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [{
          product: reagentProduct._id,
          quantity: 8,
          unitCost: 110,
          lotAllocations: [
            { lotNumber: 'LOT-OLD-BAD', expiryDate: '2024-01-01', quantity: 2 },
            { lotNumber: 'LOT-FRESH-GOOD', expiryDate: '2027-05-15', quantity: 6 },
          ],
        }],
      });
    expect(rcptRes.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${rcptRes.body._id}/validate`).set(headersA()).expect(200);

    // FEFO excludes LOT-OLD-BAD and suggests LOT-FRESH-GOOD
    const fefo = await request(app)
      .get(`/api/v1/inventory/lots/fefo-suggest?product=${reagentProduct._id}&warehouse=${wh1._id}&quantity=4`)
      .set(headersA());
    expect(fefo.statusCode).toBe(200);
    expect(fefo.body.expiredLots.map((l) => l.lotNumber)).toEqual(['LOT-OLD-BAD']);
    expect(fefo.body.suggestedAllocations).toEqual([
      expect.objectContaining({ lotNumber: 'LOT-FRESH-GOOD', quantity: 4 }),
    ]);

    // Explicitly attempting to deliver expired lot fails cleanly (400)
    const badDeliv = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh1._id,
        items: [{
          product: reagentProduct._id,
          quantity: 1,
          lotAllocations: [{ lotNumber: 'LOT-OLD-BAD', quantity: 1 }],
        }],
      });
    expect(badDeliv.statusCode).toBe(400);
    expect(badDeliv.body.message).toMatch(/expired/i);

    // Transfer 3 units of LOT-FRESH-GOOD from wh1 -> wh2 preserving exact lotNumber & expiryDate
    const xfer = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'TRANSFER',
        sourceWarehouse: wh1._id,
        destinationWarehouse: wh2._id,
        items: [{ product: reagentProduct._id, quantity: 3, lotAllocations: [{ lotNumber: 'LOT-FRESH-GOOD', quantity: 3 }] }],
      });
    expect(xfer.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${xfer.body._id}/validate`).set(headersA()).expect(200);

    const srcLot = await StockLot.findOne({ company: companyA._id, warehouse: wh1._id, lotNumber: 'LOT-FRESH-GOOD' });
    const destLot = await StockLot.findOne({ company: companyA._id, warehouse: wh2._id, lotNumber: 'LOT-FRESH-GOOD' });
    expect(srcLot.quantity).toBe(3);
    expect(destLot.quantity).toBe(3);
    expect(destLot.expiryDate.toISOString().slice(0, 10)).toBe('2027-05-15');
    expect(destLot.receivedAt.getTime()).toBe(srcLot.receivedAt.getTime());

    // Branch 1 worker cannot view Store Hub 2's lot balance or run FEFO query on wh2
    const workerLots = await request(app)
      .get('/api/v1/inventory/lots')
      .set({ Authorization: `Bearer ${tokenWorkerB1}`, 'x-company-id': companyA._id.toString() });
    expect(workerLots.statusCode).toBe(200);
    expect(workerLots.body.every((l) => l.warehouse._id === wh1._id.toString())).toBe(true);

    const workerFefoDenied = await request(app)
      .get(`/api/v1/inventory/lots/fefo-suggest?product=${reagentProduct._id}&warehouse=${wh2._id}&quantity=1`)
      .set({ Authorization: `Bearer ${tokenWorkerB1}`, 'x-company-id': companyA._id.toString() });
    expect(workerFefoDenied.statusCode).toBe(403);

    // Deliver 2 units of LOT-FRESH-GOOD from wh2, then return 1 for INSPECTION & 1 SELLABLE
    const deliv = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headersA())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh2._id,
        items: [{ product: reagentProduct._id, quantity: 2 }],
      });
    expect(deliv.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${deliv.body._id}/validate`).set(headersA()).expect(200);

    const returnInsp = await request(app)
      .post('/api/v1/inventory/returns')
      .set(headersA())
      .send({
        originalOperation: deliv.body._id,
        destinationWarehouse: wh2._id,
        returnDisposition: 'INSPECTION',
        items: [{ product: reagentProduct._id, quantity: 1, lotAllocations: [{ lotNumber: 'LOT-FRESH-GOOD', quantity: 1 }] }],
      });
    expect(returnInsp.statusCode).toBe(201);

    const wh2LotAfterInsp = await StockLot.findOne({ company: companyA._id, warehouse: wh2._id, lotNumber: 'LOT-FRESH-GOOD' });
    const wh2StockAfterInsp = await Stock.findOne({ company: companyA._id, warehouse: wh2._id, product: reagentProduct._id });
    expect(wh2LotAfterInsp.quantity).toBe(1);
    expect(wh2LotAfterInsp.inspectionQuantity).toBe(1);
    expect(wh2StockAfterInsp.quantity).toBe(1);
    expect(wh2StockAfterInsp.inspectionQuantity).toBe(1);

    // Company B Admin cannot see Company A lots
    const crossCompLots = await request(app)
      .get('/api/v1/inventory/lots?includeZero=true')
      .set({ Authorization: `Bearer ${tokenAdminB}`, 'x-company-id': companyB._id.toString() });
    expect(crossCompLots.statusCode).toBe(200);
    expect(crossCompLots.body).toEqual([]);
  });
});
