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
const ServiceJob = require('../models/ServiceJob');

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

describe('Milestone 2: Service & Repair Jobs', () => {
  let adminA, restrictedWorkerA, adminB;
  let tokenAdminA, tokenRestrictedA, tokenAdminB;
  let companyA, companyB;
  let whMainA, whAnnexA;
  let partBearings, partBoardSerial, partGreaseLot;

  const authHeaders = (token, companyId) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(companyId),
  });

  const seedWarehouseStock = async ({ productId, warehouseId, quantity, unitCost, lotNumber, expiryDate, serialNumbers }) => {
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
    adminA = await User.create({ name: 'Workshop Admin', email: 'workshop@kf.com', password: 'Password123!', role: 'ADMIN' });
    restrictedWorkerA = await User.create({ name: 'Annex Worker', email: 'annex@kf.com', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Other Admin', email: 'other@kf.com', password: 'Password123!', role: 'ADMIN' });

    tokenAdminA = generateToken(adminA._id);
    tokenRestrictedA = generateToken(restrictedWorkerA._id);
    tokenAdminB = generateToken(adminB._id);

    companyA = await Company.create({ name: 'Karkhana Service Hub', code: 'KSH-1', createdBy: adminA._id, industryPreset: 'SERVICE_REPAIR' });
    companyB = await Company.create({ name: 'Other Service Co', code: 'OSC-1', createdBy: adminB._id, industryPreset: 'SERVICE_REPAIR' });

    whMainA = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Main Service Bay', code: 'SRV-MAIN' });
    whAnnexA = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Annex Store', code: 'SRV-ANX' });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({
      userId: restrictedWorkerA._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseIds: [whAnnexA._id],
    });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    partBearings = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Spindle Ball Bearing',
      sku: 'PRT-BRG-01',
      trackingMode: 'QUANTITY',
      costPrice: 150,
      prices: [{ currency: 'INR', amount: 250 }],
    });

    partBoardSerial = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Control PCB Module',
      sku: 'PRT-PCB-01',
      trackingMode: 'SERIAL',
      costPrice: 800,
      prices: [{ currency: 'INR', amount: 1200 }],
    });

    partGreaseLot = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'High-Temp Bearing Grease',
      sku: 'PRT-GRS-01',
      trackingMode: 'LOT_BATCH',
      costPrice: 90,
      prices: [{ currency: 'INR', amount: 140 }],
    });
  });

  it('supports issuing tracked parts to a technician, recording used parts, and returning unused parts atomically', async () => {
    await seedWarehouseStock({ productId: partBearings._id, warehouseId: whMainA._id, quantity: 5, unitCost: 150 });
    await seedWarehouseStock({
      productId: partBoardSerial._id,
      warehouseId: whMainA._id,
      quantity: 2,
      unitCost: 800,
      serialNumbers: ['PCB-01', 'PCB-02'],
    });
    await seedWarehouseStock({
      productId: partGreaseLot._id,
      warehouseId: whMainA._id,
      quantity: 3,
      unitCost: 90,
      lotNumber: 'GRS-LOT-1',
      expiryDate: '2028-05-01',
    });

    // 1. Create Repair Job
    const createJob = await request(app)
      .post('/api/v1/service-jobs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        title: 'CNC Spindle Overhaul #42',
        customerName: 'Apex Precision Works',
        assetInfo: 'VMC-850 Spindle',
        warehouse: whMainA._id,
        technicianName: 'Raju Verma',
        technicianPhone: '9876543210',
      });
    expect(createJob.status).toBe(201);
    const jobId = createJob.body._id;
    expect(createJob.body.status).toBe('OPEN');

    // 2. Issue parts to technician: 5 bearings, 2 serial boards, 2 grease tubes
    const issueRes = await request(app)
      .post(`/api/v1/service-jobs/${jobId}/issue`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [
          { product: partBearings._id, quantity: 5 },
          { product: partBoardSerial._id, quantity: 2, serialNumbers: ['PCB-01', 'PCB-02'] },
          { product: partGreaseLot._id, quantity: 2 },
        ],
      });
    expect(issueRes.status).toBe(200);
    expect(issueRes.body.status).toBe('PARTS_ISSUED');

    // Check warehouse stocks after issue: bearings 0, boards 0, grease 1
    expect((await Stock.findOne({ company: companyA._id, product: partBearings._id, warehouse: whMainA._id }).lean()).quantity).toBe(0);
    expect((await Stock.findOne({ company: companyA._id, product: partBoardSerial._id, warehouse: whMainA._id }).lean()).quantity).toBe(0);
    expect((await Stock.findOne({ company: companyA._id, product: partGreaseLot._id, warehouse: whMainA._id }).lean()).quantity).toBe(1);

    // Check serial statuses are now ISSUED to this job
    const issuedPcb1 = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'PCB-01' }).lean();
    expect(issuedPcb1.status).toBe('ISSUED');
    expect(String(issuedPcb1.issuedToServiceJob)).toBe(String(jobId));

    // 3. Technician records parts used: 3 bearings, PCB-01 (1 board), 1 grease tube
    const usageRes = await request(app)
      .post(`/api/v1/service-jobs/${jobId}/record-usage`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [
          { product: partBearings._id, quantity: 3 },
          { product: partBoardSerial._id, quantity: 1, serialNumbers: ['PCB-01'] },
          { product: partGreaseLot._id, quantity: 1 },
        ],
      });
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.status).toBe('IN_PROGRESS');

    const pcb1Used = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'PCB-01' }).lean();
    expect(pcb1Used.status).toBe('CONSUMED');
    expect(pcb1Used.history.some((h) => h.action === 'USED_IN_SERVICE')).toBe(true);

    // Attempting to complete job while 2 bearings, PCB-02, and 1 grease are still unreturned must fail cleanly
    const earlyComplete = await request(app)
      .put(`/api/v1/service-jobs/${jobId}/complete`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(earlyComplete.status).toBe(400);

    // Trying to over-use more than held (3 bearings when only 2 left held) must fail
    const overUse = await request(app)
      .post(`/api/v1/service-jobs/${jobId}/record-usage`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ items: [{ product: partBearings._id, quantity: 3 }] });
    expect(overUse.status).toBe(400);

    // 4. Technician returns unused parts (2 bearings, PCB-02, 1 grease tube) and completes job
    const returnRes = await request(app)
      .post(`/api/v1/service-jobs/${jobId}/return`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        markCompleted: true,
        items: [
          { product: partBearings._id, quantity: 2 },
          { product: partBoardSerial._id, quantity: 1, serialNumbers: ['PCB-02'] },
          { product: partGreaseLot._id, quantity: 1 },
        ],
      });
    expect(returnRes.status).toBe(200);
    expect(returnRes.body.status).toBe('COMPLETED');
    expect(returnRes.body.parts.every((p) => p.unreconciledQuantity === 0)).toBe(true);

    // Warehouse stock restored accurately: 2 bearings, 1 board (PCB-02), 2 grease tubes (1 untouched + 1 returned)
    expect((await Stock.findOne({ company: companyA._id, product: partBearings._id, warehouse: whMainA._id }).lean()).quantity).toBe(2);
    expect((await Stock.findOne({ company: companyA._id, product: partBoardSerial._id, warehouse: whMainA._id }).lean()).quantity).toBe(1);
    expect((await Stock.findOne({ company: companyA._id, product: partGreaseLot._id, warehouse: whMainA._id }).lean()).quantity).toBe(2);

    // Returned PCB-02 is IN_STOCK again at whMainA with complete lifecycle history; Grease lot restored to 2
    const pcb2Returned = await SerialUnit.findOne({ company: companyA._id, serialNumber: 'PCB-02' }).lean();
    expect(pcb2Returned.status).toBe('IN_STOCK');
    expect(String(pcb2Returned.currentWarehouse)).toBe(String(whMainA._id));
    expect(pcb2Returned.history.map((h) => h.action)).toEqual([
      'RECEIVED',
      'ISSUED_TO_TECHNICIAN',
      'RETURNED_FROM_SERVICE',
    ]);

    const greaseLot = await StockLot.findOne({ company: companyA._id, product: partGreaseLot._id, lotNumber: 'GRS-LOT-1' }).lean();
    expect(greaseLot.quantity).toBe(2);

    // Verify FIFO restoration & StockLedger audit trail
    const ledgerRows = await StockLedger.find({ company: companyA._id, serviceJob: jobId }).lean();
    expect(ledgerRows.filter((r) => r.operationType === 'SERVICE_ISSUE')).toHaveLength(3);
    expect(ledgerRows.filter((r) => r.operationType === 'SERVICE_RETURN')).toHaveLength(3);
  });

  it('rolls back part issue atomically when required material is unavailable or reserved', async () => {
    await seedWarehouseStock({ productId: partBearings._id, warehouseId: whMainA._id, quantity: 5, unitCost: 150 });
    await seedWarehouseStock({
      productId: partGreaseLot._id,
      warehouseId: whMainA._id,
      quantity: 3,
      unitCost: 90,
      lotNumber: 'GRS-RSV-1',
      expiryDate: '2028-05-01',
    });

    // Reserve 2 of 3 grease tubes (so only 1 is available!)
    await Reservation.create({
      company: companyA._id,
      owner: adminA._id,
      user: adminA._id,
      orderReference: 'SO-RSV-SRV1',
      product: partGreaseLot._id,
      warehouse: whMainA._id,
      quantity: 2,
      status: 'ACTIVE',
    });
    await Stock.updateOne(
      { company: companyA._id, product: partGreaseLot._id, warehouse: whMainA._id },
      { $set: { reservedQuantity: 2 } }
    );

    const jobRes = await request(app)
      .post('/api/v1/service-jobs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        title: 'Compressor Valve Repair',
        warehouse: whMainA._id,
        technicianName: 'Anil Sharma',
      });
    const jobId = jobRes.body._id;

    // Issue 5 bearings (available) + 2 grease tubes (blocked by ATP: only 1 available)
    const issueFail = await request(app)
      .post(`/api/v1/service-jobs/${jobId}/issue`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [
          { product: partBearings._id, quantity: 5 },
          { product: partGreaseLot._id, quantity: 2 },
        ],
      });
    expect(issueFail.status).toBe(400);
    expect(issueFail.body.message).toMatch(/available stock/i);

    // Crucial atomicity check: Bearings MUST STILL be 5 (no partial issue!) and job stays OPEN
    const bearingsAfter = await Stock.findOne({ company: companyA._id, product: partBearings._id, warehouse: whMainA._id }).lean();
    const greaseAfter = await Stock.findOne({ company: companyA._id, product: partGreaseLot._id, warehouse: whMainA._id }).lean();
    const jobAfter = await ServiceJob.findById(jobId).lean();
    const jobLedgers = await StockLedger.find({ company: companyA._id, serviceJob: jobId }).lean();

    expect(bearingsAfter.quantity).toBe(5);
    expect(greaseAfter.quantity).toBe(3);
    expect(jobAfter.status).toBe('OPEN');
    expect(jobAfter.parts).toHaveLength(0);
    expect(jobLedgers).toHaveLength(0);
  });

  it('enforces company isolation and warehouse permissions on Service Jobs', async () => {
    const jobRes = await request(app)
      .post('/api/v1/service-jobs')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        title: 'Main Bay Motor Inspection',
        warehouse: whMainA._id,
        technicianName: 'Sandeep',
      });
    expect(jobRes.status).toBe(201);

    // Restricted worker (whAnnexA only) gets 403 on whMainA service job and sees 0 jobs
    const workerGet = await request(app)
      .get(`/api/v1/service-jobs/${jobRes.body._id}`)
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(workerGet.status).toBe(403);

    const workerList = await request(app)
      .get('/api/v1/service-jobs')
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(workerList.status).toBe(200);
    expect(workerList.body).toHaveLength(0);

    // Company B gets 404
    const crossGet = await request(app)
      .get(`/api/v1/service-jobs/${jobRes.body._id}`)
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(crossGet.status).toBe(404);
  });
});
