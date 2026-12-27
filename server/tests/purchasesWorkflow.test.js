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
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');

jest.setTimeout(120000);

beforeAll(async () => {
  await connectTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDB();
});

const signToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '7d' });

describe('Purchases Module Integration: Suppliers, Purchase Orders & Goods Receipts (Phase 13 Scenarios)', () => {
  let adminUser;
  let restrictedWorker;
  let otherCompanyAdmin;
  let companyA;
  let companyB;
  let whMain;
  let whBranch;
  let sidewallPaper;
  let bottomRoll;
  let tokenAdmin;
  let tokenWorker;
  let tokenOther;

  beforeEach(async () => {
    adminUser = await User.create({
      name: 'Procurement Admin',
      email: 'admin@purchases.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    restrictedWorker = await User.create({
      name: 'Branch Receiver',
      email: 'worker@purchases.test',
      password: 'Password123!',
      role: 'WORKER',
    });
    otherCompanyAdmin = await User.create({
      name: 'Other Admin',
      email: 'other@purchases.test',
      password: 'Password123!',
      role: 'ADMIN',
    });

    companyA = await Company.create({
      name: 'Karkhana Cup Mfg',
      code: 'KCM01',
      createdBy: adminUser._id,
    });
    companyB = await Company.create({
      name: 'Other Mills',
      code: 'OM01',
      createdBy: otherCompanyAdmin._id,
    });

    whMain = await Warehouse.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Main Raw Store',
      code: 'WH-MH-001',
    });
    whBranch = await Warehouse.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Branch Store',
      code: 'WH-MH-002',
    });

    await Membership.create({ userId: adminUser._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({
      userId: restrictedWorker._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseIds: [whBranch._id],
    });
    await Membership.create({ userId: otherCompanyAdmin._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    sidewallPaper = await Product.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Sidewall Paper',
      sku: 'SWP-100',
      unitOfMeasure: 'kg',
      costPrice: 129,
    });
    bottomRoll = await Product.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Bottom Roll',
      sku: 'BTR-050',
      unitOfMeasure: 'kg',
      costPrice: 100,
    });

    tokenAdmin = signToken(adminUser._id);
    tokenWorker = signToken(restrictedWorker._id);
    tokenOther = signToken(otherCompanyAdmin._id);
  });

  const auth = (token, cid = companyA._id) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(cid),
  });

  it('Executes Scenarios 1–5 cleanly: Quick Supplier -> PO (₹17,900) -> Partial Receipt (130kg / ₹15,320) -> Complete Receipt (150kg / ₹17,900) -> Direct Receipt (10kg / ₹1,000)', async () => {
    // SCENARIO 1: Quick Supplier Creation
    const supRes = await request(app)
      .post('/api/v1/suppliers')
      .set(auth(tokenAdmin))
      .send({ name: 'ABC Paper Industries', phone: '9876543210' })
      .expect(201);

    const supplierId = supRes.body._id;
    expect(supRes.body.code).toBe('SUP-0001');

    // Supplier creation must NOT add stock, ledger, or POs
    expect(await Stock.countDocuments({ company: companyA._id })).toBe(0);
    expect(await StockLedger.countDocuments({ company: companyA._id })).toBe(0);

    // Supplier appears on Suppliers listing
    const supList = await request(app)
      .get('/api/v1/suppliers?paginated=true')
      .set(auth(tokenAdmin))
      .expect(200);
    expect(supList.body.suppliers.some((s) => s._id === supplierId)).toBe(true);

    // SCENARIO 2: Purchase Order (100kg * 129 = 12,900 + 50kg * 100 = 5,000 => ₹17,900 pre-tax)
    const poCreate = await request(app)
      .post('/api/v1/purchase-orders')
      .set(auth(tokenAdmin))
      .send({
        supplier: supplierId,
        destinationWarehouse: whMain._id,
        items: [
          { product: sidewallPaper._id, orderedQuantity: 100, unitCost: 129 },
          { product: bottomRoll._id, orderedQuantity: 50, unitCost: 100 },
        ],
      })
      .expect(201);

    const poId = poCreate.body._id;
    const preTax = poCreate.body.items.reduce(
      (s, l) => s + l.orderedQuantity * l.unitCost,
      0
    );
    expect(preTax).toBe(17900);

    // PO creation must NOT increase physical stock
    expect(await Stock.countDocuments({ company: companyA._id })).toBe(0);

    // Approve PO so it appears in eligibleForReceipt=true
    await request(app)
      .put(`/api/v1/purchase-orders/${poId}/approve`)
      .set(auth(tokenAdmin))
      .expect(200);

    const eligiblePos = await request(app)
      .get('/api/v1/purchase-orders?eligibleForReceipt=true')
      .set(auth(tokenAdmin))
      .expect(200);
    expect(eligiblePos.body.some((p) => p._id === poId)).toBe(true);

    // SCENARIO 3: Partial Goods Receipt (80kg Sidewall @129 = 10,320 + 50kg Bottom Roll @100 = 5,000 => 130kg, ₹15,320)
    const partialRes = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(auth(tokenAdmin))
      .send({
        idempotencyKey: 'grn-partial-1',
        supplierReference: 'CH-101',
        items: [
          { product: sidewallPaper._id, quantity: 80, unitCost: 129 },
          { product: bottomRoll._id, quantity: 50, unitCost: 100 },
        ],
      })
      .expect(201);

    expect(partialRes.body.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');
    expect(partialRes.body.purchaseOrder.summary.totalReceived).toBe(130);
    expect(partialRes.body.purchaseOrder.summary.totalOutstanding).toBe(20);

    const supSummaryPartial = await request(app)
      .get(`/api/v1/suppliers/${supplierId}/summary`)
      .set(auth(tokenAdmin))
      .expect(200);
    expect(supSummaryPartial.body.totalOrderedValue).toBe(17900);
    expect(supSummaryPartial.body.totalReceivedValue).toBe(15320);

    // SCENARIO 4: Complete Goods Receipt (remaining 20kg Sidewall -> 150kg total, ₹17,900 total, COMPLETED)
    const completeRes = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(auth(tokenAdmin))
      .send({
        idempotencyKey: 'grn-complete-2',
        supplierReference: 'CH-102',
        items: [{ product: sidewallPaper._id, quantity: 20, unitCost: 129 }],
      })
      .expect(201);

    expect(completeRes.body.purchaseOrder.status).toBe('COMPLETED');
    expect(completeRes.body.purchaseOrder.summary.totalReceived).toBe(150);
    expect(completeRes.body.purchaseOrder.summary.totalOutstanding).toBe(0);

    // Check FIFO layers + Stock + StockLedger totals (100kg Sidewall = ₹12,900, 50kg Bottom Roll = ₹5,000)
    const swStock = await Stock.findOne({ company: companyA._id, product: sidewallPaper._id, warehouse: whMain._id });
    const brStock = await Stock.findOne({ company: companyA._id, product: bottomRoll._id, warehouse: whMain._id });
    expect(swStock.quantity).toBe(100);
    expect(brStock.quantity).toBe(50);

    const layers = await StockLayer.find({ company: companyA._id, warehouse: whMain._id });
    const totalPoValuation = layers.reduce((s, l) => s + l.remainingQuantity * l.unitCost, 0);
    expect(totalPoValuation).toBe(17900);

    // Completed PO is no longer in eligibleForReceipt list
    const eligibleAfterComplete = await request(app)
      .get('/api/v1/purchase-orders?eligibleForReceipt=true')
      .set(auth(tokenAdmin))
      .expect(200);
    expect(eligibleAfterComplete.body.some((p) => p._id === poId)).toBe(false);

    // Receipt listing shows PO receipts clearly separated from direct receipts
    const receiptListRes = await request(app)
      .get('/api/v1/inventory/operations?type=RECEIPT&receiptType=PO')
      .set(auth(tokenAdmin))
      .expect(200);
    expect(receiptListRes.body).toHaveLength(2);
    expect(receiptListRes.body[0].receiptNumber).toMatch(/^GRN-/);

    // Validated receipt CANNOT be edited (409)
    await request(app)
      .put(`/api/v1/inventory/operations/${receiptListRes.body[0]._id}`)
      .set(auth(tokenAdmin))
      .send({ notes: 'Illegal tamper on validated receipt' })
      .expect(409);

    // SCENARIO 5: Direct Goods Receipt (10kg Bottom Roll @ ₹100 = ₹1,000, NO PO created)
    const directDraft = await request(app)
      .post('/api/v1/inventory/operations')
      .set(auth(tokenAdmin))
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whMain._id,
        supplier: supplierId,
        supplierReference: 'CASH-BILL-99',
        notes: 'Emergency local purchase',
        items: [{ product: bottomRoll._id, quantity: 10, unitCost: 100 }],
      })
      .expect(201);

    // Draft receipt does NOT change stock yet (still 50)
    expect((await Stock.findOne({ product: bottomRoll._id, warehouse: whMain._id })).quantity).toBe(50);

    // Eligible draft can be edited cleanly
    await request(app)
      .put(`/api/v1/inventory/operations/${directDraft.body._id}`)
      .set(auth(tokenAdmin))
      .send({ supplierReference: 'CASH-BILL-100' })
      .expect(200);

    // Validate Direct Receipt
    await request(app)
      .post(`/api/v1/inventory/operations/${directDraft.body._id}/validate`)
      .set(auth(tokenAdmin))
      .expect(200);

    const brStockAfterDirect = await Stock.findOne({ product: bottomRoll._id, warehouse: whMain._id });
    expect(brStockAfterDirect.quantity).toBe(60); // 50 + 10 = 60

    const allLayers = await StockLayer.find({ company: companyA._id, warehouse: whMain._id });
    const finalValuation = allLayers.reduce((s, l) => s + l.remainingQuantity * l.unitCost, 0);
    expect(finalValuation).toBe(18900); // 17,900 + 1,000

    // No extra PO was created for direct receipt (still 1 PO)
    expect(await PurchaseOrder.countDocuments({ company: companyA._id })).toBe(1);

    const directFilterList = await request(app)
      .get('/api/v1/inventory/operations?type=RECEIPT&receiptType=DIRECT')
      .set(auth(tokenAdmin))
      .expect(200);
    expect(directFilterList.body).toHaveLength(1);
    expect(directFilterList.body[0].supplierReference).toBe('CASH-BILL-100');
  });

  it('Executes Scenario 6: Duplicate receipt validation, concurrent over-receiving, rollback, and access guards', async () => {
    const sup = await request(app)
      .post('/api/v1/suppliers')
      .set(auth(tokenAdmin))
      .send({ name: 'Guard Supplier', code: 'GRD-01' })
      .expect(201);

    // Archived supplier blocked from new PO
    await request(app)
      .patch(`/api/v1/suppliers/${sup.body._id}/archive`)
      .set(auth(tokenAdmin))
      .expect(200);

    await request(app)
      .post('/api/v1/purchase-orders')
      .set(auth(tokenAdmin))
      .send({
        supplier: sup.body._id,
        destinationWarehouse: whMain._id,
        items: [{ product: sidewallPaper._id, orderedQuantity: 10, unitCost: 100 }],
      })
      .expect(400);

    // Restore -> Activate
    await request(app).patch(`/api/v1/suppliers/${sup.body._id}/restore`).set(auth(tokenAdmin)).expect(200);
    await request(app).patch(`/api/v1/suppliers/${sup.body._id}/status`).set(auth(tokenAdmin)).send({ status: 'ACTIVE' }).expect(200);

    const po = await request(app)
      .post('/api/v1/purchase-orders')
      .set(auth(tokenAdmin))
      .send({
        supplier: sup.body._id,
        destinationWarehouse: whMain._id,
        items: [{ product: sidewallPaper._id, orderedQuantity: 10, unitCost: 100 }],
      })
      .expect(201);
    await request(app).put(`/api/v1/purchase-orders/${po.body._id}/approve`).set(auth(tokenAdmin)).expect(200);

    // Restricted worker cannot receive at whMain (only permitted for whBranch)
    await request(app)
      .post(`/api/v1/purchase-orders/${po.body._id}/receive`)
      .set(auth(tokenWorker))
      .send({ items: [{ product: sidewallPaper._id, quantity: 5, unitCost: 100 }] })
      .expect(403);

    // Cross-company isolation: companyB cannot see or receive companyA PO
    await request(app)
      .post(`/api/v1/purchase-orders/${po.body._id}/receive`)
      .set(auth(tokenOther, companyB._id))
      .send({ items: [{ product: sidewallPaper._id, quantity: 5, unitCost: 100 }] })
      .expect(404);

    // Over-receiving rejected before mutation
    await request(app)
      .post(`/api/v1/purchase-orders/${po.body._id}/receive`)
      .set(auth(tokenAdmin))
      .send({ items: [{ product: sidewallPaper._id, quantity: 15, unitCost: 100 }] })
      .expect(409);

    // Concurrent two requests each trying to receive 8 against 10 ordered -> only ONE succeeds, second rolls back/blocks
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/purchase-orders/${po.body._id}/receive`)
        .set(auth(tokenAdmin))
        .send({ items: [{ product: sidewallPaper._id, quantity: 8, unitCost: 100 }] }),
      request(app)
        .post(`/api/v1/purchase-orders/${po.body._id}/receive`)
        .set(auth(tokenAdmin))
        .send({ items: [{ product: sidewallPaper._id, quantity: 8, unitCost: 100 }] }),
    ]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);

    const stockAfterConcurrent = await Stock.findOne({ company: companyA._id, product: sidewallPaper._id, warehouse: whMain._id });
    expect(stockAfterConcurrent.quantity).toBe(8);

    // Duplicate draft validation via idempotency/state guard
    const draftOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set(auth(tokenAdmin))
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whMain._id,
        items: [{ product: bottomRoll._id, quantity: 5, unitCost: 100 }],
      })
      .expect(201);

    const [v1, v2] = await Promise.all([
      request(app).post(`/api/v1/inventory/operations/${draftOp.body._id}/validate`).set(auth(tokenAdmin)),
      request(app).post(`/api/v1/inventory/operations/${draftOp.body._id}/validate`).set(auth(tokenAdmin)),
    ]);
    expect([v1.status, v2.status].sort((a, b) => a - b)).toEqual([200, 400]);
    expect((await Stock.findOne({ product: bottomRoll._id, warehouse: whMain._id })).quantity).toBe(5);
  });
});
