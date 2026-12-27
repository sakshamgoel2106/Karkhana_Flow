const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Invoice = require('../models/Invoice');
const { getJwtSecret } = require('../config/env');
const { hasPermission } = require('../utils/permissionService');
const { runEnterpriseUpgradeMigration } = require('../scripts/migrateEnterpriseSettingsAndMemberships');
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

const signToken = (user) =>
  jwt.sign({ id: user._id, tv: user.tokenVersion ?? 0 }, getJwtSecret(), { expiresIn: '7d' });

const h = (token, companyId) => ({
  Authorization: `Bearer ${token}`,
  ...(companyId ? { 'x-company-id': String(companyId) } : {}),
});

describe('Financial Precision, Status Rules, Suspended Removal & Legacy Migration Regression Suite', () => {
  let admin, manager, worker;
  let adminToken, managerToken;
  let companyA, companyB;
  let whA, productA;

  beforeEach(async () => {
    admin = await User.create({ name: 'Admin', email: 'fin.admin@kf.test', password: 'Password#123' });
    manager = await User.create({ name: 'Manager', email: 'fin.manager@kf.test', password: 'Password#123' });
    worker = await User.create({ name: 'Worker', email: 'fin.worker@kf.test', password: 'Password#123' });

    adminToken = signToken(admin);
    managerToken = signToken(manager);

    companyA = await Company.create({ name: 'Precision Co', code: 'PRECA', createdBy: admin._id });
    companyB = await Company.create({ name: 'Backup Co', code: 'BACKB', createdBy: admin._id });

    whA = await Warehouse.create({ company: companyA._id, owner: admin._id, name: 'Main WH', code: 'WH-P-01', isActive: true });
    productA = await Product.create({ company: companyA._id, owner: admin._id, name: 'Cable Reel', sku: 'CBL-1', costPrice: 100, sellingPrice: 200 });

    await Membership.create({ userId: admin._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    await Membership.create({ userId: manager._id, companyId: companyA._id, role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    await Membership.create({ userId: worker._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [whA._id] });
  });

  test('Group B1: Preserves 2-decimal paise precision across stats, list, detail & excludes DRAFT and CANCELLED from totals', async () => {
    // Draft 500 + Cancelled 2000 + Sent 500.75 + PartiallyPaid 1250.50 (paid 250.25)
    await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-DRAFT',
      sourceWarehouse: whA._id,
      customer: { name: 'Draft Buyer', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 1, unitPrice: 500, lineTotal: 500 }],
      subtotal: 500,
      totalAmount: 500,
      status: 'DRAFT',
    });

    await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-CANC',
      sourceWarehouse: whA._id,
      customer: { name: 'Cancelled Buyer', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 1, unitPrice: 2000, lineTotal: 2000 }],
      subtotal: 2000,
      totalAmount: 2000,
      status: 'CANCELLED',
    });

    const invDec1 = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-DEC-1',
      sourceWarehouse: whA._id,
      customer: { name: 'Dec Buyer 1', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 1, unitPrice: 500.75, lineTotal: 500.75 }],
      subtotal: 500.75,
      totalAmount: 500.75,
      status: 'SENT',
    });

    const invDec2 = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-DEC-2',
      sourceWarehouse: whA._id,
      customer: { name: 'Dec Buyer 2', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 1, unitPrice: 1250.5, lineTotal: 1250.5 }],
      subtotal: 1250.5,
      totalAmount: 1250.5,
      paidAmount: 250.25,
      status: 'PARTIALLY_PAID',
      payments: [{ receiptNumber: 'RC-1', amount: 250.25, paymentMethod: 'CASH', status: 'SUCCESS' }],
    });

    const statsRes = await request(app).get('/api/v1/invoices/stats').set(h(managerToken, companyA._id));
    expect(statsRes.status).toBe(200);
    // Expected: totalBilled = 500.75 + 1250.50 = 1751.25 (never rounded to whole rupees, excludes DRAFT 500 & CANCELLED 2000)
    expect(statsRes.body.totalBilled).toBe(1751.25);
    expect(statsRes.body.totalPaid).toBe(250.25);
    expect(statsRes.body.totalOutstanding).toBe(1501);
    expect(statsRes.body.draftCount).toBe(1);
    expect(statsRes.body.totalInvoices).toBe(2);
    expect(statsRes.body.pendingCount).toBe(2);

    const listRes = await request(app).get('/api/v1/invoices').set(h(managerToken, companyA._id));
    expect(listRes.status).toBe(200);
    const d1 = listRes.body.find((i) => String(i._id) === String(invDec1._id));
    const d2 = listRes.body.find((i) => String(i._id) === String(invDec2._id));
    const draftRow = listRes.body.find((i) => i.status === 'DRAFT');
    expect(d1.financialSummary.outstandingAmount).toBe(500.75);
    expect(d2.financialSummary.outstandingAmount).toBe(1000.25);
    expect(draftRow.financialSummary.outstandingAmount).toBe(0);
    expect(draftRow.financialSummary.canCollectPayment).toBe(false);
  });

  test('Group B2: Credit adjustments, bounced payments & pending clearance reservations agree across APIs', async () => {
    // 1. Invoice 1000, Payment 400, Credit 100 => Outstanding 500
    const inv1 = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-CRED-1',
      sourceWarehouse: whA._id,
      customer: { name: 'Credit Co', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 5, unitPrice: 200, lineTotal: 1000 }],
      subtotal: 1000,
      totalAmount: 1000,
      creditAdjustments: 100,
      paidAmount: 400,
      status: 'PARTIALLY_PAID',
      payments: [{ receiptNumber: 'RC-C1', amount: 400, paymentMethod: 'UPI', status: 'SUCCESS' }],
    });

    const statsAfterCred = await request(app).get('/api/v1/invoices/stats').set(h(managerToken, companyA._id));
    expect(statsAfterCred.body.totalBilled).toBe(900);
    expect(statsAfterCred.body.totalPaid).toBe(400);
    expect(statsAfterCred.body.totalOutstanding).toBe(500);

    const detail1 = await request(app).get(`/api/v1/invoices/${inv1._id}`).set(h(managerToken, companyA._id));
    expect(detail1.body.financialSummary.outstandingAmount).toBe(500);

    // 2. Pending clearance reserves remaining 500 -> prevents duplicate over-collection
    const pendPay = await request(app)
      .post(`/api/v1/invoices/${inv1._id}/payment`)
      .set(h(managerToken, companyA._id))
      .send({ amount: 500, paymentMethod: 'CHEQUE', chequeNumber: 'CHQ-1', status: 'PENDING_CLEARANCE' });
    expect(pendPay.status).toBe(200);
    expect(pendPay.body.invoice.financialSummary.pendingClearanceAmount).toBe(500);
    expect(pendPay.body.invoice.financialSummary.collectibleAmount).toBe(0);

    const dupOver = await request(app)
      .post(`/api/v1/invoices/${inv1._id}/payment`)
      .set(h(managerToken, companyA._id))
      .send({ amount: 100, paymentMethod: 'CASH' });
    expect(dupOver.status).toBe(400);

    // 3. Successful 300 + Bounced 200 on 1000 => Outstanding 700
    const invBounced = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'INV-BNC-1',
      sourceWarehouse: whA._id,
      customer: { name: 'Bounced Buyer', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: productA._id, name: 'Cable', quantity: 5, unitPrice: 200, lineTotal: 1000 }],
      subtotal: 1000,
      totalAmount: 1000,
      paidAmount: 300,
      status: 'PARTIALLY_PAID',
      payments: [
        { receiptNumber: 'RC-B1', amount: 300, paymentMethod: 'CASH', status: 'SUCCESS' },
        { receiptNumber: 'RC-B2', amount: 200, paymentMethod: 'CHEQUE', status: 'BOUNCED' },
      ],
    });
    const detailBnc = await request(app).get(`/api/v1/invoices/${invBounced._id}`).set(h(managerToken, companyA._id));
    expect(detailBnc.body.financialSummary.outstandingAmount).toBe(700);
  });

  test('Group C & Legacy Migration: Rejection never reactivates SUSPENDED member; legacy PENDING_REMOVAL stays restricted', async () => {
    const workerMemb = await Membership.findOne({ userId: worker._id, companyId: companyA._id });

    // Manager requests removal -> Worker stays ACTIVE with removalRequest.status = PENDING
    const reqRem = await request(app)
      .post(`/api/v1/companies/members/${workerMemb._id}/request-removal`)
      .set(h(managerToken, companyA._id))
      .send({ reason: 'Offboarding review' });
    expect(reqRem.status).toBe(200);
    expect(reqRem.body.membership.status).toBe('ACTIVE');

    // Admin independently suspends worker
    const suspRes = await request(app)
      .put(`/api/v1/companies/members/${workerMemb._id}/status`)
      .set(h(adminToken, companyA._id))
      .send({ status: 'SUSPENDED' });
    expect(suspRes.status).toBe(200);

    // Admin rejects removal request -> member MUST remain SUSPENDED!
    const rejRes = await request(app)
      .post(`/api/v1/companies/members/${workerMemb._id}/reject-removal`)
      .set(h(adminToken, companyA._id))
      .send({ reason: 'Keep on hold' });
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.membership.status).toBe('SUSPENDED');
    expect(rejRes.body.membership.removalRequest.status).toBe('REJECTED');

    // Suspended worker in Company A falls back to Company B when active in B, or gets hasSuspendedMemberships=true when no active companies exist
    const workerToken = signToken(worker);
    const allSuspMe = await request(app).get('/api/v1/auth/me').set(h(workerToken));
    expect(allSuspMe.status).toBe(200);
    expect(allSuspMe.body.hasCompany).toBe(false);
    expect(allSuspMe.body.hasSuspendedMemberships).toBe(true);
    expect(allSuspMe.body.restrictedCompanies).toHaveLength(1);

    await Membership.create({ userId: worker._id, companyId: companyB._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    const fallbackMe = await request(app).get('/api/v1/auth/me').set(h(workerToken));
    expect(fallbackMe.status).toBe(200);
    expect(String(fallbackMe.body.activeCompany._id)).toBe(String(companyB._id));

    // Legacy PENDING_REMOVAL membership stays restricted across migration, permissionService, and protect()
    const legacyUser = await User.create({ name: 'Legacy Rem', email: 'legacy.rem@kf.test', password: 'Password#123' });
    const legacyMemb = await Membership.create({
      userId: legacyUser._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'PENDING_REMOVAL',
      removalRequest: { reason: 'Legacy flagged' },
    });

    const migReport = await runEnterpriseUpgradeMigration({ apply: true });
    expect(migReport.memberships.legacyPendingReview.some((x) => x.membershipId === String(legacyMemb._id))).toBe(true);

    const legacyAfter = await Membership.findById(legacyMemb._id).lean();
    expect(legacyAfter.status).toBe('PENDING_REMOVAL'); // Never auto-reactivated!
    expect(hasPermission({ membership: legacyAfter }, 'products.view')).toBe(false);

    const legacyApiTry = await request(app)
      .get('/api/v1/products')
      .set(h(signToken(legacyUser), companyA._id));
    expect(legacyApiTry.status).toBe(403);
    expect(legacyApiTry.body.code).toBe('MEMBERSHIP_PENDING_REMOVAL');
  });
});
