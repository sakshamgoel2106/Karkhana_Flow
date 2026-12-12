const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const connectDB = require('../config/db');
const { redactSensitive, redactText } = require('../utils/appError');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const Reservation = require('../models/Reservation');
const Supplier = require('../models/Supplier');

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

const generateToken = (id, expiresIn = '30d') =>
  jwt.sign({ id }, getJwtSecret(), { expiresIn });

describe('Project-Wide Exception Handling, Redaction & Validation', () => {
  let admin, tokenAdmin, company, whA, whB;

  beforeEach(async () => {
    admin = await User.create({
      name: 'Ops Admin',
      email: 'ops@karkhanaflow.in',
      password: 'Password123!',
      role: 'ADMIN',
    });
    tokenAdmin = generateToken(admin._id);
    company = await Company.create({ name: 'Resilience Works', code: 'RESIL1', createdBy: admin._id });
    await Membership.create({ userId: admin._id, companyId: company._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    whA = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Main Bay', code: 'RES-A' });
    whB = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Branch B', code: 'RES-B' });
  });

  it('returns actionable auth errors: wrong credentials (401), missing fields with fieldErrors (400), expired session (401), and missing JWT config (500)', async () => {
    // 1. Empty login fields -> 400 VALIDATION_ERROR + fieldErrors
    const emptyRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('VALIDATION_ERROR');
    expect(emptyRes.body.fieldErrors).toHaveProperty('email');
    expect(emptyRes.body.fieldErrors).toHaveProperty('password');
    expect(emptyRes.body.requestId).toMatch(/^kf-/);

    // 2. Wrong credentials -> 401 INVALID_CREDENTIALS
    const wrongRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ops@karkhanaflow.in', password: 'WrongPassword!' });
    expect(wrongRes.status).toBe(401);
    expect(wrongRes.body.code).toBe('INVALID_CREDENTIALS');
    expect(wrongRes.body.message).toBe('Email or password is incorrect.');
    expect(wrongRes.body.stack).toBeUndefined();

    // 3. Expired JWT -> 401 SESSION_EXPIRED
    const expiredToken = jwt.sign({ id: admin._id }, getJwtSecret(), { expiresIn: '-10s' });
    const expRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expRes.status).toBe(401);
    expect(expRes.body.code).toBe('SESSION_EXPIRED');
    expect(expRes.body.message).toBe('Your session has expired. Please sign in again.');

    // 4. Malformed user token -> 401 INVALID_TOKEN
    const badTokRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer malformed.jwt.value');
    expect(badTokRes.status).toBe(401);
    expect(badTokRes.body.code).toBe('INVALID_TOKEN');

    // 5. Missing/placeholder JWT_SECRET -> 500 SERVER_CONFIG_ERROR (distinguished from 401 token error!)
    const prevSecret = process.env.JWT_SECRET;
    try {
      process.env.JWT_SECRET = 'your_jwt_secret_key_here';
      const cfgLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'ops@karkhanaflow.in', password: 'Password123!' });
      expect(cfgLoginRes.status).toBe(500);
      expect(cfgLoginRes.body.code).toBe('SERVER_CONFIG_ERROR');
      expect(cfgLoginRes.body.requestId).toBeDefined();
      expect(cfgLoginRes.body.message).not.toContain('your_jwt_secret_key_here');

      const cfgMeRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(cfgMeRes.status).toBe(500);
      expect(cfgMeRes.body.code).toBe('SERVER_CONFIG_ERROR');
    } finally {
      process.env.JWT_SECRET = prevSecret;
    }
  });

  it('stops operations with 503 DB_UNAVAILABLE when database connection fails', async () => {
    const uri = mongoose.connection._connectionString;
    await mongoose.disconnect();

    const connectSpy = jest.spyOn(mongoose, 'connect').mockRejectedValue(
      new Error('connect ECONNREFUSED mongodb+srv://user:supersecret@cluster0.mongodb.net/prod')
    );

    try {
      await expect(connectDB()).rejects.toMatchObject({
        statusCode: 503,
        code: 'DB_UNAVAILABLE',
      });

      const res = await request(app)
        .get('/api/v1/products')
        .set('Authorization', `Bearer ${tokenAdmin}`);

      expect(res.status).toBe(503);
      expect(res.body.code).toBe('DB_UNAVAILABLE');
      expect(res.body.message).toMatch(/Database/i);
      expect(res.body.message).not.toContain('supersecret');
      expect(res.body.requestId).toBeDefined();
    } finally {
      connectSpy.mockRestore();
      if (mongoose.connection.readyState === 0) {
        await mongoose.connect(uri);
      }
    }
  });

  it('maps duplicate SKU to actionable field error and reports row, column, correction, and saved rows on partial bulk import', async () => {
    await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ name: 'Brass Valve', sku: 'VAL-100', unitOfMeasure: 'Units', prices: [{ currency: 'INR', amount: 250 }] })
      .expect(201);

    const dupRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ name: 'Duplicate Valve', sku: 'VAL-100', prices: [{ currency: 'INR', amount: 300 }] });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.code).toBe('DUPLICATE_SKU');
    expect(dupRes.body.message).toBe('This SKU is already used in your company. Enter a different SKU.');
    expect(dupRes.body.fieldErrors?.sku).toBe('This SKU is already used in your company. Enter a different SKU.');

    // Partial bulk import: Row 1 valid, Row 2 duplicate SKU, Row 3 missing name, Row 4 invalid trackingMode
    const bulkRes = await request(app)
      .post('/api/v1/products/bulk')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        products: [
          { name: 'Steel Washer', sku: 'WSH-01', price: 25, unitOfMeasure: 'kg' },
          { name: 'Conflict Valve', sku: 'VAL-100', price: 200 },
          { name: '', sku: 'NO-NAME', price: 10 },
          { name: 'Bad Mode Item', sku: 'BAD-01', trackingMode: 'RFID' },
        ],
      });

    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.successCount).toBe(1);
    expect(bulkRes.body.failedCount).toBe(3);
    expect(bulkRes.body.savedRows).toEqual([
      expect.objectContaining({ row: 1, sku: 'WSH-01', name: 'Steel Washer' }),
    ]);
    expect(bulkRes.body.errors).toEqual([
      expect.objectContaining({ row: 2, column: 'sku', sku: 'VAL-100', correction: expect.stringMatching(/unused SKU/i) }),
      expect.objectContaining({ row: 3, column: 'name', correction: expect.stringMatching(/product name/i) }),
      expect.objectContaining({ row: 4, column: 'trackingMode', correction: expect.stringMatching(/QUANTITY, LOT_BATCH, or SERIAL/i) }),
    ]);
  });

  it('supports fractional quantities for kg/litres, enforces whole numbers for serials, allows 0 audit count, and returns exact available dispatch stock', async () => {
    const kgLotProd = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Industrial Resin',
      sku: 'RSN-KG',
      trackingMode: 'LOT_BATCH',
      unitOfMeasure: 'kg',
      costPrice: 200,
      prices: [{ currency: 'INR', amount: 300 }],
    });

    const serialProd = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Laser Sensor',
      sku: 'SNS-1',
      trackingMode: 'SERIAL',
      unitOfMeasure: 'Units',
      costPrice: 1000,
      prices: [{ currency: 'INR', amount: 1500 }],
    });

    const qtyProd = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Control Switch',
      sku: 'SW-5',
      trackingMode: 'QUANTITY',
      unitOfMeasure: 'Units',
      costPrice: 100,
      prices: [{ currency: 'INR', amount: 180 }],
    });

    // 1. Fractional receipt (2.5 kg) & fractional lot allocation delivery (0.75 kg) -> 1.75 kg left
    const rcptOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whA._id,
        items: [{
          product: kgLotProd._id,
          quantity: 2.5,
          unitCost: 200,
          lotAllocations: [{ lotNumber: 'LOT-KG-1', expiryDate: '2028-06-30', quantity: 2.5 }],
        }],
      });
    expect(rcptOp.status).toBe(201);
    await request(app)
      .post(`/api/v1/inventory/operations/${rcptOp.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);

    const fracDeliv = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: kgLotProd._id, quantity: 0.75 }],
      });
    expect(fracDeliv.status).toBe(201);
    await request(app)
      .post(`/api/v1/inventory/operations/${fracDeliv.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);

    const resinStock = await Stock.findOne({ company: company._id, product: kgLotProd._id, warehouse: whA._id }).lean();
    expect(resinStock.quantity).toBeCloseTo(1.75, 4);

    // Purchase order supports fractional kg too (10.5 kg)
    const sup = await Supplier.create({ company: company._id, owner: admin._id, name: 'Chem Supply', code: 'CHEM1' });
    const fracPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        supplier: sup._id,
        destinationWarehouse: whA._id,
        items: [{ product: kgLotProd._id, orderedQuantity: 10.5, unitCost: 195 }],
      });
    expect(fracPo.status).toBe(201);

    // 2. Serial fractional quantity rejected (400 SERIAL_WHOLE_NUMBER_REQUIRED)
    const badSerialOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whA._id,
        items: [{ product: serialProd._id, quantity: 1.5, serialNumbers: ['SN-1'] }],
      });
    expect(badSerialOp.status).toBe(400);
    expect(badSerialOp.body.code).toBe('SERIAL_WHOLE_NUMBER_REQUIRED');

    // 3. Same source/dest transfer rejected (400 VALIDATION_ERROR)
    const sameWhTransfer = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'TRANSFER',
        sourceWarehouse: whA._id,
        destinationWarehouse: whA._id,
        items: [{ product: qtyProd._id, quantity: 1 }],
      });
    expect(sameWhTransfer.status).toBe(400);
    expect(sameWhTransfer.body.message).toMatch(/different/i);

    // 4. Over-dispatch message reports exact available units (5 on hand, 3 reserved -> 2 available)
    const qtyRcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ type: 'RECEIPT', destinationWarehouse: whA._id, items: [{ product: qtyProd._id, quantity: 5, unitCost: 100 }] });
    await request(app).post(`/api/v1/inventory/operations/${qtyRcpt.body._id}/validate`).set('Authorization', `Bearer ${tokenAdmin}`).expect(200);

    await Reservation.create({
      company: company._id,
      owner: admin._id,
      user: admin._id,
      product: qtyProd._id,
      warehouse: whA._id,
      quantity: 3,
      orderReference: 'ORD-RES-2',
      status: 'ACTIVE',
    });
    await Stock.updateOne({ company: company._id, product: qtyProd._id, warehouse: whA._id }, { $set: { reservedQuantity: 3 } });

    const overDeliv = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ type: 'DELIVERY', sourceWarehouse: whA._id, items: [{ product: qtyProd._id, quantity: 4 }] });
    const overDelivVal = await request(app)
      .post(`/api/v1/inventory/operations/${overDeliv.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);

    expect(overDelivVal.status).toBe(400);
    expect(overDelivVal.body.code).toBe('INSUFFICIENT_STOCK');
    expect(overDelivVal.body.message).toMatch(/Only 2 units are available to dispatch/i);

    // 5. Physical audit count of 0 is valid; negative count (-1) rejected
    const auditCreate = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ warehouse: whB._id, productIds: [qtyProd._id] });
    expect(auditCreate.status).toBe(201);
    const auditItemId = auditCreate.body.items[0]._id;

    const negAuditCount = await request(app)
      .put(`/api/v1/audits/${auditCreate.body._id}/count`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ items: [{ _id: auditItemId, countedQuantity: -1 }] });
    expect(negAuditCount.status).toBe(400);
    expect(negAuditCount.body.code).toBe('VALIDATION_ERROR');

    const zeroAuditCount = await request(app)
      .put(`/api/v1/audits/${auditCreate.body._id}/count`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ items: [{ _id: auditItemId, countedQuantity: 0 }] });
    expect(zeroAuditCount.status).toBe(200);
    expect(zeroAuditCount.body.items[0].countedQuantity).toBe(0);

    // Invalid route :id parameter rejected cleanly with 400 INVALID_ID
    const badIdRes = await request(app)
      .get('/api/v1/products/not-a-valid-id')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.code).toBe('INVALID_ID');
  });

  it('redacts sensitive secrets/tokens/URIs from server log helpers and never leaks raw stack traces', () => {
    const redactedObj = redactSensitive({
      email: 'ops@karkhanaflow.in',
      password: 'SecretPassword123!',
      otp: '492817',
      token: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
      mongo_uri: 'mongodb+srv://admin:topsecret@cluster.mongodb.net/karkhana',
      nested: { secret: 'my-jwt-secret' },
    });

    expect(redactedObj.password).toBe('[REDACTED]');
    expect(redactedObj.otp).toBe('[REDACTED]');
    expect(redactedObj.token).toBe('[REDACTED]');
    expect(redactedObj.mongo_uri).toBe('[REDACTED]');
    expect(redactedObj.nested.secret).toBe('[REDACTED]');

    const redactedMsg = redactText('Failed mongodb+srv://user:pw123@cluster.mongodb.net with Bearer abc.def.ghi');
    expect(redactedMsg).not.toContain('pw123');
    expect(redactedMsg).not.toContain('abc.def.ghi');
  });
});
