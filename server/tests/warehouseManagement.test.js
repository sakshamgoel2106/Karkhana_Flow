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
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const { runWarehouseMigration } = require('../scripts/migrateWarehouses');
const { executeReservationMigration } = require('../scripts/reconcileAndReleaseReservations');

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

describe('Warehouse Management Enterprise Upgrade', () => {
  let adminUser;
  let managerUser;
  let restrictedManager;
  let otherCompanyAdmin;
  let companyA;
  let companyB;
  let tokenAdmin;
  let tokenManager;
  let tokenRestricted;
  let tokenOtherAdmin;

  beforeEach(async () => {
    adminUser = await User.create({
      name: 'Arjun Admin',
      email: 'admin@karkhanaflow.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    managerUser = await User.create({
      name: 'Meera Manager',
      email: 'manager@karkhanaflow.test',
      password: 'Password123!',
      role: 'MANAGER',
    });
    restrictedManager = await User.create({
      name: 'Rohan Scoped',
      email: 'rohan@karkhanaflow.test',
      password: 'Password123!',
      role: 'MANAGER',
    });
    otherCompanyAdmin = await User.create({
      name: 'Other Owner',
      email: 'other@karkhanaflow.test',
      password: 'Password123!',
      role: 'ADMIN',
    });

    companyA = await Company.create({
      name: 'Alpha Mfg Pvt Ltd',
      code: 'ALPHA1',
      createdBy: adminUser._id,
    });
    companyB = await Company.create({
      name: 'Beta Logistics Ltd',
      code: 'BETA01',
      createdBy: otherCompanyAdmin._id,
    });

    await Membership.create({
      userId: adminUser._id,
      companyId: companyA._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
    });
    await Membership.create({
      userId: managerUser._id,
      companyId: companyA._id,
      role: 'MANAGER',
      status: 'ACTIVE',
    });
    await Membership.create({
      userId: restrictedManager._id,
      companyId: companyA._id,
      role: 'MANAGER',
      status: 'ACTIVE',
      warehouseIds: [], // populated per test when needed
    });
    await Membership.create({
      userId: otherCompanyAdmin._id,
      companyId: companyB._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
    });

    tokenAdmin = signToken(adminUser._id);
    tokenManager = signToken(managerUser._id);
    tokenRestricted = signToken(restrictedManager._id);
    tokenOtherAdmin = signToken(otherCompanyAdmin._id);
  });

  const authHeaders = (token, companyId = companyA._id) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(companyId),
  });

  describe('Creation, Validation & Automatic Code Generation', () => {
    it('generates sequential state-based codes, preserves zero transfer values, and enforces cross-company independence', async () => {
      const preview = await request(app)
        .get('/api/v1/warehouses/next-code?country=India&state=Haryana')
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(preview.body.code).toBe('WH-HR-001');

      const wh1 = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: '  Gurugram   Main  Hub ',
          autoGenerateCode: true,
          warehouseType: 'MAIN',
          contactNumber: '9876543210',
          address: {
            country: 'India',
            state: 'Haryana',
            city: 'Gurugram',
            postalCode: '122001',
            addressLine1: 'Plot 12, Udyog Vihar',
          },
          transitLeadTimeDays: 0,
          transferCostPerUnit: 0,
        })
        .expect(201);

      expect(wh1.body.name).toBe('Gurugram Main Hub');
      expect(wh1.body.code).toBe('WH-HR-001');
      expect(wh1.body.contactNumber).toBe('+91 9876543210');
      expect(wh1.body.transitLeadTimeDays).toBe(0);
      expect(wh1.body.transferCostPerUnit).toBe(0);

      const wh2 = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Guwahati Depot',
          autoGenerateCode: true,
          warehouseType: 'REGIONAL',
          address: { country: 'India', state: 'Assam', city: 'Guwahati', postalCode: '781001' },
        })
        .expect(201);
      expect(wh2.body.code).toBe('WH-AS-001');

      // Different company gets its own independent WH-HR-001 sequence
      const otherWh = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenOtherAdmin, companyB._id))
        .send({
          name: 'Beta Haryana Hub',
          autoGenerateCode: true,
          address: { country: 'India', state: 'Haryana' },
        })
        .expect(201);
      expect(otherWh.body.code).toBe('WH-HR-001');

      // Preserves 0 transit days and 0 transfer cost instead of turning 0 into 1/2
      const zeroCheck = await request(app)
        .get(`/api/v1/warehouses/${wh1.body._id}`)
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(zeroCheck.body.transitLeadTimeDays).toBe(0);
      expect(zeroCheck.body.transferCostPerUnit).toBe(0);
    });

    it('allocates unique sequential codes safely under concurrent requests', async () => {
      const requests = Array.from({ length: 4 }, (_, idx) =>
        request(app)
          .post('/api/v1/warehouses')
          .set(authHeaders(tokenAdmin))
          .send({
            name: `Concurrent Haryana Hub ${idx + 1}`,
            autoGenerateCode: true,
            address: { country: 'India', state: 'Haryana' },
          })
      );
      const responses = await Promise.all(requests);
      responses.forEach((res) => expect(res.status).toBe(201));

      const codes = responses.map((r) => r.body.code).sort();
      expect(codes).toEqual(['WH-HR-001', 'WH-HR-002', 'WH-HR-003', 'WH-HR-004']);
    });

    it('supports manual custom code, rejects duplicates, invalid types, PIN codes, and blank names', async () => {
      await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({ name: '   ', code: 'BAD-1' })
        .expect(400);

      await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({ name: 'Valid Hub', code: 'BAD-2', warehouseType: 'INVALID_KIND' })
        .expect(400);

      await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Valid Hub',
          code: 'BAD-3',
          address: { country: 'India', postalCode: '123' },
        })
        .expect(400);

      await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({ name: 'Custom Store', code: '  cus-hr-99 ' })
        .expect(201);

      const dup = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({ name: 'Another Store', code: 'CUS-HR-99' })
        .expect(409);
      expect(dup.body.code).toBe('DUPLICATE_WAREHOUSE_CODE');
    });
  });

  describe('Updates, Manager Assignment & Authorization', () => {
    it('updates structured fields, preserves code, and validates active company manager permissions', async () => {
      const wh = await Warehouse.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Pune Unit',
        code: 'WH-MH-001',
        location: 'Chakan MIDC',
      });

      const whOther = await Warehouse.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Nagpur Unit',
        code: 'WH-MH-002',
      });

      // Restrict restrictedManager exclusively to whOther
      await Membership.updateOne(
        { userId: restrictedManager._id, companyId: companyA._id },
        { $set: { warehouseIds: [whOther._id] } }
      );

      // Cannot assign a non-company user as manager
      await request(app)
        .put(`/api/v1/warehouses/${wh._id}`)
        .set(authHeaders(tokenAdmin))
        .send({ manager: otherCompanyAdmin._id })
        .expect(400);

      // Cannot assign a manager restricted to a different warehouse
      await request(app)
        .put(`/api/v1/warehouses/${wh._id}`)
        .set(authHeaders(tokenAdmin))
        .send({ manager: restrictedManager._id })
        .expect(400);

      // Valid manager succeeds and preserves original warehouse code
      const updated = await request(app)
        .put(`/api/v1/warehouses/${wh._id}`)
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Pune Manufacturing Unit',
          manager: managerUser._id,
          contactNumber: '+91 9823012345',
          address: { country: 'India', state: 'Maharashtra', city: 'Pune', postalCode: '410501' },
          transitLeadTimeDays: 0,
        })
        .expect(200);

      expect(updated.body.code).toBe('WH-MH-001');
      expect(updated.body.manager._id).toBe(String(managerUser._id));
      expect(updated.body.transitLeadTimeDays).toBe(0);

      // Non-admin role cannot create/update/archive
      await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenManager))
        .send({ name: 'Unauthorized Hub', autoGenerateCode: true })
        .expect(403);

      // Company B cannot access Company A warehouse
      await request(app)
        .get(`/api/v1/warehouses/${wh._id}`)
        .set(authHeaders(tokenOtherAdmin, companyB._id))
        .expect(404);

      // Restricted manager only sees whOther in list
      const scopedList = await request(app)
        .get('/api/v1/warehouses')
        .set(authHeaders(tokenRestricted))
        .expect(200);
      expect(scopedList.body).toHaveLength(1);
      expect(scopedList.body[0]._id).toBe(String(whOther._id));
    });
  });

  describe('Lifecycle Enforcement & Full E2E Dependency Workflow', () => {
    it('blocks deactivation/archival on live stock/reservations/pending ops, blocks operations when inactive, and preserves history after archive/restore', async () => {
      // 1 & 2. Create two warehouses via API
      const wh1Res = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Primary Depot',
          autoGenerateCode: true,
          warehouseType: 'MAIN',
          address: { country: 'India', state: 'Punjab', city: 'Ludhiana', postalCode: '141001' },
        })
        .expect(201);

      const wh2Res = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Secondary Depot',
          autoGenerateCode: true,
          warehouseType: 'BRANCH' === 'BRANCH' ? 'REGIONAL' : 'OTHER',
          address: { country: 'India', state: 'Delhi', city: 'New Delhi', postalCode: '110001' },
        })
        .expect(201);

      const wh1Id = wh1Res.body._id;
      const wh2Id = wh2Res.body._id;

      // 4. Add a product
      const prod = await Product.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Steel Fastener Box',
        sku: 'STL-FAST-01',
        unitOfMeasure: 'Units',
        reorderLevel: 5,
      });

      // 5. Receive 50 units into WH1
      const receipt = await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'RECEIPT',
          destinationWarehouse: wh1Id,
          items: [{ product: prod._id, quantity: 50, unitCost: 100 }],
        })
        .expect(201);

      await request(app)
        .post(`/api/v1/inventory/operations/${receipt.body._id}/validate`)
        .set(authHeaders(tokenAdmin))
        .expect(200);

      // 6. Transfer 20 units from WH1 -> WH2
      const transfer = await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'TRANSFER',
          sourceWarehouse: wh1Id,
          destinationWarehouse: wh2Id,
          items: [{ product: prod._id, quantity: 20 }],
        })
        .expect(201);

      await request(app)
        .post(`/api/v1/inventory/operations/${transfer.body._id}/validate`)
        .set(authHeaders(tokenAdmin))
        .expect(200);

      // 7. Apply legacy committed reservedQuantity = 10 in WH2
      await Stock.updateOne(
        { company: companyA._id, product: prod._id, warehouse: wh2Id },
        { $set: { reservedQuantity: 10 } }
      );

      // Summary endpoint returns real FIFO valuation & UoM breakdown
      const summaryRes = await request(app)
        .get(`/api/v1/warehouses/${wh2Id}/summary`)
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(summaryRes.body.uniqueSkus).toBe(1);
      expect(summaryRes.body.inventoryValuation).toBe(2000);
      expect(summaryRes.body.quantityByUnit[0]).toMatchObject({
        unitOfMeasure: 'Units',
        available: 10,
        reserved: 10,
        onHand: 20,
      });

      // 8 & 9. Attempt deactivation / archival -> blocked with dependency counts
      const blockRes = await request(app)
        .patch(`/api/v1/warehouses/${wh2Id}/status`)
        .set(authHeaders(tokenAdmin))
        .send({ isActive: false })
        .expect(409);
      expect(blockRes.body.code).toBe('WAREHOUSE_HAS_DEPENDENCIES');
      expect(blockRes.body.message).toMatch(/20 units of stock/i);
      expect(blockRes.body.message).toMatch(/10 legacy committed reserved units/i);

      // 10. Reconcile orphaned legacy reservedQuantity via safe migration script, then deliver all 20
      await executeReservationMigration({ companyId: companyA._id, apply: true });

      const finalDelivery = await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'DELIVERY',
          sourceWarehouse: wh2Id,
          items: [{ product: prod._id, quantity: 20 }],
        })
        .expect(201);

      await request(app)
        .post(`/api/v1/inventory/operations/${finalDelivery.body._id}/validate`)
        .set(authHeaders(tokenAdmin))
        .expect(200);

      // 11. Archive empty WH2 cleanly
      const archiveRes = await request(app)
        .patch(`/api/v1/warehouses/${wh2Id}/archive`)
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(archiveRes.body.warehouse.isArchived).toBe(true);
      expect(archiveRes.body.warehouse.isActive).toBe(false);

      // Archived warehouse excluded from normal operational dropdowns & default list
      const activeDropdown = await request(app)
        .get('/api/v1/warehouses?activeOnly=true')
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(activeDropdown.body.some((w) => w._id === wh2Id)).toBe(false);

      // New operations on archived warehouse must fail cleanly
      const blockedReceipt = await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'RECEIPT',
          destinationWarehouse: wh2Id,
          items: [{ product: prod._id, quantity: 5, unitCost: 100 }],
        })
        .expect(400);
      expect(blockedReceipt.body.code).toBe('WAREHOUSE_ARCHIVED');

      // 12. Historical stock ledger entries remain accessible with original warehouse info
      const ledgerRes = await request(app)
        .get(`/api/v1/inventory/ledger?warehouse=${wh2Id}`)
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(ledgerRes.body.length).toBeGreaterThan(0);

      // 13. Restore warehouse -> returns in INACTIVE state
      const restoreRes = await request(app)
        .patch(`/api/v1/warehouses/${wh2Id}/restore`)
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(restoreRes.body.warehouse.isArchived).toBe(false);
      expect(restoreRes.body.warehouse.isActive).toBe(false);

      // Still cannot run new stock operations while INACTIVE
      const inactiveBlocked = await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'RECEIPT',
          destinationWarehouse: wh2Id,
          items: [{ product: prod._id, quantity: 5, unitCost: 100 }],
        })
        .expect(400);
      expect(inactiveBlocked.body.code).toBe('WAREHOUSE_INACTIVE');

      // 14 & 15. Reactivate and verify operations succeed again & archived code wasn't reused
      await request(app)
        .patch(`/api/v1/warehouses/${wh2Id}/status`)
        .set(authHeaders(tokenAdmin))
        .send({ isActive: true })
        .expect(200);

      await request(app)
        .post('/api/v1/inventory/operations')
        .set(authHeaders(tokenAdmin))
        .send({
          type: 'RECEIPT',
          destinationWarehouse: wh2Id,
          items: [{ product: prod._id, quantity: 5, unitCost: 100 }],
        })
        .expect(201);
    });

    it('blocks archival when open Purchase Orders exist even with zero physical stock', async () => {
      const wh = await Warehouse.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Empty Receiving Bay',
        code: 'WH-REC-01',
      });
      const sup = await Supplier.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Acme Suppliers',
        code: 'SUP-01',
      });
      const prod = await Product.create({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Copper Wire',
        sku: 'COP-01',
      });
      await PurchaseOrder.create({
        company: companyA._id,
        owner: adminUser._id,
        poNumber: 'PO-2026-0001',
        supplier: sup._id,
        destinationWarehouse: wh._id,
        status: 'APPROVED',
        items: [{ product: prod._id, orderedQuantity: 10, unitCost: 50 }],
      });

      const res = await request(app)
        .patch(`/api/v1/warehouses/${wh._id}/archive`)
        .set(authHeaders(tokenAdmin))
        .expect(409);
      expect(res.body.code).toBe('WAREHOUSE_HAS_DEPENDENCIES');
      expect(res.body.message).toMatch(/open purchase order/i);
    });
  });

  describe('Bulk Import, Pagination, Backward Compatibility & Migration', () => {
    it('preserves 0 defaults and strict "false" booleans in bulk import and supports paginated vs array GET /warehouses', async () => {
      const bulkRes = await request(app)
        .post('/api/v1/warehouses/bulk')
        .set(authHeaders(tokenAdmin))
        .send({
          warehouses: [
            {
              name: 'Zero Cost Local Store',
              code: 'LOC-01',
              warehouseType: 'RETAIL',
              country: 'India',
              state: 'Haryana',
              city: 'Faridabad',
              postalCode: '121001',
              transitLeadTimeDays: 0,
              transferCostPerUnit: 0,
              isActive: 'false',
            },
            {
              name: 'Auto Coded Branch',
              code: '',
              country: 'India',
              state: 'Punjab',
              isActive: true,
            },
          ],
        })
        .expect(201);

      expect(bulkRes.body.createdCount).toBe(2);
      const localStore = bulkRes.body.created[0];
      expect(localStore.transitLeadTimeDays).toBe(0);
      expect(localStore.transferCostPerUnit).toBe(0);
      expect(localStore.isActive).toBe(false);
      expect(bulkRes.body.created[1].code).toBe('WH-PB-001');

      // Plain array contract preserved for dropdowns
      const arrayRes = await request(app)
        .get('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(Array.isArray(arrayRes.body)).toBe(true);
      expect(arrayRes.body).toHaveLength(2);

      // Paginated mode returns structured envelope + summary
      const pageRes = await request(app)
        .get('/api/v1/warehouses?paginated=true&page=1&limit=1')
        .set(authHeaders(tokenAdmin))
        .expect(200);
      expect(pageRes.body.warehouses).toHaveLength(1);
      expect(pageRes.body.pagination.total).toBe(2);
      expect(pageRes.body.pagination.totalPages).toBe(2);
      expect(pageRes.body.summary).toMatchObject({
        total: 2,
        active: 1,
        inactive: 1,
        archived: 0,
      });
    });

    it('idempotently migrates legacy warehouse records without overwriting 0 values or existing codes', async () => {
      // Simulate raw legacy insert lacking newer fields
      const insertRes = await Warehouse.collection.insertOne({
        company: companyA._id,
        owner: adminUser._id,
        name: 'Legacy Shed',
        code: 'WH-RJ-005',
        location: 'Jaipur RIICO',
        transitLeadTimeDays: 0,
        transferCostPerUnit: 0,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const dryRun = await runWarehouseMigration({ apply: false });
      expect(dryRun.mode).toBe('DRY_RUN');
      expect(dryRun.updated).toBe(1);

      const applyRun = await runWarehouseMigration({ apply: true });
      expect(applyRun.mode).toBe('APPLY');
      expect(applyRun.updated).toBe(1);

      const migrated = await Warehouse.findById(insertRes.insertedId).lean();
      expect(migrated.code).toBe('WH-RJ-005');
      expect(migrated.location).toBe('Jaipur RIICO');
      expect(migrated.warehouseType).toBe('OTHER');
      expect(migrated.isArchived).toBe(false);
      expect(migrated.transitLeadTimeDays).toBe(0);
      expect(migrated.transferCostPerUnit).toBe(0);

      // Re-running is idempotent and skips already-migrated doc
      const secondRun = await runWarehouseMigration({ apply: true });
      expect(secondRun.updated).toBe(0);
      expect(secondRun.skipped).toBe(1);

      // Counter high-water mark was synced so next RJ warehouse gets WH-RJ-006
      const nextRj = await request(app)
        .post('/api/v1/warehouses')
        .set(authHeaders(tokenAdmin))
        .send({
          name: 'Jaipur Hub 2',
          autoGenerateCode: true,
          address: { country: 'India', state: 'Rajasthan' },
        })
        .expect(201);
      expect(nextRj.body.code).toBe('WH-RJ-006');
    });
  });
});
