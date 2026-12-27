const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const Operation = require('../models/Operation');
const Audit = require('../models/Audit');
const Invoice = require('../models/Invoice');
const { getJwtSecret } = require('../config/env');
const {
  normalizeRole,
  getRolePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getPermissionCatalogForClient,
} = require('../utils/permissionService');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');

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

const signToken = (userId) => jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: '7d' });

const h = (token, companyId) => ({
  Authorization: `Bearer ${token}`,
  'x-company-id': String(companyId),
});

describe('Centralized RBAC System & Multi-Tenant Enforcement Suite', () => {
  let companyA;
  let companyB;
  let whA1;
  let whA2;
  let whB1;

  let adminA;
  let managerA;
  let workerWh1;
  let workerWh2;
  let workerEmpty;
  let adminB;

  let adminAToken;
  let managerAToken;
  let workerWh1Token;
  let workerWh2Token;
  let workerEmptyToken;
  let adminBToken;

  let adminAMembership;
  let managerAMembership;
  let workerWh1Membership;
  let workerEmptyMembership;
  let multiCompanyWorkerBMemb;

  let productA;
  let supplierA;
  let invoiceA;
  let deliveryA;

  beforeEach(async () => {
    adminA = await User.create({ name: 'Admin A', email: 'admin.a@kf.test', password: 'Password123!', role: 'ADMIN' });
    managerA = await User.create({ name: 'Manager A', email: 'manager.a@kf.test', password: 'Password123!', role: 'MANAGER' });
    workerWh1 = await User.create({ name: 'Worker One', email: 'worker1.a@kf.test', password: 'Password123!', role: 'WORKER' });
    workerWh2 = await User.create({ name: 'Worker Two', email: 'worker2.a@kf.test', password: 'Password123!', role: 'WORKER' });
    workerEmpty = await User.create({ name: 'Worker Unassigned', email: 'worker0.a@kf.test', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Admin B', email: 'admin.b@kf.test', password: 'Password123!', role: 'COMPANY_ADMIN' });

    adminAToken = signToken(adminA._id);
    managerAToken = signToken(managerA._id);
    workerWh1Token = signToken(workerWh1._id);
    workerWh2Token = signToken(workerWh2._id);
    workerEmptyToken = signToken(workerEmpty._id);
    adminBToken = signToken(adminB._id);

    companyA = await Company.create({ name: 'Alpha Industries', code: 'ALPHA1', createdBy: adminA._id });
    companyB = await Company.create({ name: 'Beta Logistics', code: 'BETA01', createdBy: adminB._id });

    whA1 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'WH Alpha Main', code: 'WH-A-001', isActive: true });
    whA2 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'WH Alpha East', code: 'WH-A-002', isActive: true });
    whB1 = await Warehouse.create({ company: companyB._id, owner: adminB._id, name: 'WH Beta Hub', code: 'WH-B-001', isActive: true });

    adminAMembership = await Membership.create({
      userId: adminA._id,
      companyId: companyA._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
    });

    managerAMembership = await Membership.create({
      userId: managerA._id,
      companyId: companyA._id,
      role: 'MANAGER',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
    });

    workerWh1Membership = await Membership.create({
      userId: workerWh1._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [whA1._id],
    });

    await Membership.create({
      userId: workerWh2._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [whA2._id],
    });

    workerEmptyMembership = await Membership.create({
      userId: workerEmpty._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [],
    });

    await Membership.create({
      userId: adminB._id,
      companyId: companyB._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
    });

    // adminA is COMPANY_ADMIN in companyA, WORKER in companyB
    multiCompanyWorkerBMemb = await Membership.create({
      userId: adminA._id,
      companyId: companyB._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [whB1._id],
    });

    productA = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Brass Valve',
      sku: 'BRV-001',
      costPrice: 100,
      sellingPrice: 160,
      unitOfMeasure: 'Units',
    });

    await Stock.create({ company: companyA._id, owner: adminA._id, product: productA._id, warehouse: whA1._id, quantity: 50 });
    await Stock.create({ company: companyA._id, owner: adminA._id, product: productA._id, warehouse: whA2._id, quantity: 30 });

    supplierA = await Supplier.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'National Metals',
      code: 'SUP-0001',
      status: 'ACTIVE',
    });

    deliveryA = await Operation.create({
      company: companyA._id,
      owner: adminA._id,
      user: adminA._id,
      type: 'DELIVERY',
      status: 'VALIDATED',
      approvalStatus: 'APPROVED',
      sourceWarehouse: whA1._id,
      items: [{ product: productA._id, quantity: 5 }],
    });

    invoiceA = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-A-0001',
      sourceWarehouse: whA1._id,
      operation: deliveryA._id,
      customer: { name: 'Ramesh Hardware', gstRegistrationStatus: 'UNREGISTERED' },
      items: [
        {
          product: productA._id,
          name: 'Brass Valve',
          sku: 'BRV-001',
          quantity: 5,
          unitPrice: 160,
          lineTotal: 800,
        },
      ],
      subtotal: 800,
      totalAmount: 800,
      paidAmount: 200,
      status: 'PARTIALLY_PAID',
      payments: [
        {
          receiptNumber: 'RCPT-0001',
          amount: 200,
          paymentMethod: 'UPI',
          transactionReference: 'UTR123456',
          status: 'SUCCESS',
          recordedBy: adminA._id,
        },
      ],
    });
  });

  test('1. Authoritative Permission Service normalizes legacy ADMIN and denies unknown roles/permissions by default', () => {
    expect(normalizeRole('ADMIN')).toBe('COMPANY_ADMIN');
    expect(normalizeRole('company_admin')).toBe('COMPANY_ADMIN');
    expect(normalizeRole('SUPERUSER')).toBeNull();

    expect(hasPermission('ADMIN', 'company.updateSettings')).toBe(true);
    expect(hasPermission('MANAGER', 'company.updateSettings')).toBe(false);
    expect(hasPermission('WORKER', 'payments.view')).toBe(false);
    expect(hasPermission('WORKER', 'invoices.createFromDelivery')).toBe(true);
    expect(hasPermission('UNKNOWN_ROLE', 'dashboard.view')).toBe(false);
    expect(hasPermission('COMPANY_ADMIN', 'nonexistent.perm')).toBe(false);
    expect(hasAnyPermission('WORKER', ['payments.view', 'deliveries.create'])).toBe(true);
    expect(hasAllPermissions('WORKER', ['deliveries.create', 'payments.view'])).toBe(false);

    const catalog = getPermissionCatalogForClient();
    expect(catalog.roles.map((r) => r.role)).toEqual(['COMPANY_ADMIN', 'MANAGER', 'WORKER']);
    expect(catalog.roles.find((r) => r.role === 'COMPANY_ADMIN').permissions).toEqual(
      getRolePermissions('COMPANY_ADMIN')
    );
  });

  test('1b. Legacy raw ADMIN membership normalizes transparently in /auth/me & middleware', async () => {
    const legacyUser = await User.create({ name: 'Legacy Admin', email: 'legacy@kf.test', password: 'Password123!', role: 'ADMIN' });
    await Membership.collection.insertOne({
      userId: legacyUser._id,
      companyId: companyA._id,
      role: 'ADMIN',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const legacyRes = await request(app).get('/api/v1/auth/me').set(h(signToken(legacyUser._id), companyA._id));
    expect(legacyRes.status).toBe(200);
    expect(legacyRes.body.activeMembership.role).toBe('COMPANY_ADMIN');
    expect(legacyRes.body.permissions).toContain('company.updateSettings');
  });

  test('2. /auth/me & /permissions-catalog hydrate normalized role & permissions matching active membership', async () => {
    const adminMe = await request(app).get('/api/v1/auth/me').set(h(adminAToken, companyA._id));
    expect(adminMe.status).toBe(200);
    expect(adminMe.body.activeMembership.role).toBe('COMPANY_ADMIN');
    expect(adminMe.body.permissions).toContain('company.updateSettings');
    expect(adminMe.body.permissions).toContain('team.approveRemoval');

    const workerMe = await request(app).get('/api/v1/auth/me').set(h(workerWh1Token, companyA._id));
    expect(workerMe.status).toBe(200);
    expect(workerMe.body.activeMembership.role).toBe('WORKER');
    expect(workerMe.body.permissions).toContain('deliveries.create');
    expect(workerMe.body.permissions).not.toContain('payments.view');
    expect(workerMe.body.permissions).not.toContain('ledger.view');

    const catRes = await request(app).get('/api/v1/companies/permissions-catalog').set(h(workerWh1Token, companyA._id));
    expect(catRes.status).toBe(200);
    const workerCatalog = catRes.body.roles.find((r) => r.role === 'WORKER');
    expect(workerCatalog.permissions).toEqual(workerMe.body.permissions);
  });

  test('3. Unauthenticated requests return 401 across protected resources', async () => {
    const res1 = await request(app).get('/api/v1/products');
    const res2 = await request(app).get('/api/v1/companies/members');
    expect(res1.status).toBe(401);
    expect(res2.status).toBe(401);
  });

  test('4. Products, Warehouses, Suppliers & Purchase Orders RBAC boundaries across Admin, Manager & Worker', async () => {
    // Worker cannot create product
    const workerCreateProd = await request(app)
      .post('/api/v1/products')
      .set(h(workerWh1Token, companyA._id))
      .send({ name: 'Worker SKU', sku: 'WRK-01', costPrice: 10, sellingPrice: 20 });
    expect(workerCreateProd.status).toBe(403);

    // Manager creates product -> 201, cannot permanently delete -> 403
    const mgrCreateProd = await request(app)
      .post('/api/v1/products')
      .set(h(managerAToken, companyA._id))
      .send({ name: 'Steel Bolt', sku: 'STL-01', costPrice: 10, sellingPrice: 20 });
    expect(mgrCreateProd.status).toBe(201);

    const mgrDeleteProd = await request(app)
      .delete(`/api/v1/products/${mgrCreateProd.body._id}`)
      .set(h(managerAToken, companyA._id));
    expect(mgrDeleteProd.status).toBe(403);

    const adminDeleteProd = await request(app)
      .delete(`/api/v1/products/${mgrCreateProd.body._id}`)
      .set(h(adminAToken, companyA._id));
    expect(adminDeleteProd.status).toBe(200);

    // Warehouses creation/edit strictly COMPANY_ADMIN
    const mgrCreateWh = await request(app)
      .post('/api/v1/warehouses')
      .set(h(managerAToken, companyA._id))
      .send({ name: 'Unauthorized WH', warehouseType: 'OTHER' });
    expect(mgrCreateWh.status).toBe(403);

    // Suppliers creation allowed for Manager, forbidden for Worker
    const workerSup = await request(app)
      .post('/api/v1/suppliers')
      .set(h(workerWh1Token, companyA._id))
      .send({ name: 'Blocked Supplier' });
    expect(workerSup.status).toBe(403);

    const mgrSup = await request(app)
      .post('/api/v1/suppliers')
      .set(h(managerAToken, companyA._id))
      .send({ name: 'Manager Approved Supplier' });
    expect(mgrSup.status).toBe(201);

    // Purchase order creation/approval forbidden for Worker, allowed for Manager
    const workerPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set(h(workerWh1Token, companyA._id))
      .send({
        supplier: supplierA._id,
        destinationWarehouse: whA1._id,
        items: [{ product: productA._id, orderedQuantity: 10, unitCost: 90 }],
      });
    expect(workerPo.status).toBe(403);

    const mgrPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set(h(managerAToken, companyA._id))
      .send({
        supplier: supplierA._id,
        destinationWarehouse: whA1._id,
        items: [{ product: productA._id, orderedQuantity: 10, unitCost: 90 }],
      });
    expect(mgrPo.status).toBe(201);

    const workerPoApprove = await request(app)
      .put(`/api/v1/purchase-orders/${mgrPo.body._id}/approve`)
      .set(h(workerWh1Token, companyA._id));
    expect(workerPoApprove.status).toBe(403);

    const mgrPoApprove = await request(app)
      .put(`/api/v1/purchase-orders/${mgrPo.body._id}/approve`)
      .set(h(managerAToken, companyA._id));
    expect(mgrPoApprove.status).toBe(200);
  });

  test('5. Invoices & Payments privacy: Worker can generate invoice from delivery, cannot view payments, edit, cancel, or record payment', async () => {
    // Worker blocked from standalone invoice create
    const workerStandalone = await request(app)
      .post('/api/v1/invoices')
      .set(h(workerWh1Token, companyA._id))
      .send({
        customer: { name: 'Direct Buyer', gstRegistrationStatus: 'UNREGISTERED' },
        sourceWarehouse: whA1._id,
        items: [{ product: productA._id, name: 'Brass Valve', quantity: 1, unitPrice: 160 }],
      });
    expect(workerStandalone.status).toBe(403);

    // Worker CAN generate invoice from assigned warehouse delivery
    const del2 = await Operation.create({
      company: companyA._id,
      owner: adminA._id,
      user: workerWh1._id,
      type: 'DELIVERY',
      status: 'VALIDATED',
      approvalStatus: 'APPROVED',
      sourceWarehouse: whA1._id,
      items: [{ product: productA._id, quantity: 2 }],
    });

    const workerBillFromDel = await request(app)
      .post(`/api/v1/invoices/from-delivery/${del2._id}`)
      .set(h(workerWh1Token, companyA._id))
      .send({ customer: { name: 'Walk-in Buyer', gstRegistrationStatus: 'UNREGISTERED' } });
    expect(workerBillFromDel.status).toBe(201);

    // Worker viewing invoice list & detail gets sanitized response (no payments array / no bank references)
    const workerList = await request(app).get('/api/v1/invoices').set(h(workerWh1Token, companyA._id));
    expect(workerList.status).toBe(200);
    const invSummary = workerList.body.find((i) => String(i._id) === String(invoiceA._id));
    expect(invSummary.payments).toBeUndefined();
    expect(invSummary.paymentReference).toBeUndefined();

    const workerDetail = await request(app).get(`/api/v1/invoices/${invoiceA._id}`).set(h(workerWh1Token, companyA._id));
    expect(workerDetail.status).toBe(200);
    expect(workerDetail.body.payments).toBeUndefined();

    const workerStats = await request(app).get('/api/v1/invoices/stats').set(h(workerWh1Token, companyA._id));
    expect(workerStats.status).toBe(200);
    expect(workerStats.body.totalPaymentTransactions).toBeUndefined();

    // Manager CAN view payments
    const mgrDetail = await request(app).get(`/api/v1/invoices/${invoiceA._id}`).set(h(managerAToken, companyA._id));
    expect(mgrDetail.status).toBe(200);
    expect(mgrDetail.body.payments).toHaveLength(1);
    expect(mgrDetail.body.payments[0].receiptNumber).toBe('RCPT-0001');

    // Worker blocked from /payments/all, recording payment, clearance update, status cancel, reconcile
    expect((await request(app).get('/api/v1/invoices/payments/all').set(h(workerWh1Token, companyA._id))).status).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/invoices/${invoiceA._id}/payment`)
          .set(h(workerWh1Token, companyA._id))
          .send({ amount: 100, paymentMethod: 'CASH' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/invoices/${invoiceA._id}/status`)
          .set(h(workerWh1Token, companyA._id))
          .send({ status: 'CANCELLED' })
      ).status
    ).toBe(403);
    expect((await request(app).get('/api/v1/invoices/reconciliation').set(h(workerWh1Token, companyA._id))).status).toBe(403);

    // Manager CAN record payment and run reconciliation
    const mgrPay = await request(app)
      .post(`/api/v1/invoices/${invoiceA._id}/payment`)
      .set(h(managerAToken, companyA._id))
      .send({ amount: 100, paymentMethod: 'CASH' });
    expect(mgrPay.status).toBe(200);

    const mgrReconcile = await request(app).get('/api/v1/invoices/reconciliation').set(h(managerAToken, companyA._id));
    expect(mgrReconcile.status).toBe(200);
  });

  test('6. Transfers, Adjustments, Audits & Reports RBAC (Worker request vs Manager/Admin approval & hidden reports)', async () => {
    // Worker creates transfer request -> pending approval; Worker cannot approve/reject
    const trRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(h(workerWh1Token, companyA._id))
      .send({
        type: 'TRANSFER',
        sourceWarehouse: whA1._id,
        destinationWarehouse: whA2._id,
        items: [{ product: productA._id, quantity: 3 }],
      });
    // Worker without whA2 access gets 403 on cross-warehouse destination
    expect(trRes.status).toBe(403);

    // Worker creates adjustment request in WH_A1 -> forced PENDING approvalStatus even without approval setting
    const adjReq = await request(app)
      .post('/api/v1/inventory/operations')
      .set(h(workerWh1Token, companyA._id))
      .send({
        type: 'ADJUSTMENT',
        destinationWarehouse: whA1._id,
        items: [{ product: productA._id, quantity: 2 }],
        notes: 'Found two extra units',
      });
    expect(adjReq.status).toBe(201);
    expect(adjReq.body.status).toBe('DRAFT');
    expect(adjReq.body.approvalStatus).toBe('PENDING');

    // Worker CANNOT self-validate / apply adjustment
    const workerValidateAdj = await request(app)
      .post(`/api/v1/inventory/operations/${adjReq.body._id}/validate`)
      .set(h(workerWh1Token, companyA._id));
    expect(workerValidateAdj.status).toBe(403);

    // Manager approves + validates adjustment cleanly
    const mgrApproveAdj = await request(app)
      .put(`/api/v1/inventory/operations/${adjReq.body._id}/approve`)
      .set(h(managerAToken, companyA._id));
    expect(mgrApproveAdj.status).toBe(200);

    // Transfer created by Admin, rejected if Worker tries to approve/reject
    const mgrTr = await request(app)
      .post('/api/v1/inventory/operations')
      .set(h(managerAToken, companyA._id))
      .send({
        type: 'TRANSFER',
        sourceWarehouse: whA1._id,
        destinationWarehouse: whA2._id,
        items: [{ product: productA._id, quantity: 4 }],
      });
    expect(mgrTr.status).toBe(201);

    expect(
      (await request(app).put(`/api/v1/inventory/operations/${mgrTr.body._id}/approve`).set(h(workerWh1Token, companyA._id))).status
    ).toBe(403);
    expect(
      (await request(app).put(`/api/v1/inventory/operations/${mgrTr.body._id}/reject`).set(h(workerWh1Token, companyA._id))).status
    ).toBe(403);

    // Reports blocked for Worker (403) and accessible for Manager (200)
    for (const path of ['/api/v1/inventory/ledger', '/api/v1/inventory/valuation', '/api/v1/inventory/valuation/pdf', '/api/v1/inventory/aging']) {
      expect((await request(app).get(path).set(h(workerWh1Token, companyA._id))).status).toBe(403);
      expect((await request(app).get(path).set(h(managerAToken, companyA._id))).status).toBe(200);
    }

    // Audits: Worker cannot create, CAN count/submit, cannot approve
    expect(
      (
        await request(app)
          .post('/api/v1/audits')
          .set(h(workerWh1Token, companyA._id))
          .send({ warehouse: whA1._id, productIds: [productA._id] })
      ).status
    ).toBe(403);

    const mgrAudit = await request(app)
      .post('/api/v1/audits')
      .set(h(managerAToken, companyA._id))
      .send({ warehouse: whA1._id, productIds: [productA._id] });
    expect(mgrAudit.status).toBe(201);

    const itemId = mgrAudit.body.items[0]._id;
    expect(
      (
        await request(app)
          .put(`/api/v1/audits/${mgrAudit.body._id}/count`)
          .set(h(workerWh1Token, companyA._id))
          .send({ items: [{ _id: itemId, countedQuantity: 50 }] })
      ).status
    ).toBe(200);
    expect(
      (await request(app).post(`/api/v1/audits/${mgrAudit.body._id}/submit`).set(h(workerWh1Token, companyA._id))).status
    ).toBe(200);
    expect(
      (await request(app).post(`/api/v1/audits/${mgrAudit.body._id}/approve`).set(h(workerWh1Token, companyA._id))).status
    ).toBe(403);
  });

  test('7. Warehouse SELECTED scoping + zero-access SELECTED ([]) across Warehouses, Stock, Operations & Invoices', async () => {
    // Worker 1 (WH_A1) can see WH_A1, NOT WH_A2
    const whListW1 = await request(app).get('/api/v1/warehouses').set(h(workerWh1Token, companyA._id));
    expect(whListW1.status).toBe(200);
    expect(whListW1.body.map((w) => String(w._id))).toEqual([String(whA1._id)]);

    expect((await request(app).get(`/api/v1/warehouses/${whA2._id}`).set(h(workerWh1Token, companyA._id))).status).toBe(403);

    // Worker with SELECTED + [] gets empty lists everywhere and 403 on WH_A1 specifics
    const emptyWh = await request(app).get('/api/v1/warehouses').set(h(workerEmptyToken, companyA._id));
    expect(emptyWh.status).toBe(200);
    expect(emptyWh.body).toEqual([]);

    const emptyOps = await request(app).get('/api/v1/inventory/operations').set(h(workerEmptyToken, companyA._id));
    expect(emptyOps.status).toBe(200);
    expect(emptyOps.body).toEqual([]);

    const emptyStock = await request(app).get('/api/v1/inventory/stock').set(h(workerEmptyToken, companyA._id));
    expect(emptyStock.status).toBe(200);
    expect(emptyStock.body).toEqual([]);

    const emptyInv = await request(app).get('/api/v1/invoices').set(h(workerEmptyToken, companyA._id));
    expect(emptyInv.status).toBe(200);
    expect(emptyInv.body).toEqual([]);

    expect((await request(app).get(`/api/v1/warehouses/${whA1._id}`).set(h(workerEmptyToken, companyA._id))).status).toBe(403);
  });

  test('8. Team Management, Removal Request Lifecycle (keeps ACTIVE until approved), Suspension & Company Settings guards', async () => {
    // Worker cannot view team or request removals or edit company settings
    expect((await request(app).get('/api/v1/companies/members').set(h(workerWh1Token, companyA._id))).status).toBe(403);
    expect((await request(app).put('/api/v1/companies/current').set(h(managerAToken, companyA._id)).send({ name: 'Hacked' })).status).toBe(403);

    // Manager CANNOT request removal of Admin or Manager
    const mgrOnAdmin = await request(app)
      .post(`/api/v1/companies/members/${adminAMembership._id}/request-removal`)
      .set(h(managerAToken, companyA._id))
      .send({ reason: 'Unauthorized attempt' });
    expect(mgrOnAdmin.status).toBe(403);

    const manager2 = await User.create({ name: 'Manager Two', email: 'mgr2.a@kf.test', password: 'Password123!', role: 'MANAGER' });
    const manager2Membership = await Membership.create({
      userId: manager2._id,
      companyId: companyA._id,
      role: 'MANAGER',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
    });

    const mgrOnOtherMgr = await request(app)
      .post(`/api/v1/companies/members/${manager2Membership._id}/request-removal`)
      .set(h(managerAToken, companyA._id))
      .send({ reason: 'Another manager target' });
    expect(mgrOnOtherMgr.status).toBe(403);

    // Manager CAN request removal of Worker; Worker stays ACTIVE!
    const reqRem = await request(app)
      .post(`/api/v1/companies/members/${workerWh1Membership._id}/request-removal`)
      .set(h(managerAToken, companyA._id))
      .send({ reason: 'Shift reassigned' });
    expect(reqRem.status).toBe(200);
    expect(reqRem.body.membership.status).toBe('ACTIVE');
    expect(reqRem.body.membership.removalRequest.status).toBe('PENDING');

    // Duplicate removal request -> 409
    const dupRem = await request(app)
      .post(`/api/v1/companies/members/${workerWh1Membership._id}/request-removal`)
      .set(h(managerAToken, companyA._id))
      .send({ reason: 'Duplicate attempt' });
    expect(dupRem.status).toBe(409);

    // Manager CANNOT approve removal
    expect(
      (await request(app).post(`/api/v1/companies/members/${workerWh1Membership._id}/approve-removal`).set(h(managerAToken, companyA._id))).status
    ).toBe(403);

    // Admin rejects removal -> Worker remains ACTIVE & status cleared to REJECTED
    const rejRem = await request(app)
      .post(`/api/v1/companies/members/${workerWh1Membership._id}/reject-removal`)
      .set(h(adminAToken, companyA._id));
    expect(rejRem.status).toBe(200);
    expect(rejRem.body.membership.status).toBe('ACTIVE');
    expect(rejRem.body.membership.removalRequest.status).toBe('REJECTED');

    // Manager cannot suspend, change role, or assign warehouses
    expect(
      (
        await request(app)
          .put(`/api/v1/companies/members/${workerWh1Membership._id}/status`)
          .set(h(managerAToken, companyA._id))
          .send({ status: 'SUSPENDED' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/companies/members/${workerWh1Membership._id}/role`)
          .set(h(managerAToken, companyA._id))
          .send({ role: 'MANAGER' })
      ).status
    ).toBe(403);

    // Suspend worker -> immediately fails next authenticated call with 403 MEMBERSHIP_SUSPENDED
    const suspendRes = await request(app)
      .put(`/api/v1/companies/members/${workerWh1Membership._id}/status`)
      .set(h(adminAToken, companyA._id))
      .send({ status: 'SUSPENDED' });
    expect(suspendRes.status).toBe(200);

    const suspendedAccess = await request(app).get('/api/v1/products').set(h(workerWh1Token, companyA._id));
    expect(suspendedAccess.status).toBe(403);
    expect(suspendedAccess.body.code).toBe('MEMBERSHIP_SUSPENDED');

    // Reactivate -> dynamic permission update (promote to MANAGER + ALL warehouses) takes effect immediately on next request!
    await request(app)
      .put(`/api/v1/companies/members/${workerWh1Membership._id}/status`)
      .set(h(adminAToken, companyA._id))
      .send({ status: 'ACTIVE' });
    await request(app)
      .put(`/api/v1/companies/members/${workerWh1Membership._id}`)
      .set(h(adminAToken, companyA._id))
      .send({ role: 'MANAGER', warehouseAccessMode: 'ALL' });

    const promotedLedger = await request(app).get('/api/v1/inventory/ledger').set(h(workerWh1Token, companyA._id));
    expect(promotedLedger.status).toBe(200);

    // Re-request removal on workerWh2 & approve cleanly
    const workerWh2Memb = await Membership.findOne({ userId: workerWh2._id, companyId: companyA._id });
    const req2 = await request(app)
      .post(`/api/v1/companies/members/${workerWh2Memb._id}/request-removal`)
      .set(h(managerAToken, companyA._id))
      .send({ reason: 'Contract ended' });
    expect(req2.status).toBe(200);

    const app2 = await request(app)
      .post(`/api/v1/companies/members/${workerWh2Memb._id}/approve-removal`)
      .set(h(adminAToken, companyA._id));
    expect(app2.status).toBe(200);
    expect(await Membership.findById(workerWh2Memb._id)).toBeNull();
  });

  test('9. Multi-Company Switching, Cross-Company Isolation & Personal Profile Access across all roles', async () => {
    // adminA has COMPANY_ADMIN in Company A, WORKER in Company B
    const inA = await request(app).get('/api/v1/companies/current').set(h(adminAToken, companyA._id));
    expect(inA.status).toBe(200);

    const inBSettings = await request(app).get('/api/v1/companies/current').set(h(adminAToken, companyB._id));
    expect(inBSettings.status).toBe(403); // Only WORKER in Company B!

    // Cross-company product read denied
    const crossRead = await request(app).get(`/api/v1/products/${productA._id}`).set(h(adminBToken, companyB._id));
    expect([403, 404]).toContain(crossRead.status);

    // Personal profile works even for WORKER
    const profRes = await request(app)
      .put('/api/v1/auth/profile')
      .set(h(workerWh1Token, companyA._id))
      .send({ name: 'Updated Worker One' });
    expect(profRes.status).toBe(200);
    expect(multiCompanyWorkerBMemb.role).toBe('WORKER');
  });
});
