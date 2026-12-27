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
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const { runSupplierMigration } = require('../scripts/migrateSuppliers');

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

const signToken = (userId) => jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: '7d' });

describe('Enterprise Supplier Management & Phase 14 E2E Procurement Workflow', () => {
  let adminUser;
  let managerUser;
  let workerWh1;
  let otherAdmin;
  let companyA;
  let companyB;
  let wh1;
  let wh2;
  let paperProd;
  let tokenAdmin;
  let tokenManager;
  let tokenWorkerWh1;
  let tokenOtherAdmin;

  beforeEach(async () => {
    adminUser = await User.create({
      name: 'Rajiv Admin',
      email: 'rajiv@karkhanaflow.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    managerUser = await User.create({
      name: 'Priya Manager',
      email: 'priya@karkhanaflow.test',
      password: 'Password123!',
      role: 'MANAGER',
    });
    workerWh1 = await User.create({
      name: 'Amit Worker',
      email: 'amit@karkhanaflow.test',
      password: 'Password123!',
      role: 'WORKER',
    });
    otherAdmin = await User.create({
      name: 'Vikram Beta',
      email: 'vikram@beta.test',
      password: 'Password123!',
      role: 'ADMIN',
    });

    companyA = await Company.create({
      name: 'Karkhana Mills',
      code: 'KM01',
      createdBy: adminUser._id,
    });
    companyB = await Company.create({
      name: 'Beta Corp',
      code: 'BC01',
      createdBy: otherAdmin._id,
    });

    wh1 = await Warehouse.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Pune Store',
      code: 'WH-MH-001',
    });
    wh2 = await Warehouse.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Nashik Annex',
      code: 'WH-MH-002',
    });

    await Membership.create({ userId: adminUser._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({ userId: managerUser._id, companyId: companyA._id, role: 'MANAGER', status: 'ACTIVE' });
    await Membership.create({
      userId: workerWh1._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseIds: [wh1._id],
    });
    await Membership.create({ userId: otherAdmin._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    paperProd = await Product.create({
      company: companyA._id,
      owner: adminUser._id,
      name: 'Kraft Paper Roll',
      sku: 'PPR-KRF-100',
      unitOfMeasure: 'kg',
      costPrice: 129,
      leadTimeDays: 4,
    });

    tokenAdmin = signToken(adminUser._id);
    tokenManager = signToken(managerUser._id);
    tokenWorkerWh1 = signToken(workerWh1._id);
    tokenOtherAdmin = signToken(otherAdmin._id);
  });

  const auth = (token, companyId = companyA._id) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(companyId),
  });

  describe('Creation, Validation & Concurrency-Safe Supplier Codes', () => {
    it('allows name-only quick supplier creation and concurrency-safe automatic SUP-XXXX codes', async () => {
      const quickRes = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenManager))
        .send({ name: '  Quick   Packaging  Co  ' })
        .expect(201);

      expect(quickRes.body.name).toBe('Quick Packaging Co');
      expect(quickRes.body.code).toBe('SUP-0001');
      expect(quickRes.body.status).toBe('ACTIVE');
      expect(quickRes.body.paymentTermsType).toBe('NET');
      expect(quickRes.body.paymentTermsDays).toBe(30);

      // Concurrent creation -> distinct sequential codes without race collisions
      const concurrent = await Promise.all(
        ['Alpha Pack', 'Beta Box', 'Gamma Tape'].map((name) =>
          request(app).post('/api/v1/suppliers').set(auth(tokenAdmin)).send({ name })
        )
      );
      concurrent.forEach((r) => expect(r.status).toBe(201));
      const codes = concurrent.map((r) => r.body.code).sort();
      expect(codes).toEqual(['SUP-0002', 'SUP-0003', 'SUP-0004']);

      // Same code independently valid in Company B
      const otherSup = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenOtherAdmin, companyB._id))
        .send({ name: 'Beta Supplier', code: 'SUP-0001' })
        .expect(201);
      expect(otherSup.body.code).toBe('SUP-0001');
    });

    it('validates GSTIN, PIN, phone, email, duplicate GSTIN, zero lead time & Advance vs On Delivery terms', async () => {
      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Invalid Email Co', email: 'bad-email' })
        .expect(400);

      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Invalid GSTIN Co', gstin: '123BAD' })
        .expect(400);

      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Invalid Phone Co', phone: '123' })
        .expect(400);

      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Invalid PIN Co', addressDetails: { country: 'India', postalCode: '99' } })
        .expect(400);

      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Negative Lead Co', leadTimeDays: -1 })
        .expect(400);

      const s1 = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({
          name: 'Immediate Courier Suppliers',
          gstin: '27AABCU9603R1ZM',
          phone: '9876543210',
          paymentTermsType: 'ADVANCE',
          leadTimeDays: 0,
        })
        .expect(201);
      expect(s1.body.leadTimeDays).toBe(0);
      expect(s1.body.paymentTermsType).toBe('ADVANCE');
      expect(s1.body.paymentTermsDays).toBe(0);

      const s2 = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({
          name: 'Cash on Delivery Vendor',
          paymentTermsType: 'ON_DELIVERY',
        })
        .expect(201);
      expect(s2.body.paymentTermsType).toBe('ON_DELIVERY');
      expect(s2.body.paymentTermsDays).toBe(0);

      // Duplicate GSTIN within same company rejected
      const dupGstin = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Duplicate GSTIN Vendor', gstin: '27AABCU9603R1ZM' })
        .expect(400);
      expect(dupGstin.body.code).toBe('DUPLICATE_SUPPLIER_GSTIN');
    });
  });

  describe('Updates, Search, Warehouse-Scoped Stats & Migration Compatibility', () => {
    it('preserves code on update, allows clearing optional fields, and computes warehouse-scoped statistics', async () => {
      const supRes = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({
          name: 'Deccan Paper Traders',
          contactPerson: 'Suresh Patil',
          email: 'suresh@deccan.in',
          gstin: '27AABCU9603R1ZM',
          paymentTermsType: 'CUSTOM',
          paymentTermsDays: 21,
          leadTimeDays: 3,
          preferredPaymentMethod: 'UPI',
        })
        .expect(201);

      const supId = supRes.body._id;
      const updated = await request(app)
        .put(`/api/v1/suppliers/${supId}`)
        .set(auth(tokenAdmin))
        .send({
          name: 'Deccan Paper Pvt Ltd',
          contactPerson: '',
          gstin: '',
          preferredPaymentMethod: '',
          leadTimeDays: null,
        })
        .expect(200);

      expect(updated.body.code).toBe('SUP-0001'); // preserved
      expect(updated.body.contactPerson).toBe(''); // cleared cleanly
      expect(updated.body.gstin).toBe('');
      expect(updated.body.leadTimeDays).toBeNull();

      // Create PO in WH1 and PO in WH2 to verify warehouse-scoped stats for workerWh1
      await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          items: [{ product: paperProd._id, orderedQuantity: 10, unitCost: 100 }],
        })
        .expect(201);

      await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh2._id,
          items: [{ product: paperProd._id, orderedQuantity: 20, unitCost: 200 }],
        })
        .expect(201);

      // Admin sees both POs (ordered value = 1000 + 4000 = 5000)
      const adminStats = await request(app)
        .get(`/api/v1/suppliers/${supId}/summary`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(adminStats.body.totalPurchaseOrders).toBe(2);
      expect(adminStats.body.totalOrderedValue).toBe(5000);

      // Restricted worker only sees WH1 PO stats (ordered value = 1000)
      const workerStats = await request(app)
        .get(`/api/v1/suppliers/${supId}/summary`)
        .set(auth(tokenWorkerWh1))
        .expect(200);
      expect(workerStats.body.totalPurchaseOrders).toBe(1);
      expect(workerStats.body.totalOrderedValue).toBe(1000);

      // Restricted worker cannot mutate suppliers (403)
      await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenWorkerWh1))
        .send({ name: 'Blocked Worker Supplier' })
        .expect(403);
    });

    it('idempotently migrates legacy suppliers and reports duplicates without modifying existing ObjectIds or codes', async () => {
      const legacy1 = await Supplier.collection.insertOne({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Legacy Timber Supply',
        code: 'SUP-0008',
        address: 'Old GIDC Shed, Surat',
        paymentTermsDays: 15,
        status: 'ACTIVE',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const dryRun = await runSupplierMigration({ apply: false });
      expect(dryRun.mode).toBe('DRY_RUN');
      expect(dryRun.updated).toBe(1);

      const applied = await runSupplierMigration({ apply: true });
      expect(applied.updated).toBe(1);

      const migrated = await Supplier.findById(legacy1.insertedId).lean();
      expect(migrated.address).toBe('Old GIDC Shed, Surat');
      expect(migrated.paymentTermsDays).toBe(15);
      expect(migrated.paymentTermsType).toBe('NET');

      // Re-run skips already-migrated record cleanly
      const secondRun = await runSupplierMigration({ apply: true });
      expect(secondRun.updated).toBe(0);
      expect(secondRun.skipped).toBe(1);

      // Counter synced to 8 so next auto-generated supplier code is SUP-0009
      const nextSup = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({ name: 'Post Migration Vendor' })
        .expect(201);
      expect(nextSup.body.code).toBe('SUP-0009');
    });
  });

  describe('Phase 14 End-to-End Business Workflow: ABC Paper Industries', () => {
    it('executes full vendor onboarding, PO lead-time suggestion, partial/full receipts, archive blocking, restoration, and reactivation with intact stock & ledger', async () => {
      // 1-5. Create ABC Paper Industries with Net 30 Days, leadTimeDays: 5, auto code, contact & address
      const supRes = await request(app)
        .post('/api/v1/suppliers')
        .set(auth(tokenAdmin))
        .send({
          name: 'ABC Paper Industries',
          contactPerson: 'Rahul Sharma',
          phone: '+91 9876543210',
          email: 'rahul@abcpaper.in',
          gstin: '27AABCU9603R1ZM',
          paymentTermsType: 'NET',
          paymentTermsDays: 30,
          leadTimeDays: 5,
          preferredPaymentMethod: 'BANK_TRANSFER',
          addressDetails: {
            country: 'India',
            state: 'Maharashtra',
            city: 'Pune',
            postalCode: '411001',
            addressLine1: 'Plot 12, Paper Mill Estate',
          },
        })
        .expect(201);

      const supId = supRes.body._id;
      expect(supRes.body.code).toBe('SUP-0001');
      expect(supRes.body.paymentTermsDays).toBe(30);
      expect(supRes.body.leadTimeDays).toBe(5);

      // 6-9. Create PO for 100 kg @ ₹129/kg omitting expectedDeliveryDate -> auto suggested 5 days out, pre-tax ₹12,900
      const poCreate = await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          items: [{ product: paperProd._id, orderedQuantity: 100, unitCost: 129 }],
        })
        .expect(201);

      const poId = poCreate.body._id;
      expect(poCreate.body.supplierTermsSnapshot.name).toBe('ABC Paper Industries');
      expect(poCreate.body.expectedDeliveryDate).toBeTruthy();

      const expectedDiffDays = Math.round(
        (new Date(poCreate.body.expectedDeliveryDate).getTime() - Date.now()) / 86400000
      );
      expect(expectedDiffDays).toBeGreaterThanOrEqual(4);
      expect(expectedDiffDays).toBeLessThanOrEqual(5);

      // Also verify manually provided delivery date is preserved
      const manualDatePo = await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          expectedDeliveryDate: '2027-01-15T00:00:00.000Z',
          items: [{ product: paperProd._id, orderedQuantity: 10, unitCost: 129 }],
        })
        .expect(201);
      expect(new Date(manualDatePo.body.expectedDeliveryDate).toISOString().slice(0, 10)).toBe('2027-01-15');

      // Cancel that secondary manual-date PO so only the 100kg main PO remains open
      await request(app)
        .put(`/api/v1/purchase-orders/${manualDatePo.body._id}/cancel`)
        .set(auth(tokenAdmin))
        .expect(200);

      // Approve main PO
      await request(app)
        .put(`/api/v1/purchase-orders/${poId}/approve`)
        .set(auth(tokenAdmin))
        .expect(200);

      // 10-13. Receive 60 kg -> ₹7,740 received value, 40 kg outstanding, PARTIALLY_RECEIVED
      const recv60 = await request(app)
        .post(`/api/v1/purchase-orders/${poId}/receive`)
        .set(auth(tokenAdmin))
        .send({
          items: [{ product: paperProd._id, quantity: 60, unitCost: 129 }],
        })
        .expect(201);
      expect(recv60.body.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');
      expect(recv60.body.purchaseOrder.summary.totalReceived).toBe(60);
      expect(recv60.body.purchaseOrder.summary.totalOutstanding).toBe(40);

      const midStats = await request(app)
        .get(`/api/v1/suppliers/${supId}/summary`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(midStats.body.totalOrderedValue).toBe(12900);
      expect(midStats.body.totalReceivedValue).toBe(7740);
      expect(midStats.body.partiallyReceivedPurchaseOrders).toBe(1);

      // 14-15. Attempt to archive supplier while PO is partially received -> blocked 409!
      const blockedArchive = await request(app)
        .patch(`/api/v1/suppliers/${supId}/archive`)
        .set(auth(tokenAdmin))
        .expect(409);
      expect(blockedArchive.body.code).toBe('SUPPLIER_HAS_DEPENDENCIES');
      expect(blockedArchive.body.message).toMatch(/1 purchase order is still open/i);

      // Product leadTimeDays must NOT have been overwritten silently
      const untouchedProd = await Product.findById(paperProd._id).lean();
      expect(untouchedProd.leadTimeDays).toBe(4);

      // 16-19. Receive remaining 40 kg -> 100 kg, ₹12,900 received, COMPLETED
      const recv40 = await request(app)
        .post(`/api/v1/purchase-orders/${poId}/receive`)
        .set(auth(tokenAdmin))
        .send({
          items: [{ product: paperProd._id, quantity: 40, unitCost: 129 }],
        })
        .expect(201);
      expect(recv40.body.purchaseOrder.status).toBe('COMPLETED');
      expect(recv40.body.purchaseOrder.summary.totalReceived).toBe(100);
      expect(recv40.body.purchaseOrder.summary.totalOutstanding).toBe(0);

      const finalStats = await request(app)
        .get(`/api/v1/suppliers/${supId}/summary`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(finalStats.body.totalReceivedValue).toBe(12900);
      expect(finalStats.body.completedPurchaseOrders).toBe(1);

      // Verify Stock balance, FIFO layer, and StockLedger consistency
      const stockDoc = await Stock.findOne({ company: companyA._id, product: paperProd._id, warehouse: wh1._id });
      expect(stockDoc.quantity).toBe(100);
      const layers = await StockLayer.find({ company: companyA._id, product: paperProd._id, warehouse: wh1._id });
      expect(layers.reduce((s, l) => s + l.remainingQuantity, 0)).toBe(100);
      const ledgerEntries = await StockLedger.find({ company: companyA._id, purchaseOrder: poId });
      expect(ledgerEntries).toHaveLength(2);

      // 20-22. Archive completed supplier -> excluded from activeOnly & PO creation blocked, history preserved!
      const archivedRes = await request(app)
        .patch(`/api/v1/suppliers/${supId}/archive`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(archivedRes.body.supplier.status).toBe('ARCHIVED');

      const activeList = await request(app)
        .get('/api/v1/suppliers?activeOnly=true')
        .set(auth(tokenAdmin))
        .expect(200);
      expect(activeList.body.some((s) => s._id === supId)).toBe(false);

      const poBlockedArchived = await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          items: [{ product: paperProd._id, orderedQuantity: 5, unitCost: 129 }],
        })
        .expect(400);
      expect(poBlockedArchived.body.code).toBe('SUPPLIER_ARCHIVED');

      // Historical PO and supplier history remain accessible
      const poHistory = await request(app)
        .get(`/api/v1/suppliers/${supId}/purchase-orders`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(poHistory.body.some((o) => o._id === poId)).toBe(true);

      // 23-24. Restore -> returns in INACTIVE (still blocked for new PO) -> Activate -> available again!
      const restoreRes = await request(app)
        .patch(`/api/v1/suppliers/${supId}/restore`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(restoreRes.body.supplier.status).toBe('INACTIVE');

      const poBlockedInactive = await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          items: [{ product: paperProd._id, orderedQuantity: 5, unitCost: 129 }],
        })
        .expect(400);
      expect(poBlockedInactive.body.code).toBe('SUPPLIER_INACTIVE');

      await request(app)
        .patch(`/api/v1/suppliers/${supId}/status`)
        .set(auth(tokenAdmin))
        .send({ status: 'ACTIVE' })
        .expect(200);

      // Also verify editing supplier name later preserves historical PO supplierTermsSnapshot
      await request(app)
        .put(`/api/v1/suppliers/${supId}`)
        .set(auth(tokenAdmin))
        .send({ name: 'ABC Paper Group Rebranded' })
        .expect(200);

      const oldPo = await request(app)
        .get(`/api/v1/purchase-orders/${poId}`)
        .set(auth(tokenAdmin))
        .expect(200);
      expect(oldPo.body.supplierTermsSnapshot.name).toBe('ABC Paper Industries');

      await request(app)
        .post('/api/v1/purchase-orders')
        .set(auth(tokenAdmin))
        .send({
          supplier: supId,
          destinationWarehouse: wh1._id,
          items: [{ product: paperProd._id, orderedQuantity: 5, unitCost: 129 }],
        })
        .expect(201);
    });
  });
});
