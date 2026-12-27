const mongoose = require('mongoose');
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
const StockLedger = require('../models/StockLedger');
const ProductionRun = require('../models/ProductionRun');
const ServiceJob = require('../models/ServiceJob');
const Reservation = require('../models/Reservation');
const {
  inspectReservationsReport,
  executeReservationMigration,
} = require('../scripts/reconcileAndReleaseReservations');
const {
  generateServiceJobReconciliationReport,
} = require('../scripts/reconcileServiceJobs');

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

const signToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '7d' });

describe('Scope Cleanup, Legacy Compatibility & Reconciliation Migration', () => {
  let admin, token, company, wh1, wh2, prod;

  beforeEach(async () => {
    admin = await User.create({
      name: 'Scope Admin',
      email: 'scope-admin@karkhanaflow.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    company = await Company.create({
      name: 'Karkhana Traders',
      code: 'KHT',
      createdBy: admin._id,
    });
    await Membership.create({
      userId: admin._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
    });
    wh1 = await Warehouse.create({
      company: company._id,
      owner: admin._id,
      name: 'Main Depot',
      code: 'WH-MH-001',
    });
    wh2 = await Warehouse.create({
      company: company._id,
      owner: admin._id,
      name: 'Secondary Depot',
      code: 'WH-MH-002',
    });
    prod = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Industrial Bolt Box',
      sku: 'BOLT-100',
      price: 250,
      costPrice: 150,
      trackingMode: 'QUANTITY',
    });
    token = signToken(admin._id);
  });

  const authHeaders = () => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': company._id.toString(),
  });

  it('1. Rejects removed production, BOM, service job, reservation, planning, intelligence, and forecast APIs with 404', async () => {
    const getRoutes = [
      '/api/v1/production',
      '/api/v1/production/boms',
      '/api/v1/service-jobs',
      '/api/v1/reservations',
      '/api/v1/planning/overview',
      '/api/v1/intelligence/overview',
      '/api/v1/inventory/forecast',
    ];
    for (const r of getRoutes) {
      const res = await request(app).get(r).set(authHeaders());
      expect(res.status).toBe(404);
    }

    const postRoutes = [
      '/api/v1/production',
      '/api/v1/production/boms',
      '/api/v1/service-jobs',
      '/api/v1/reservations',
      '/api/v1/planning/simulate',
    ];
    for (const r of postRoutes) {
      const res = await request(app).post(r).set(authHeaders()).send({});
      expect(res.status).toBe(404);
    }
  });

  it('2. Preserves historical PRODUCTION_* and SERVICE_* StockLedger records in read-only ledger API', async () => {
    const histRun = await ProductionRun.create({
      company: company._id,
      owner: admin._id,
      bom: new mongoose.Types.ObjectId(),
      runNumber: 'PR-2026-0001',
      finishedProduct: prod._id,
      rawMaterialWarehouse: wh1._id,
      finishedGoodsWarehouse: wh1._id,
      plannedOutputQuantity: 10,
      actualOutputQuantity: 10,
      status: 'COMPLETED',
      createdBy: admin._id,
    });

    const histJob = await ServiceJob.create({
      company: company._id,
      owner: admin._id,
      jobNumber: 'SJ-2026-0001',
      title: 'Compressor Valve Repair',
      warehouse: wh1._id,
      technician: { name: 'Ramesh', phone: '9876543210' },
      status: 'COMPLETED',
      createdBy: admin._id,
    });

    await StockLedger.create([
      {
        company: company._id,
        owner: admin._id,
        operationType: 'PRODUCTION_CONSUME',
        productionRun: histRun._id,
        product: prod._id,
        warehouse: wh1._id,
        quantityChange: -10,
        previousQuantity: 50,
        newQuantity: 40,
        user: admin._id,
      },
      {
        company: company._id,
        owner: admin._id,
        operationType: 'SERVICE_ISSUE',
        serviceJob: histJob._id,
        product: prod._id,
        warehouse: wh1._id,
        quantityChange: -2,
        previousQuantity: 40,
        newQuantity: 38,
        user: admin._id,
      },
    ]);

    const res = await request(app)
      .get('/api/v1/inventory/ledger')
      .set(authHeaders())
      .expect(200);

    expect(res.body).toHaveLength(2);
    const prodEntry = res.body.find((e) => e.operationType === 'PRODUCTION_CONSUME');
    const svcEntry = res.body.find((e) => e.operationType === 'SERVICE_ISSUE');
    expect(prodEntry.productionRun?.runNumber).toBe('PR-2026-0001');
    expect(svcEntry.serviceJob?.jobNumber).toBe('SJ-2026-0001');
  });

  it('3. Reconciles legacy reservations safely: dry-run makes no writes, preserves active holds, and leaves physical stock untouched', async () => {
    await Stock.create({
      company: company._id,
      owner: admin._id,
      product: prod._id,
      warehouse: wh1._id,
      quantity: 30,
      reservedQuantity: 15,
    });

    // Expired reservation (expiresAt in the past), active commitment, and orphan Stock delta
    const expiredDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await Reservation.collection.insertOne({
      company: company._id,
      owner: admin._id,
      product: prod._id,
      warehouse: wh1._id,
      quantity: 5,
      orderReference: 'OLD-EXP-1',
      status: 'ACTIVE',
      expiresAt: expiredDate,
      user: admin._id,
      createdAt: expiredDate,
      updatedAt: expiredDate,
    });
    const activeRes = await Reservation.create({
      company: company._id,
      owner: admin._id,
      product: prod._id,
      warehouse: wh1._id,
      quantity: 6,
      orderReference: 'ACTIVE-RES-1',
      status: 'ACTIVE',
      user: admin._id,
    });

    const dryRun = await executeReservationMigration({
      companyId: company._id,
      apply: false,
    });
    expect(dryRun.mode).toBe('DRY_RUN');
    expect(dryRun.appliedChanges).toBe(false);
    expect(dryRun.beforeReport.summary.expiredActiveCount).toBe(1);
    expect(dryRun.beforeReport.summary.activeReservationsCount).toBe(2);

    // Still untouched in DB
    const stockBefore = await Stock.findOne({ company: company._id, product: prod._id, warehouse: wh1._id });
    expect(stockBefore.quantity).toBe(30);
    expect(stockBefore.reservedQuantity).toBe(15);

    // Apply without forceReleaseActive: expires OLD-EXP-1, preserves ACTIVE-RES-1 (6 units), clears orphan delta (15 -> 6)
    const applyRun = await executeReservationMigration({
      companyId: company._id,
      apply: true,
      forceReleaseActive: false,
    });
    expect(applyRun.mode).toBe('APPLIED');
    expect(applyRun.appliedChanges).toBe(true);
    expect(applyRun.afterReport.summary.activeReservationsCount).toBe(1);

    const preserved = await Reservation.findById(activeRes._id);
    expect(preserved.status).toBe('ACTIVE');

    const stockAfter = await Stock.findOne({ company: company._id, product: prod._id, warehouse: wh1._id });
    expect(stockAfter.quantity).toBe(30); // physical stock untouched!
    expect(stockAfter.reservedQuantity).toBe(6);

    // Idempotent second run changes nothing
    const secondRun = await executeReservationMigration({
      companyId: company._id,
      apply: true,
      forceReleaseActive: false,
    });
    expect(secondRun.appliedChanges).toBe(false);
    expect(secondRun.auditLog).toHaveLength(0);
  });

  it('4. Produces read-only reconciliation report for unresolved legacy ServiceJobs without altering stock', async () => {
    await ServiceJob.create({
      company: company._id,
      owner: admin._id,
      jobNumber: 'SJ-OPEN-99',
      title: 'Pending Field Replacement',
      warehouse: wh1._id,
      technician: { name: 'Suresh', phone: '9876543210' },
      status: 'PARTS_ISSUED',
      parts: [{ product: prod._id, issuedQuantity: 4, usedQuantity: 1, returnedQuantity: 1 }],
      createdBy: admin._id,
    });

    const report = await generateServiceJobReconciliationReport({ companyId: company._id });
    expect(report.readOnly).toBe(true);
    expect(report.summary.unresolvedJobsCount).toBe(1);
    expect(report.unresolvedJobs[0].jobNumber).toBe('SJ-OPEN-99');
    expect(report.unresolvedJobs[0].totalOutstandingUnits).toBe(2);
    expect(report.unresolvedJobs[0].partsWithOutstandingStock[0].outstandingQuantity).toBe(2);
  });

  it('5. Enforces exact stock math across receipt, delivery, transfer, audit count & no negative stock', async () => {
    // Receive 100
    const rcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders())
      .send({ type: 'RECEIPT', destinationWarehouse: wh1._id, items: [{ product: prod._id, quantity: 100, unitCost: 150 }] })
      .expect(201);
    await request(app).post(`/api/v1/inventory/operations/${rcpt.body._id}/validate`).set(authHeaders()).expect(200);

    // Purchase Receive +50
    const rcpt2 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders())
      .send({ type: 'RECEIPT', destinationWarehouse: wh1._id, items: [{ product: prod._id, quantity: 50, unitCost: 150 }] })
      .expect(201);
    await request(app).post(`/api/v1/inventory/operations/${rcpt2.body._id}/validate`).set(authHeaders()).expect(200);

    // Deliver -20
    const del = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders())
      .send({ type: 'DELIVERY', sourceWarehouse: wh1._id, items: [{ product: prod._id, quantity: 20 }] })
      .expect(201);
    await request(app).post(`/api/v1/inventory/operations/${del.body._id}/validate`).set(authHeaders()).expect(200);

    // Transfer -10 to WH2
    const tr = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders())
      .send({ type: 'TRANSFER', sourceWarehouse: wh1._id, destinationWarehouse: wh2._id, items: [{ product: prod._id, quantity: 10 }] })
      .expect(201);
    await request(app).post(`/api/v1/inventory/operations/${tr.body._id}/validate`).set(authHeaders()).expect(200);

    // Physical Stock Count variance -5 (from 120 down to 115)
    const countDoc = await request(app)
      .post('/api/v1/audits')
      .set(authHeaders())
      .send({ warehouse: wh1._id, productIds: [prod._id] })
      .expect(201);
    const itemId = countDoc.body.items[0]._id;
    await request(app)
      .put(`/api/v1/audits/${countDoc.body._id}/count`)
      .set(authHeaders())
      .send({ items: [{ _id: itemId, countedQuantity: 115 }] })
      .expect(200);
    await request(app)
      .post(`/api/v1/audits/${countDoc.body._id}/submit`)
      .set(authHeaders())
      .expect(200);
    await request(app)
      .post(`/api/v1/audits/${countDoc.body._id}/approve`)
      .set(authHeaders())
      .send({
        reasons: {
          [itemId]: { reason: 'Shrinkage', explanation: 'Physical stock count difference of -5 units' },
        },
        overrideSeparationOfDuties: true,
      })
      .expect(200);

    const s1 = await Stock.findOne({ company: company._id, product: prod._id, warehouse: wh1._id }).lean();
    const s2 = await Stock.findOne({ company: company._id, product: prod._id, warehouse: wh2._id }).lean();
    expect(s1.quantity).toBe(115);
    expect(s2.quantity).toBe(10);

    // Attempting to deliver 120 when only 115 exists fails and leaves 115 intact
    const overDel = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders())
      .send({ type: 'DELIVERY', sourceWarehouse: wh1._id, items: [{ product: prod._id, quantity: 120 }] })
      .expect(201);
    await request(app)
      .post(`/api/v1/inventory/operations/${overDel.body._id}/validate`)
      .set(authHeaders())
      .expect(400);

    const s1AfterFail = await Stock.findOne({ company: company._id, product: prod._id, warehouse: wh1._id }).lean();
    expect(s1AfterFail.quantity).toBe(115);

    // Inspect clean reservation report confirms 0 unresolved items in fresh company
    const emptyReport = await inspectReservationsReport({ companyId: company._id });
    expect(emptyReport.summary.totalReservationsScanned).toBe(0);
  });
});
