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
const StockLot = require('../models/StockLot');
const SerialUnit = require('../models/SerialUnit');
const Reservation = require('../models/Reservation');
const ProductionRun = require('../models/ProductionRun');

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

const generateToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '30d' });

describe('Milestone 1: Bill of Materials & Production Runs', () => {
  let adminA, restrictedWorkerA, adminB;
  let tokenAdminA, tokenRestrictedA, tokenAdminB;
  let companyA, companyB;
  let whRawA, whFgA, whOtherA;
  let rawWire, rawAdhesive, fgController;

  const authHeaders = (token, companyId) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(companyId),
  });

  const receiveStock = async ({ productId, warehouseId, quantity, unitCost, lotNumber, expiryDate, serialNumbers }) => {
    const createRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        type: 'RECEIPT',
        destinationWarehouse: warehouseId,
        items: [{
          product: productId,
          quantity,
          unitCost,
          ...(lotNumber ? { lotNumber, expiryDate } : {}),
          ...(serialNumbers ? { serialNumbers } : {}),
        }],
      });
    expect(createRes.status).toBe(201);

    const valRes = await request(app)
      .post(`/api/v1/inventory/operations/${createRes.body._id}/validate`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(valRes.status).toBe(200);
  };

  beforeEach(async () => {
    adminA = await User.create({ name: 'Factory Admin', email: 'factory@kf.com', password: 'Password123!', role: 'ADMIN' });
    restrictedWorkerA = await User.create({ name: 'Limited Worker', email: 'worker@kf.com', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Other Admin', email: 'other@kf.com', password: 'Password123!', role: 'ADMIN' });

    tokenAdminA = generateToken(adminA._id);
    tokenRestrictedA = generateToken(restrictedWorkerA._id);
    tokenAdminB = generateToken(adminB._id);

    companyA = await Company.create({ name: 'Karkhana Mfg', code: 'KM-01', createdBy: adminA._id, industryPreset: 'MANUFACTURING' });
    companyB = await Company.create({ name: 'Beta Mfg', code: 'BM-01', createdBy: adminB._id, industryPreset: 'MANUFACTURING' });

    whRawA = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Raw Stores', code: 'RAW-1' });
    whFgA = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Finished Goods Store', code: 'FG-1' });
    whOtherA = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Remote Annex', code: 'RM-1' });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({
      userId: restrictedWorkerA._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseIds: [whOtherA._id],
    });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    rawWire = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Copper Winding Wire',
      sku: 'RAW-WIRE-01',
      trackingMode: 'QUANTITY',
      unitOfMeasure: 'Meters',
      costPrice: 40,
      prices: [{ currency: 'INR', amount: 60 }],
    });

    rawAdhesive = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Thermal Epoxy Resin',
      sku: 'RAW-RESIN-01',
      trackingMode: 'LOT_BATCH',
      unitOfMeasure: 'Packs',
      costPrice: 100,
      prices: [{ currency: 'INR', amount: 150 }],
    });

    fgController = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Smart Motor Controller v2',
      sku: 'FG-CTRL-V2',
      trackingMode: 'SERIAL',
      unitOfMeasure: 'Units',
      costPrice: 0,
      prices: [{ currency: 'INR', amount: 2500 }],
    });
  });

  it('validates BOM creation rules, executes a mixed-tracked production run with wastage and FEFO/FIFO in one atomic transaction', async () => {
    // Reject self-referential finishedProduct component
    const selfBom = await request(app)
      .post('/api/v1/production/boms')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        name: 'Invalid Self BOM',
        finishedProduct: fgController._id,
        outputQuantity: 1,
        components: [{ product: fgController._id, quantityPerBatch: 1 }],
      });
    expect(selfBom.status).toBe(400);

    // Create valid BOM: 1 output unit = 10m wire (5% expected wastage) + 1 pack resin
    const bomRes = await request(app)
      .post('/api/v1/production/boms')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        code: 'BOM-CTRL-2',
        name: 'Motor Controller Assembly',
        finishedProduct: fgController._id,
        outputQuantity: 1,
        components: [
          { product: rawWire._id, quantityPerBatch: 10, expectedWastagePercent: 10 },
          { product: rawAdhesive._id, quantityPerBatch: 1, expectedWastagePercent: 0 },
        ],
      });
    expect(bomRes.status).toBe(201);
    const bomId = bomRes.body._id;

    // Seed raw materials: 100m Copper Wire @ ₹40; 2 lots of Resin (LOT-LATE received first @ ₹120, LOT-EARLY received second @ ₹100 -> FEFO must pick LOT-EARLY first!)
    await receiveStock({ productId: rawWire._id, warehouseId: whRawA._id, quantity: 100, unitCost: 40 });
    await receiveStock({
      productId: rawAdhesive._id,
      warehouseId: whRawA._id,
      quantity: 5,
      unitCost: 120,
      lotNumber: 'RESIN-LATE',
      expiryDate: '2028-12-31',
    });
    await receiveStock({
      productId: rawAdhesive._id,
      warehouseId: whRawA._id,
      quantity: 4,
      unitCost: 100,
      lotNumber: 'RESIN-EARLY',
      expiryDate: '2027-06-30',
    });

    // Create Draft Production Run for 2 units (consumes 20m wire + 2m wastage, consumes 2 resin packs via FEFO, receives 2 serial finished goods)
    const createRunRes = await request(app)
      .post('/api/v1/production/runs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        bom: bomId,
        rawMaterialWarehouse: whRawA._id,
        finishedGoodsWarehouse: whFgA._id,
        plannedOutputQuantity: 2,
        actualOutputQuantity: 2,
        finishedGoods: {
          serialNumbers: ['CTRL-SN-101', 'CTRL-SN-102'],
        },
        notes: 'Batch #1 Morning Shift',
      });

    expect(createRunRes.status).toBe(201);
    const runId = createRunRes.body._id;
    expect(createRunRes.body.status).toBe('DRAFT');

    // Execute Production Run + test concurrent double-execute protection
    const [execA, execB] = await Promise.all([
      request(app).post(`/api/v1/production/runs/${runId}/execute`).set(authHeaders(tokenAdminA, companyA._id)).send(),
      request(app).post(`/api/v1/production/runs/${runId}/execute`).set(authHeaders(tokenAdminA, companyA._id)).send(),
    ]);

    expect([execA.status, execB.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const okRes = execA.status === 200 ? execA.body : execB.body;

    expect(okRes.status).toBe('COMPLETED');
    // Total material cost = (20 + 2) * 40 + (2 * 120 FIFO!) = 880 + 240 = 1120 -> 560/unit!
    // Wait: let's verify FEFO picked RESIN-EARLY physically while FIFO consumed RESIN-LATE cost layer (received first @ ₹120)!
    expect(okRes.totalMaterialCost).toBe(1120);
    expect(okRes.finishedGoods.unitCost).toBe(560);
    expect(okRes.finishedGoods.totalCost).toBe(1120);
    expect(okRes.finishedGoods.serialNumbers).toEqual(['CTRL-SN-101', 'CTRL-SN-102']);

    // Verify raw stocks reduced accurately (100 - 20 - 2 = 78 wire; 9 - 2 = 7 resin)
    const wireStock = await Stock.findOne({ company: companyA._id, product: rawWire._id, warehouse: whRawA._id }).lean();
    const resinStock = await Stock.findOne({ company: companyA._id, product: rawAdhesive._id, warehouse: whRawA._id }).lean();
    const fgStock = await Stock.findOne({ company: companyA._id, product: fgController._id, warehouse: whFgA._id }).lean();

    expect(wireStock.quantity).toBe(78);
    expect(resinStock.quantity).toBe(7);
    expect(fgStock.quantity).toBe(2);

    // Physical picking: RESIN-EARLY dropped 4 -> 2, RESIN-LATE remained 5!
    const earlyLot = await StockLot.findOne({ company: companyA._id, product: rawAdhesive._id, lotNumber: 'RESIN-EARLY' }).lean();
    const lateLot = await StockLot.findOne({ company: companyA._id, product: rawAdhesive._id, lotNumber: 'RESIN-LATE' }).lean();
    expect(earlyLot.quantity).toBe(2);
    expect(lateLot.quantity).toBe(5);

    // Finished serial units exist in whFgA with PRODUCED history
    const producedSerials = await SerialUnit.find({
      company: companyA._id,
      product: fgController._id,
      status: 'IN_STOCK',
      currentWarehouse: whFgA._id,
    }).sort({ serialNumber: 1 }).lean();
    expect(producedSerials.map((s) => s.serialNumber)).toEqual(['CTRL-SN-101', 'CTRL-SN-102']);
    expect(producedSerials[0].history[0].action).toBe('PRODUCED');
    expect(producedSerials[0].unitCost).toBe(560);

    // Finished goods StockLayer recorded at derived FIFO cost (₹560)
    const fgLayer = await StockLayer.findOne({ company: companyA._id, product: fgController._id, warehouse: whFgA._id }).lean();
    expect(fgLayer.originalQuantity).toBe(2);
    expect(fgLayer.unitCost).toBe(560);

    // Verify immutable StockLedger has PRODUCTION_CONSUME, PRODUCTION_WASTAGE, and PRODUCTION_OUTPUT entries
    const ledgerRows = await StockLedger.find({ company: companyA._id, productionRun: runId }).lean();
    expect(ledgerRows).toHaveLength(4); // wire consume (-20), wire wastage (-2), resin consume (-2), fg output (+2)
    expect(ledgerRows.find((r) => r.operationType === 'PRODUCTION_WASTAGE').quantityChange).toBe(-2);
    expect(ledgerRows.find((r) => r.operationType === 'PRODUCTION_OUTPUT').quantityChange).toBe(2);

    // BOM cannot be deleted once linked to a run
    const delBom = await request(app)
      .delete(`/api/v1/production/boms/${bomId}`)
      .set(authHeaders(tokenAdminA, companyA._id));
    expect(delBom.status).toBe(400);
  });

  it('rolls back entire production run when required material is unavailable or reserved (no partial deductions)', async () => {
    const bomRes = await request(app)
      .post('/api/v1/production/boms')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        name: 'Atomic Check BOM',
        finishedProduct: fgController._id,
        outputQuantity: 1,
        components: [
          { product: rawWire._id, quantityPerBatch: 10, expectedWastagePercent: 20 },
          { product: rawAdhesive._id, quantityPerBatch: 3, expectedWastagePercent: 0 },
        ],
      });
    expect(bomRes.status).toBe(201);

    // Wire has 50 units on-hand, Resin has 5 units on-hand BUT 4 units are actively RESERVED (only 1 available!)
    await receiveStock({ productId: rawWire._id, warehouseId: whRawA._id, quantity: 50, unitCost: 40 });
    await receiveStock({
      productId: rawAdhesive._id,
      warehouseId: whRawA._id,
      quantity: 5,
      unitCost: 100,
      lotNumber: 'LOT-RSV-1',
      expiryDate: '2028-01-01',
    });

    await Reservation.create({
      company: companyA._id,
      owner: adminA._id,
      user: adminA._id,
      orderReference: 'SO-RSV-001',
      product: rawAdhesive._id,
      warehouse: whRawA._id,
      quantity: 4,
      status: 'ACTIVE',
    });
    await Stock.updateOne(
      { company: companyA._id, product: rawAdhesive._id, warehouse: whRawA._id },
      { $set: { reservedQuantity: 4 } }
    );

    const runRes = await request(app)
      .post('/api/v1/production/runs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        bom: bomRes.body._id,
        rawMaterialWarehouse: whRawA._id,
        finishedGoodsWarehouse: whFgA._id,
        plannedOutputQuantity: 1,
        actualOutputQuantity: 1,
        finishedGoods: { serialNumbers: ['FAIL-SN-1'] },
      });
    expect(runRes.status).toBe(201);
    const runId = runRes.body._id;

    // Executing must fail because Resin only has 1 available (5 on hand - 4 reserved < 3 needed)
    const execFail = await request(app)
      .post(`/api/v1/production/runs/${runId}/execute`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(execFail.status).toBe(400);
    expect(execFail.body.message).toMatch(/available stock/i);

    // Crucial atomicity checks: FIRST material (Wire) MUST NOT have been deducted or wasted!
    const wireAfterFail = await Stock.findOne({ company: companyA._id, product: rawWire._id, warehouse: whRawA._id }).lean();
    const resinAfterFail = await Stock.findOne({ company: companyA._id, product: rawAdhesive._id, warehouse: whRawA._id }).lean();
    const fgAfterFail = await Stock.findOne({ company: companyA._id, product: fgController._id, warehouse: whFgA._id }).lean();
    const runDocAfterFail = await ProductionRun.findById(runId).lean();
    const runLedgers = await StockLedger.find({ company: companyA._id, productionRun: runId }).lean();
    const failSerial = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'FAIL-SN-1' }).lean();

    expect(wireAfterFail.quantity).toBe(50);
    expect(resinAfterFail.quantity).toBe(5);
    expect(fgAfterFail).toBeNull();
    expect(runDocAfterFail.status).toBe('DRAFT');
    expect(runLedgers).toHaveLength(0);
    expect(failSerial).toBeNull();
  });

  it('enforces company and warehouse access control on BOMs and Production Runs', async () => {
    const bomRes = await request(app)
      .post('/api/v1/production/boms')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        name: 'Scoped BOM',
        finishedProduct: fgController._id,
        outputQuantity: 1,
        components: [{ product: rawWire._id, quantityPerBatch: 5 }],
      });
    expect(bomRes.status).toBe(201);

    const runRes = await request(app)
      .post('/api/v1/production/runs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        bom: bomRes.body._id,
        rawMaterialWarehouse: whRawA._id,
        finishedGoodsWarehouse: whFgA._id,
        plannedOutputQuantity: 1,
      });
    expect(runRes.status).toBe(201);

    // Restricted worker (only whOtherA) cannot view or execute whRawA/whFgA run
    const workerGet = await request(app)
      .get(`/api/v1/production/runs/${runRes.body._id}`)
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(workerGet.status).toBe(403);

    const workerList = await request(app)
      .get('/api/v1/production/runs')
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(workerList.status).toBe(200);
    expect(workerList.body).toHaveLength(0);

    // Company B gets 404 on Company A BOM & Production Run
    const crossGet = await request(app)
      .get(`/api/v1/production/runs/${runRes.body._id}`)
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(crossGet.status).toBe(404);
  });
});
