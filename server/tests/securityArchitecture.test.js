const request = require('supertest');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Invitation = require('../models/Invitation');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const Supplier = require('../models/Supplier');
const Operation = require('../models/Operation');
const Invoice = require('../models/Invoice');
const TeamActivity = require('../models/TeamActivity');
const { getJwtSecret } = require('../config/env');
const { clearRateLimitsForTest } = require('../middleware/rateLimit.middleware');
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
  delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
  clearRateLimitsForTest();
  await clearTestDB();
});

const signUserToken = (user, overrides = {}) =>
  jwt.sign(
    { id: user._id, tv: user.tokenVersion ?? 0, ...overrides },
    getJwtSecret(),
    { expiresIn: '7d' }
  );

const hdrs = (token, companyId) => ({
  Authorization: `Bearer ${token}`,
  ...(companyId ? { 'x-company-id': String(companyId) } : {}),
});

describe('Defensive Security Architecture & Multi-Company Isolation Regression Suite', () => {
  let companyA, companyB, companyC;
  let whA1, whA2, whB1, whB2, whC1, whC2;
  let user1, user2, user3;
  let token1, token2, token3;

  beforeEach(async () => {
    user1 = await User.create({
      name: 'Saksham User1',
      email: 'saksham.u1@kf-sec.test',
      password: 'Password#123',
      role: 'WORKER',
    });
    user2 = await User.create({
      name: 'Manager User2',
      email: 'manager.u2@kf-sec.test',
      password: 'Password#123',
      role: 'WORKER',
    });
    user3 = await User.create({
      name: 'Operator User3',
      email: 'worker.u3@kf-sec.test',
      password: 'Password#123',
      role: 'WORKER',
    });

    token1 = signUserToken(user1);
    token2 = signUserToken(user2);
    token3 = signUserToken(user3);

    companyA = await Company.create({ name: 'Sai Industries', code: 'SAIIND', createdBy: user1._id });
    companyB = await Company.create({ name: 'ABC Traders', code: 'ABCTRD', createdBy: user3._id });
    companyC = await Company.create({ name: 'XYZ Enterprises', code: 'XYZENT', createdBy: user1._id });

    whA1 = await Warehouse.create({ company: companyA._id, owner: user1._id, name: 'Warehouse A1', code: 'WH-MAIN-01', isActive: true });
    whA2 = await Warehouse.create({ company: companyA._id, owner: user1._id, name: 'Warehouse A2', code: 'WH-SEC-02', isActive: true });
    whB1 = await Warehouse.create({ company: companyB._id, owner: user3._id, name: 'Warehouse B1', code: 'WH-MAIN-01', isActive: true });
    whB2 = await Warehouse.create({ company: companyB._id, owner: user3._id, name: 'Warehouse B2', code: 'WH-SEC-02', isActive: true });
    whC1 = await Warehouse.create({ company: companyC._id, owner: user1._id, name: 'Warehouse C1', code: 'WH-MAIN-01', isActive: true });
    whC2 = await Warehouse.create({ company: companyC._id, owner: user1._id, name: 'Warehouse C2', code: 'WH-SEC-02', isActive: true });

    // User 1: A=COMPANY_ADMIN (ALL), B=WORKER (SELECTED B1), C=MANAGER (SELECTED C1)
    await Membership.create({ userId: user1._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    await Membership.create({ userId: user1._id, companyId: companyB._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [whB1._id] });
    await Membership.create({ userId: user1._id, companyId: companyC._id, role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [whC1._id] });

    // User 2: A=MANAGER (ALL), B=no membership
    await Membership.create({ userId: user2._id, companyId: companyA._id, role: 'MANAGER', status: 'ACTIVE', warehouseAccessMode: 'ALL' });

    // User 3: A=WORKER (SELECTED A1), B=COMPANY_ADMIN (ALL)
    await Membership.create({ userId: user3._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'SELECTED', warehouseIds: [whA1._id] });
    await Membership.create({ userId: user3._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
  });

  test('Group A: Session invalidation on password change, reset, logout-all, expiration, and auth rate limiting', async () => {
    // 1. Expired JWT fails with 401
    const expiredToken = jwt.sign({ id: user1._id, tv: 0 }, getJwtSecret(), { expiresIn: '-10s' });
    const expRes = await request(app).get('/api/v1/auth/me').set(hdrs(expiredToken, companyA._id));
    expect(expRes.status).toBe(401);
    expect(expRes.body.code).toBe('SESSION_EXPIRED');

    // 2. Changing password invalidates old token immediately and returns new active token
    const oldToken = token1;
    const changePw = await request(app)
      .put('/api/v1/auth/password')
      .set(hdrs(oldToken, companyA._id))
      .send({ currentPassword: 'Password#123', newPassword: 'NewPassword#456' });
    expect(changePw.status).toBe(200);
    expect(changePw.body.token).toBeTruthy();

    const staleCall = await request(app).get('/api/v1/auth/me').set(hdrs(oldToken, companyA._id));
    expect(staleCall.status).toBe(401);
    expect(staleCall.body.code).toBe('SESSION_INVALIDATED');

    const freshCall = await request(app).get('/api/v1/auth/me').set(hdrs(changePw.body.token, companyA._id));
    expect(freshCall.status).toBe(200);

    // 3. /auth/logout-all immediately revokes fresh token
    const logoutAll = await request(app).post('/api/v1/auth/logout-all').set(hdrs(changePw.body.token, companyA._id));
    expect(logoutAll.status).toBe(200);

    const postLogoutAll = await request(app).get('/api/v1/auth/me').set(hdrs(changePw.body.token, companyA._id));
    expect(postLogoutAll.status).toBe(401);

    // 4. Rate limiter blocks excessive repeated failed login attempts with 429
    process.env.ENABLE_RATE_LIMIT_IN_TEST = '1';
    for (let i = 0; i < 25; i += 1) {
      await request(app).post('/api/v1/auth/login').send({ email: 'saksham.u1@kf-sec.test', password: 'Wrong' });
    }
    const throttled = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'saksham.u1@kf-sec.test', password: 'Wrong' });
    expect(throttled.status).toBe(429);
    expect(throttled.body.code).toBe('AUTH_RATE_LIMITED');
  });

  test('Group B: Strict multi-company isolation across overlapping SKUs, warehouse codes, suppliers, billing, and no-membership blocks', async () => {
    // Company A & Company B legitimately use identical SKU and supplier codes independently
    const prodA = await Product.create({ company: companyA._id, owner: user1._id, name: 'Motor Coil A', sku: 'SHARED-SKU-100', costPrice: 200, sellingPrice: 300 });
    const prodB = await Product.create({ company: companyB._id, owner: user3._id, name: 'Motor Coil B', sku: 'SHARED-SKU-100', costPrice: 250, sellingPrice: 350 });
    await Supplier.create({ company: companyA._id, owner: user1._id, name: 'Apex Steel A', code: 'SUP-0001' });
    await Supplier.create({ company: companyB._id, owner: user3._id, name: 'Apex Steel B', code: 'SUP-0001' });

    await Stock.create({ company: companyA._id, owner: user1._id, product: prodA._id, warehouse: whA1._id, quantity: 40 });
    await Stock.create({ company: companyB._id, owner: user3._id, product: prodB._id, warehouse: whB1._id, quantity: 90 });

    // User 1 viewing A sees only A data & ADMIN perms; viewing B sees only B data & WORKER perms
    const resA = await request(app).get('/api/v1/inventory/stock').set(hdrs(token1, companyA._id));
    expect(resA.status).toBe(200);
    expect(resA.body).toHaveLength(1);
    expect(resA.body[0].product.name).toBe('Motor Coil A');

    const resB = await request(app).get('/api/v1/inventory/stock').set(hdrs(token1, companyB._id));
    expect(resB.status).toBe(200);
    expect(resB.body).toHaveLength(1);
    expect(resB.body[0].product.name).toBe('Motor Coil B');

    // User 2 has NO membership in Company B -> 403 COMPANY_ACCESS_DENIED
    const noAccessB = await request(app).get('/api/v1/products').set(hdrs(token2, companyB._id));
    expect(noAccessB.status).toBe(403);
    expect(noAccessB.body.code).toBe('COMPANY_ACCESS_DENIED');

    // User 1 reading User B product ID under Company A context returns 404
    const crossRead = await request(app).get(`/api/v1/products/${prodB._id}`).set(hdrs(token1, companyA._id));
    expect(crossRead.status).toBe(404);
  });

  test('Group C: Company-specific default warehouse per membership, inactive rejection, revocation cleanup, and safe migration', async () => {
    // User 1 sets whA1 for Company A, whB1 for Company B, whC1 for Company C
    expect(
      (
        await request(app)
          .put('/api/v1/auth/profile')
          .set(hdrs(token1, companyA._id))
          .send({ personalPreferences: { defaultWarehouseId: String(whA1._id) } })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .put('/api/v1/auth/profile')
          .set(hdrs(token1, companyB._id))
          .send({ personalPreferences: { defaultWarehouseId: String(whB1._id) } })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .put('/api/v1/auth/profile')
          .set(hdrs(token1, companyC._id))
          .send({ personalPreferences: { defaultWarehouseId: String(whC1._id) } })
      ).status
    ).toBe(200);

    // Switching companies resolves each company's independent default warehouse cleanly
    const meA = await request(app).get('/api/v1/auth/me').set(hdrs(token1, companyA._id));
    const meB = await request(app).get('/api/v1/auth/me').set(hdrs(token1, companyB._id));
    const meC = await request(app).get('/api/v1/auth/me').set(hdrs(token1, companyC._id));
    expect(String(meA.body.activeMembership.preferences.defaultWarehouseId)).toBe(String(whA1._id));
    expect(String(meB.body.activeMembership.preferences.defaultWarehouseId)).toBe(String(whB1._id));
    expect(String(meC.body.activeMembership.preferences.defaultWarehouseId)).toBe(String(whC1._id));

    // Selecting restricted whB2 under Company B fails validation
    const restrictedFail = await request(app)
      .put('/api/v1/auth/profile')
      .set(hdrs(token1, companyB._id))
      .send({ personalPreferences: { defaultWarehouseId: String(whB2._id) } });
    expect(restrictedFail.status).toBe(400);

    // Inactive warehouse cannot be chosen as default
    const whInactive = await Warehouse.create({ company: companyA._id, owner: user1._id, name: 'Closed WH', code: 'WH-OFF-09', isActive: false });
    const inactiveFail = await request(app)
      .put('/api/v1/auth/profile')
      .set(hdrs(token1, companyA._id))
      .send({ personalPreferences: { defaultWarehouseId: String(whInactive._id) } });
    expect(inactiveFail.status).toBe(400);

    // When Company B admin changes User 1's warehouse assignment from [whB1] to [whB2], whB1 default clears automatically in B only!
    const membB = await Membership.findOne({ userId: user1._id, companyId: companyB._id });
    const updateWh = await request(app)
      .put(`/api/v1/companies/members/${membB._id}/warehouses`)
      .set(hdrs(token3, companyB._id))
      .send({ warehouseAccessMode: 'SELECTED', warehouseIds: [String(whB2._id)] });
    expect(updateWh.status).toBe(200);

    const meBAfter = await request(app).get('/api/v1/auth/me').set(hdrs(token1, companyB._id));
    expect(meBAfter.body.activeMembership.preferences.defaultWarehouseId).toBeNull();
    const meAAfter = await request(app).get('/api/v1/auth/me').set(hdrs(token1, companyA._id));
    expect(String(meAAfter.body.activeMembership.preferences.defaultWarehouseId)).toBe(String(whA1._id));

    // Idempotent migration copies legacy User.personalPreferences.defaultWarehouseId ONLY to matching company membership
    const legacyUser = await User.create({
      name: 'Legacy Pref User',
      email: 'legacy.pref@kf-sec.test',
      password: 'Password#123',
      personalPreferences: { defaultWarehouseId: whA2._id },
    });
    const mA = await Membership.create({ userId: legacyUser._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'ALL' });
    const mB = await Membership.create({ userId: legacyUser._id, companyId: companyB._id, role: 'WORKER', status: 'ACTIVE', warehouseAccessMode: 'ALL' });

    const dry = await runEnterpriseUpgradeMigration({ apply: false });
    expect(dry.memberships.updated).toBeGreaterThanOrEqual(1);
    const applied = await runEnterpriseUpgradeMigration({ apply: true });
    expect(applied.memberships.updated).toBeGreaterThanOrEqual(1);

    const mAAfter = await Membership.findById(mA._id).lean();
    const mBAfter = await Membership.findById(mB._id).lean();
    expect(String(mAAfter.preferences.defaultWarehouseId)).toBe(String(whA2._id));
    expect(mBAfter.preferences?.defaultWarehouseId || null).toBeNull();
  });

  test('Group C2 & D: Atomic invitation acceptance under concurrency, suspended block, and default active selection', async () => {
    // Create invitation for user2 into Company C
    const rawToken = 'invite-sec-concurrent-token-123';
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await Invitation.create({
      companyId: companyC._id,
      email: user2.email,
      role: 'WORKER',
      warehouseIds: [whC2._id],
      tokenHash,
      invitedBy: user1._id,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 3600 * 1000),
    });

    // Two concurrent accept requests -> strictly one 200, one non-200 (400 or 409)
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/companies/invitations/accept').set(hdrs(token2, companyA._id)).send({ token: rawToken }),
      request(app).post('/api/v1/companies/invitations/accept').set(hdrs(token2, companyA._id)).send({ token: rawToken }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([400, 409]).toContain(statuses[1]);

    // User 2 retains Company A Manager role AND now has Company C Worker membership
    const u2A = await request(app).get('/api/v1/auth/me').set(hdrs(token2, companyA._id));
    const u2C = await request(app).get('/api/v1/auth/me').set(hdrs(token2, companyC._id));
    expect(u2A.body.activeMembership.role).toBe('MANAGER');
    expect(u2C.body.activeMembership.role).toBe('WORKER');
    expect(String(u2C.body.activeMembership.warehouseIds[0]._id)).toBe(String(whC2._id));

    // Suspended membership must not be auto-selected on default sign-in nor silently reactivated by an invitation
    const userSusp = await User.create({ name: 'Suspended Default Test', email: 'susp.def@kf-sec.test', password: 'Password#123' });
    await Membership.create({ userId: userSusp._id, companyId: companyA._id, role: 'WORKER', status: 'SUSPENDED' });
    await Membership.create({ userId: userSusp._id, companyId: companyB._id, role: 'WORKER', status: 'ACTIVE' });
    const suspToken = signUserToken(userSusp);

    const defMe = await request(app).get('/api/v1/auth/me').set(hdrs(suspToken));
    expect(defMe.status).toBe(200);
    expect(String(defMe.body.activeCompany._id)).toBe(String(companyB._id));

    const suspInvRaw = 'invite-suspended-user-reactivate-block';
    await Invitation.create({
      companyId: companyA._id,
      email: userSusp.email,
      role: 'MANAGER',
      tokenHash: crypto.createHash('sha256').update(suspInvRaw).digest('hex'),
      invitedBy: user1._id,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 3600 * 1000),
    });
    const blockedReactivate = await request(app)
      .post('/api/v1/companies/invitations/accept')
      .set(hdrs(suspToken, companyB._id))
      .send({ token: suspInvRaw });
    expect(blockedReactivate.status).toBe(403);
    expect(blockedReactivate.body.code).toBe('MEMBERSHIP_SUSPENDED');
  });

  test('Group E & F: Company activity audit logs, historical invoice snapshots, and CORS allowlist enforcement', async () => {
    const prod = await Product.create({ company: companyA._id, owner: user1._id, name: 'Widget', sku: 'WGT-1', costPrice: 50, sellingPrice: 100 });
    await Stock.create({ company: companyA._id, owner: user1._id, product: prod._id, warehouse: whA1._id, quantity: 20 });

    // Settings update creates COMPANY_SETTINGS_UPDATED activity with actorRole and requestId
    const updRes = await request(app)
      .put('/api/v1/companies/current')
      .set(hdrs(token1, companyA._id))
      .send({ name: 'Sai Industries Updated' });
    expect(updRes.status).toBe(200);

    // Adjustment + payment + invoice cancel also write scoped company activity
    const adj = await Operation.create({
      company: companyA._id,
      owner: user1._id,
      user: user3._id,
      type: 'ADJUSTMENT',
      status: 'DRAFT',
      approvalStatus: 'PENDING',
      destinationWarehouse: whA1._id,
      items: [{ product: prod._id, quantity: 2 }],
    });
    await request(app).put(`/api/v1/inventory/operations/${adj._id}/approve`).set(hdrs(token2, companyA._id));

    const inv = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'SAI-2026-0001',
      sourceWarehouse: whA1._id,
      customer: { name: 'Buyer X', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: prod._id, name: 'Widget', sku: 'WGT-1', quantity: 2, unitPrice: 100, lineTotal: 200 }],
      subtotal: 200,
      totalAmount: 200,
      status: 'SENT',
      sellerSnapshot: { legalName: 'Original Snapshot Co' },
    });
    await request(app).post(`/api/v1/invoices/${inv._id}/payment`).set(hdrs(token2, companyA._id)).send({ amount: 50, paymentMethod: 'CASH' });

    const inv2 = await Invoice.create({
      company: companyA._id,
      invoiceNumber: 'SAI-2026-0002',
      sourceWarehouse: whA1._id,
      customer: { name: 'Buyer Y', gstRegistrationStatus: 'UNREGISTERED' },
      items: [{ product: prod._id, name: 'Widget', sku: 'WGT-1', quantity: 1, unitPrice: 100, lineTotal: 100 }],
      subtotal: 100,
      totalAmount: 100,
      status: 'DRAFT',
    });
    await request(app).put(`/api/v1/invoices/${inv2._id}/status`).set(hdrs(token1, companyA._id)).send({ status: 'CANCELLED' });

    // Original invoice sellerSnapshot unchanged by company rename
    const invReloaded = await Invoice.findById(inv._id).lean();
    expect(invReloaded.sellerSnapshot.legalName).toBe('Original Snapshot Co');

    const logs = await TeamActivity.find({ company: companyA._id }).lean();
    const actions = logs.map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining(['COMPANY_SETTINGS_UPDATED', 'STOCK_ADJUSTED', 'PAYMENT_RECORDED', 'INVOICE_CANCELLED'])
    );
    expect(logs.every((l) => Boolean(l.requestId))).toBe(true);

    // Company B does not see Company A activity
    const logsB = await request(app).get('/api/v1/companies/team-activity').set(hdrs(token3, companyB._id));
    expect(logsB.status).toBe(200);
    expect(logsB.body.activities).toEqual([]);

    // CORS blocks untrusted cross-origin request while allowing trusted CLIENT_URL
    const prevAllowed = process.env.ALLOWED_ORIGINS;
    process.env.ALLOWED_ORIGINS = 'https://app.karkhanaflow.example';
    try {
      const badOrigin = await request(app).get('/').set('Origin', 'https://evil-phishing.example');
      expect(badOrigin.status).toBe(403);
      const okOrigin = await request(app).get('/').set('Origin', 'https://app.karkhanaflow.example');
      expect(okOrigin.status).toBe(200);
    } finally {
      process.env.ALLOWED_ORIGINS = prevAllowed;
    }
  });
});
