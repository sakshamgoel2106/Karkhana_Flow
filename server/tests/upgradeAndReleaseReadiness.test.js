const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const { inspectCompanyIndexMigration } = require('../scripts/migrateCompanyIndexes');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const Operation = require('../models/Operation');
const Invoice = require('../models/Invoice');
const StockLedger = require('../models/StockLedger');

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

describe('Release Readiness: Legacy StockSense Upgrade Survival & Fresh Company Flow', () => {
  it('preserves legacy StockSense stock balances, invoice references, and ledger history after upgrade while enabling new KarkhanaFlow features', async () => {
    const db = mongoose.connection.db;

    const legacyOwner = await User.create({
      name: 'Rajesh Bansal',
      email: 'rajesh@stocksense-legacy.in',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(legacyOwner._id);

    // Insert raw StockSense-style documents WITHOUT new KarkhanaFlow fields (industryPreset, trackingMode, barcode, variantAttributes, etc.)
    const legacyCompanyId = new mongoose.Types.ObjectId();
    const legacyWhId = new mongoose.Types.ObjectId();
    const legacyProdId = new mongoose.Types.ObjectId();
    const legacyReceiptOpId = new mongoose.Types.ObjectId();
    const legacyDeliveryOpId = new mongoose.Types.ObjectId();
    const legacyInvoiceId = new mongoose.Types.ObjectId();

    await db.collection('companies').insertOne({
      _id: legacyCompanyId,
      name: 'Bansal Fasteners Pvt Ltd',
      code: 'SS-BF01',
      createdBy: legacyOwner._id,
      gstin: '07AABCB1234F1Z5',
      settings: {
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        requireTransferApproval: true,
        lowStockThreshold: 10,
      },
      createdAt: new Date('2025-01-10T09:00:00Z'),
      updatedAt: new Date('2025-01-10T09:00:00Z'),
    });

    await Membership.create({
      userId: legacyOwner._id,
      companyId: legacyCompanyId,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
    });

    await db.collection('warehouses').insertOne({
      _id: legacyWhId,
      company: legacyCompanyId,
      owner: legacyOwner._id,
      name: 'Bhiwandi Legacy Hub',
      code: 'WH-BH01',
      location: 'Mumbai',
      isActive: true,
      createdAt: new Date('2025-01-10T09:05:00Z'),
    });

    await db.collection('products').insertOne({
      _id: legacyProdId,
      company: legacyCompanyId,
      owner: legacyOwner._id,
      name: 'M12 Hex Bolt Box (Legacy)',
      sku: 'SS-BOLT-M12',
      category: 'Hardware',
      costPrice: 120,
      prices: [{ currency: 'INR', amount: 200 }],
      unitOfMeasure: 'Box',
      status: 'ACTIVE',
      createdAt: new Date('2025-01-10T09:10:00Z'),
    });

    await db.collection('stocks').insertOne({
      company: legacyCompanyId,
      owner: legacyOwner._id,
      product: legacyProdId,
      warehouse: legacyWhId,
      quantity: 45,
      reservedQuantity: 5,
    });

    await db.collection('stocklayers').insertOne({
      company: legacyCompanyId,
      owner: legacyOwner._id,
      product: legacyProdId,
      warehouse: legacyWhId,
      operation: legacyReceiptOpId,
      originalQuantity: 60,
      remainingQuantity: 45,
      unitCost: 120,
      receivedAt: new Date('2025-02-01T10:00:00Z'),
    });

    await db.collection('operations').insertMany([
      {
        _id: legacyReceiptOpId,
        company: legacyCompanyId,
        owner: legacyOwner._id,
        type: 'RECEIPT',
        status: 'VALIDATED',
        approvalStatus: 'NOT_REQUIRED',
        destinationWarehouse: legacyWhId,
        items: [{ product: legacyProdId, quantity: 60, unitCost: 120 }],
        createdBy: legacyOwner._id,
        validatedAt: new Date('2025-02-01T10:00:00Z'),
      },
      {
        _id: legacyDeliveryOpId,
        company: legacyCompanyId,
        owner: legacyOwner._id,
        type: 'DELIVERY',
        status: 'VALIDATED',
        approvalStatus: 'NOT_REQUIRED',
        sourceWarehouse: legacyWhId,
        items: [{ product: legacyProdId, quantity: 15, unitCost: 120 }],
        invoice: legacyInvoiceId,
        createdBy: legacyOwner._id,
        validatedAt: new Date('2025-03-15T14:30:00Z'),
      },
    ]);

    await db.collection('stockledgers').insertMany([
      {
        company: legacyCompanyId,
        owner: legacyOwner._id,
        operation: legacyReceiptOpId,
        operationType: 'RECEIPT',
        product: legacyProdId,
        warehouse: legacyWhId,
        quantityChange: 60,
        previousQuantity: 0,
        newQuantity: 60,
        user: legacyOwner._id,
        createdAt: new Date('2025-02-01T10:00:00Z'),
      },
      {
        company: legacyCompanyId,
        owner: legacyOwner._id,
        operation: legacyDeliveryOpId,
        operationType: 'DELIVERY',
        product: legacyProdId,
        warehouse: legacyWhId,
        quantityChange: -15,
        previousQuantity: 60,
        newQuantity: 45,
        user: legacyOwner._id,
        createdAt: new Date('2025-03-15T14:30:00Z'),
      },
    ]);

    await db.collection('invoices').insertOne({
      _id: legacyInvoiceId,
      company: legacyCompanyId,
      invoiceNumber: 'SS-INV-2025-001',
      invoiceDate: new Date('2025-03-15T14:30:00Z'),
      operation: legacyDeliveryOpId,
      sourceWarehouse: legacyWhId,
      customer: { name: 'Shakti Engineering', phone: '9820012345' },
      items: [{
        product: legacyProdId,
        name: 'M12 Hex Bolt Box (Legacy)',
        sku: 'SS-BOLT-M12',
        quantity: 15,
        unitPrice: 200,
        taxRate: 18,
        taxAmount: 540,
        lineTotal: 3540,
      }],
      subtotal: 3000,
      taxBreakdown: { cgst: 270, sgst: 270, igst: 0, totalTax: 540 },
      grandTotal: 3540,
      paymentStatus: 'PAID',
      amountPaid: 3540,
      balanceDue: 0,
      createdBy: legacyOwner._id,
    });

    // 1. Run index migration dry-run on upgraded database
    const migrationReport = await inspectCompanyIndexMigration(mongoose.connection);
    expect(migrationReport.safeToApply).toBe(true);
    expect(migrationReport.products.duplicateGroupCount).toBe(0);
    expect(migrationReport.warehouses.duplicateGroupCount).toBe(0);

    // 2. Verify old stock balances survive
    const legacyHeaders = { Authorization: `Bearer ${token}`, 'x-company-id': String(legacyCompanyId) };
    const stockRes = await request(app).get('/api/v1/inventory/stock').set(legacyHeaders);
    expect(stockRes.status).toBe(200);
    expect(stockRes.body).toHaveLength(1);
    expect(stockRes.body[0].quantity).toBe(45);
    expect(stockRes.body[0].reservedQuantity).toBe(5);
    expect(stockRes.body[0].product.trackingMode || 'QUANTITY').toBe('QUANTITY');

    // 3. Verify old invoice references & GST totals survive
    const invRes = await request(app).get(`/api/v1/invoices/${legacyInvoiceId}`).set(legacyHeaders);
    expect(invRes.status).toBe(200);
    expect(invRes.body.invoiceNumber).toBe('SS-INV-2025-001');
    expect(String(invRes.body.operation?._id || invRes.body.operation)).toBe(String(legacyDeliveryOpId));
    expect(invRes.body.grandTotal).toBe(3540);
    expect(invRes.body.paymentStatus).toBe('PAID');

    // 4. Verify historical StockLedger entries survive
    const ledgerRes = await request(app).get('/api/v1/inventory/ledger').set(legacyHeaders);
    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body).toHaveLength(2);
    expect(ledgerRes.body.map((e) => e.quantityChange).sort((a, b) => a - b)).toEqual([-15, 60]);

    // 5. Operate new workflow on legacy quantity-defaulted product (receipt +5 -> balance becomes 50)
    const rcptOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set(legacyHeaders)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: legacyWhId,
        items: [{ product: legacyProdId, quantity: 5, unitCost: 130 }],
      });
    expect(rcptOp.status).toBe(201);
    const valOp = await request(app)
      .post(`/api/v1/inventory/operations/${rcptOp.body._id}/validate`)
      .set(legacyHeaders)
      .send();
    expect(valOp.status).toBe(200);

    const updatedStock = await Stock.findOne({ company: legacyCompanyId, product: legacyProdId }).lean();
    expect(updatedStock.quantity).toBe(50);

    // 6. Create a brand-new Fresh Company via onboarding API for the same user & switch into it cleanly
    const freshCoRes = await request(app)
      .post('/api/v1/companies')
      .set(legacyHeaders)
      .send({
        name: 'Karkhana Fresh Demo Co',
        code: 'KF-FRESH-1',
        industryPreset: 'MANUFACTURING',
      });
    expect(freshCoRes.status).toBe(201);
    const freshCoId = freshCoRes.body.company._id;
    const freshHeaders = { Authorization: `Bearer ${token}`, 'x-company-id': String(freshCoId) };

    // Fresh company starts completely isolated (0 stocks, 0 invoices, 0 ledger entries; legacy untouched)
    const [freshStocks, freshInvoices, freshLedgers] = await Promise.all([
      request(app).get('/api/v1/inventory/stock').set(freshHeaders),
      request(app).get('/api/v1/invoices').set(freshHeaders),
      request(app).get('/api/v1/inventory/ledger').set(freshHeaders),
    ]);
    expect(freshStocks.status).toBe(200);
    expect(freshStocks.body).toHaveLength(0);
    expect(freshInvoices.body).toHaveLength(0);
    expect(freshLedgers.body).toHaveLength(0);

    // Re-checking legacy company proves company switching preserves legacy isolation
    const legacyInvoicesAgain = await request(app).get('/api/v1/invoices').set(legacyHeaders);
    expect(legacyInvoicesAgain.status).toBe(200);
    expect(legacyInvoicesAgain.body).toHaveLength(1);
    expect(legacyInvoicesAgain.body[0].invoiceNumber).toBe('SS-INV-2025-001');
  });
});
