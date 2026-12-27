const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const { computeGstinCheckDigit } = require('../utils/indianTaxAndValidation');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const Operation = require('../models/Operation');
const Invoice = require('../models/Invoice');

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
const makeValidGstin = (prefix14) => `${prefix14}${computeGstinCheckDigit(prefix14)}`;

describe('Sales & Billing Module: Validation, Atomicity, Payment Integrity, Snapshots & Security', () => {
  let admin, manager, worker, otherAdmin;
  let tokenAdmin, tokenManager, tokenWorker, tokenOtherAdmin;
  let companyA, companyB, whMain, whBranch, whOther;
  let prodCup, prodLid, prodSerial;

  beforeEach(async () => {
    admin = await User.create({ name: 'Arjun Mehta', email: 'arjun@apexpapercup.in', password: 'Password123!', role: 'ADMIN' });
    manager = await User.create({ name: 'Neha Kapoor', email: 'neha@apexpapercup.in', password: 'Password123!', role: 'MANAGER' });
    worker = await User.create({ name: 'Raju Yadav', email: 'raju@apexpapercup.in', password: 'Password123!', role: 'WORKER' });
    otherAdmin = await User.create({ name: 'Vikram Singh', email: 'vikram@otherco.in', password: 'Password123!', role: 'ADMIN' });

    tokenAdmin = generateToken(admin._id);
    tokenManager = generateToken(manager._id);
    tokenWorker = generateToken(worker._id);
    tokenOtherAdmin = generateToken(otherAdmin._id);

    const sellerGstin = makeValidGstin('06AAACA9999A1Z');
    companyA = await Company.create({
      name: 'Apex Paper Cup Industries',
      code: 'APEXC',
      createdBy: admin._id,
      gstin: sellerGstin,
      address: 'Plot 24, Sector 25 Industrial Estate',
      city: 'Faridabad',
      state: 'Haryana',
      pincode: '121004',
      phone: '+91 9811122233',
      email: 'billing@apexpapercup.in',
      billingSettings: {
        legalName: 'Apex Paper Cup Industries Pvt. Ltd.',
        pan: 'AAACA9999A',
        gstRegistered: true,
        invoicePrefix: 'KF',
        receiptPrefix: 'RC',
        deliveryPrefix: 'DO',
        useFinancialYear: true,
        bankDetails: {
          accountHolder: 'Apex Paper Cup Industries Pvt. Ltd.',
          bankName: 'HDFC Bank',
          accountNumber: '50200012345678',
          ifsc: 'HDFC0001234',
          upiId: 'apexpapercup@hdfcbank',
        },
      },
    });

    companyB = await Company.create({
      name: 'Other Enterprise',
      code: 'OTHERC',
      createdBy: otherAdmin._id,
    });

    await Membership.create({ userId: admin._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({ userId: worker._id, companyId: companyA._id, role: 'WORKER', status: 'ACTIVE' });
    await Membership.create({ userId: otherAdmin._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    whMain = await Warehouse.create({ company: companyA._id, owner: admin._id, name: 'Faridabad Plant', code: 'WH-HR-001' });
    whBranch = await Warehouse.create({ company: companyA._id, owner: admin._id, name: 'Delhi Hub', code: 'WH-DL-001' });
    whOther = await Warehouse.create({ company: companyB._id, owner: otherAdmin._id, name: 'Other Plant', code: 'WH-OT-001' });

    // Restrict manager strictly to whMain (should not access whBranch)
    await Membership.create({
      userId: manager._id,
      companyId: companyA._id,
      role: 'MANAGER',
      status: 'ACTIVE',
      warehouseIds: [whMain._id],
    });

    prodCup = await Product.create({
      company: companyA._id,
      owner: admin._id,
      name: '250ml Printed Paper Cup (Pack of 100)',
      sku: 'CUP-250ML-100',
      barcode: '8904000002501',
      hsnCode: '48236900',
      prices: [{ currency: 'INR', amount: 150 }],
      costPrice: 90,
      unitOfMeasure: 'Pack',
      trackingMode: 'QUANTITY',
    });

    prodLid = await Product.create({
      company: companyA._id,
      owner: admin._id,
      name: 'Biodegradable Sip Lid (Pack of 100)',
      sku: 'LID-SIP-100',
      barcode: '8904000001002',
      hsnCode: '39235010',
      prices: [{ currency: 'INR', amount: 50 }],
      costPrice: 28,
      unitOfMeasure: 'Pack',
      trackingMode: 'QUANTITY',
    });

    prodSerial = await Product.create({
      company: companyA._id,
      owner: admin._id,
      name: 'Cup Sealing Machine',
      sku: 'MCH-SEAL-01',
      barcode: '8904000009001',
      hsnCode: '84223000',
      prices: [{ currency: 'INR', amount: 12000 }],
      costPrice: 8000,
      unitOfMeasure: 'Units',
      trackingMode: 'SERIAL',
    });

    // Seed initial stock via verified receipt at whMain
    const rcRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whMain._id,
        items: [
          { product: prodCup._id, quantity: 100, unitCost: 90 },
          { product: prodLid._id, quantity: 100, unitCost: 28 },
        ],
      });
    expect(rcRes.status).toBe(201);
    const valRes = await request(app)
      .post(`/api/v1/inventory/operations/${rcRes.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(valRes.status).toBe(200);
  });

  const validBuyerDelhi = () => ({
    customerType: 'BUSINESS',
    gstRegistrationStatus: 'REGISTERED',
    companyName: 'Metro Beverage & Snacks Pvt. Ltd.',
    contactName: 'Ramesh Kulkarni',
    name: 'Metro Beverage & Snacks Pvt. Ltd.',
    gstin: makeValidGstin('07AAACM1234F1Z'),
    phone: '9876543210',
    email: 'accounts@metrobeverage.in',
    sameAsBilling: true,
    address: {
      street: '14 Connaught Place',
      city: 'New Delhi',
      state: 'Delhi',
      pincode: '110001',
      country: 'India',
    },
  });

  it('Group A & B: Rejects invalid GSTIN checksum, state mismatch, bad mobile/PIN and resolves barcode lookup', async () => {
    const validGst = makeValidGstin('07AAACM1234F1Z');
    const badCheckGst = `${validGst.slice(0, 14)}${validGst[14] === 'A' ? 'B' : 'A'}`;

    const badGstinRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: { ...validBuyerDelhi(), gstin: badCheckGst },
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 2 }],
        deductStock: false,
      });
    expect(badGstinRes.status).toBe(400);
    expect(badGstinRes.body.fieldErrors['customer.gstin']).toMatch(/checksum/i);

    const stateMismatchRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: {
          ...validBuyerDelhi(),
          gstin: validGst, // 07 Delhi
          address: { street: 'MIDC', city: 'Pune', state: 'Maharashtra', pincode: '411001', country: 'India' },
        },
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 2 }],
        deductStock: false,
      });
    expect(stateMismatchRes.status).toBe(400);
    expect(stateMismatchRes.body.fieldErrors['customer.gstin']).toMatch(/state code/i);

    const badPhonePinRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: {
          ...validBuyerDelhi(),
          phone: '5123456789',
          address: { ...validBuyerDelhi().address, pincode: '011001' },
        },
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 2 }],
        deductStock: false,
      });
    expect(badPhonePinRes.status).toBe(400);
    expect(badPhonePinRes.body.fieldErrors['customer.phone']).toBeDefined();
    expect(badPhonePinRes.body.fieldErrors['customer.address.pincode']).toBeDefined();

    // Pickup vs Shipping validation on Delivery Order
    const pickupDraft = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whMain._id,
        deliveryMode: 'PICKUP',
        validateDeliveryCustomer: true,
        customer: { customerType: 'INDIVIDUAL', name: 'Walk-in Buyer', phone: '9876543210' },
        items: [{ product: prodCup._id, quantity: 2, unitPrice: 150 }],
      });
    expect(pickupDraft.status).toBe(201);
    expect(pickupDraft.body.deliveryNumber).toMatch(/^DO\/\d{2}-\d{2}\/\d{4}$/);

    // Shipping without address fails
    const shippingMissingAddr = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whMain._id,
        deliveryMode: 'SHIPPING',
        validateDeliveryCustomer: true,
        customer: { customerType: 'INDIVIDUAL', name: 'Ship Buyer' },
        items: [{ product: prodCup._id, quantity: 2, unitPrice: 150 }],
      });
    expect(shippingMissingAddr.status).toBe(400);
    expect(shippingMissingAddr.body.fieldErrors['customer.address.street']).toBeDefined();

    // Exact barcode lookup
    const lookupRes = await request(app)
      .get('/api/v1/products/lookup?code=8904000002501')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.exactMatch?.sku).toBe('CUP-250ML-100');
  });

  it('Group C & E: Delivery draft preserves stock, Confirm & Bill uses selling price (not costPrice), prevents double deduction, and preserves snapshots', async () => {
    // 1. Save Delivery Draft
    const delDraft = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whMain._id,
        deliveryMode: 'SHIPPING',
        validateDeliveryCustomer: true,
        customer: validBuyerDelhi(),
        items: [
          { product: prodCup._id, quantity: 10, unitPrice: 150, taxRate: 18, hsnCode: '48236900' },
          { product: prodLid._id, quantity: 10, unitPrice: 50, taxRate: 12, hsnCode: '39235010' },
        ],
      });
    expect(delDraft.status).toBe(201);
    const stockAfterDraft = await Stock.findOne({ product: prodCup._id, warehouse: whMain._id });
    expect(stockAfterDraft.quantity).toBe(100);

    // 2. Confirm Delivery without billing yet -> deducts 10 once
    const confirmOnly = await request(app)
      .post(`/api/v1/inventory/operations/${delDraft.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(confirmOnly.status).toBe(200);
    expect((await Stock.findOne({ product: prodCup._id, warehouse: whMain._id })).quantity).toBe(90);

    // 3. Generate Invoice from ALREADY VALIDATED Delivery -> does NOT deduct stock again & bills selling price!
    const billRes = await request(app)
      .post(`/api/v1/invoices/from-delivery/${delDraft.body._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ dispatchGoods: true });
    expect(billRes.status).toBe(201);
    expect(billRes.body.invoiceNumber).toMatch(/^KF\/\d{2}-\d{2}\/0001$/);
    expect(billRes.body.items[0].unitPrice).toBe(150); // NOT costPrice 90
    expect(billRes.body.items[0].hsnCode).toBe('48236900');
    expect(billRes.body.isInterState).toBe(true); // Haryana (06) -> Delhi (07) = Inter-State IGST!
    // Subtotal = 10*150 + 10*50 = 2000; Tax = 1500*18% (270) + 500*12% (60) = 330; Total = 2330
    expect(billRes.body.subtotal).toBe(2000);
    expect(billRes.body.taxBreakdown.igst).toBe(330);
    expect(billRes.body.totalAmount).toBe(2330);
    expect((await Stock.findOne({ product: prodCup._id, warehouse: whMain._id })).quantity).toBe(90);

    // 4. Duplicate bill request on same delivery returns existing invoice cleanly without double stock or duplicate invoice
    const dupBillRes = await request(app)
      .post(`/api/v1/invoices/from-delivery/${delDraft.body._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ dispatchGoods: true });
    expect(dupBillRes.status).toBe(200);
    expect(dupBillRes.body._id).toBe(billRes.body._id);
    expect(await Invoice.countDocuments({ company: companyA._id })).toBe(1);

    // 5. Modify company legal name & product selling price after issuance -> Historical invoice snapshot stays intact!
    await Company.findByIdAndUpdate(companyA._id, {
      name: 'Renamed Corp Later',
      'billingSettings.legalName': 'Renamed Corp Later Pvt. Ltd.',
    });
    await Product.findByIdAndUpdate(prodCup._id, { prices: [{ currency: 'INR', amount: 999 }] });

    const fetchedInv = await request(app)
      .get(`/api/v1/invoices/${billRes.body._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(fetchedInv.status).toBe(200);
    expect(fetchedInv.body.sellerSnapshot.legalName).toBe('Apex Paper Cup Industries Pvt. Ltd.');
    expect(fetchedInv.body.items[0].unitPrice).toBe(150);
  });

  it('Group D: Enforces full payment integrity (tests 1-8), concurrency, idempotency, status lock, and read-only reconciliation', async () => {
    // Create Intra-State (Haryana -> Haryana) Invoice for exact ₹1,000.50:
    // Item: qty 1, price 847.88 @ 18% GST = 847.88 + 152.62 = 1000.50
    const buyerHaryana = {
      ...validBuyerDelhi(),
      gstin: makeValidGstin('06AAACM1234F1Z'),
      address: { street: 'Sector 18', city: 'Gurugram', state: 'Haryana', pincode: '122001', country: 'India' },
    };

    const createInv = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: buyerHaryana,
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 1, unitPrice: 847.88, taxRate: 18 }],
        deductStock: false,
      });
    expect(createInv.status).toBe(201);
    expect(createInv.body.totalAmount).toBe(1000.5);
    const invId = createInv.body._id;

    // Test 6: Cannot manually mark PAID via PUT /status or PUT /:id
    const statusBypass = await request(app)
      .put(`/api/v1/invoices/${invId}/status`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ status: 'PAID' });
    expect(statusBypass.status).toBe(400);

    const editBypass = await request(app)
      .put(`/api/v1/invoices/${invId}`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ status: 'PAID' });
    expect(editBypass.status).toBe(400);

    // Test 5: Reject zero, negative, or >2 decimal places
    const badDec = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ amount: 100.123, paymentMethod: 'UPI' });
    expect(badDec.status).toBe(400);

    const zeroPay = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ amount: 0, paymentMethod: 'CASH' });
    expect(zeroPay.status).toBe(400);

    // Test 1 & 8 (Paise precision): Partial payment 400.25
    const pay1 = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        amount: 400.25,
        paymentMethod: 'UPI',
        transactionReference: 'UPI-111',
        idempotencyKey: 'pay-idem-1',
      });
    expect(pay1.status).toBe(200);
    expect(pay1.body.receiptNumber).toMatch(/^RC\/\d{2}-\d{2}\/0001$/);
    expect(pay1.body.invoice.status).toBe('PARTIALLY_PAID');
    expect(pay1.body.invoice.paidAmount).toBe(400.25);

    // Test 7a: Idempotent retry with same key returns same receipt without adding duplicate payment
    const pay1Retry = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        amount: 400.25,
        paymentMethod: 'UPI',
        idempotencyKey: 'pay-idem-1',
      });
    expect(pay1Retry.status).toBe(200);
    expect(pay1Retry.body.idempotentReplay).toBe(true);
    expect(pay1Retry.body.invoice.payments.length).toBe(1);

    // Test 3: Overpayment of 700 on 600.25 remaining MUST fail
    const overPay = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ amount: 700, paymentMethod: 'NEFT' });
    expect(overPay.status).toBe(400);
    expect(overPay.body.code).toBe('OVERPAYMENT_REJECTED');

    // Test 7b & 2: Two concurrent requests attempting to settle remaining 600.25 simultaneously
    const [conc1, conc2] = await Promise.all([
      request(app)
        .post(`/api/v1/invoices/${invId}/payment`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ amount: 600.25, paymentMethod: 'NEFT', idempotencyKey: 'conc-a' }),
      request(app)
        .post(`/api/v1/invoices/${invId}/payment`)
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .send({ amount: 600.25, paymentMethod: 'NEFT', idempotencyKey: 'conc-b' }),
    ]);

    const statuses = [conc1.status, conc2.status];
    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s >= 400).length).toBe(1);

    const settledInv = await Invoice.findById(invId);
    expect(settledInv.status).toBe('PAID');
    expect(settledInv.paidAmount).toBe(1000.5);
    expect(settledInv.payments.length).toBe(2);

    // Test 4: Payment on PAID invoice rejected
    const payAfterPaid = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ amount: 1, paymentMethod: 'CASH' });
    expect(payAfterPaid.status).toBe(409);

    // Read-only reconciliation test: create synthetic corrupted legacy doc directly in DB
    await Invoice.collection.insertOne({
      company: companyA._id,
      invoiceNumber: 'LEGACY-CORRUPT-001',
      status: 'PAID',
      totalAmount: 500,
      paidAmount: 900,
      payments: [],
      customer: { name: 'Legacy Corrupt Buyer' },
      items: [],
      subtotal: 500,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const reconRes = await request(app)
      .get('/api/v1/invoices/reconciliation')
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.readOnly).toBe(true);
    const flagged = reconRes.body.anomalies.find((a) => a.invoiceNumber === 'LEGACY-CORRUPT-001');
    expect(flagged).toBeDefined();
    expect(flagged.flags).toContain('OVERPAID');
    expect(flagged.flags).toContain('PAID_WITHOUT_RECEIPT');

    // Verify reconciliation NEVER modified the legacy record
    const untouched = await Invoice.findOne({ invoiceNumber: 'LEGACY-CORRUPT-001' });
    expect(untouched.paidAmount).toBe(900);
  });

  it('Group F & G: Generates valid downloadable PDFs and enforces company, warehouse, and role isolation', async () => {
    const invRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: validBuyerDelhi(),
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 2, unitPrice: 150, taxRate: 18 }],
        deductStock: true,
        status: 'PAID',
        paymentMethod: 'UPI',
      });
    expect(invRes.status).toBe(201);
    const invId = invRes.body._id;
    const paymentId = invRes.body.payments[0]._id;

    // PDF download for Invoice
    const pdfRes = await request(app)
      .get(`/api/v1/invoices/${invId}/pdf`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdfRes.headers['content-disposition']).toMatch(/KF-\d{2}-\d{2}-0001\.pdf/);
    expect(pdfRes.body.toString('latin1').startsWith('%PDF-1.4')).toBe(true);

    // PDF download for Payment Receipt
    const rcpPdfRes = await request(app)
      .get(`/api/v1/invoices/${invId}/payments/${paymentId}/pdf`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(rcpPdfRes.status).toBe(200);
    expect(rcpPdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(rcpPdfRes.body.toString('latin1').startsWith('%PDF-1.4')).toBe(true);

    // Cross-company isolation
    const crossCompanyRes = await request(app)
      .get(`/api/v1/invoices/${invId}`)
      .set('Authorization', `Bearer ${tokenOtherAdmin}`);
    expect(crossCompanyRes.status).toBe(404);

    // Role restriction: WORKER cannot create invoices or record payments
    const workerCreate = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenWorker}`)
      .send({
        customer: validBuyerDelhi(),
        sourceWarehouse: whMain._id,
        items: [{ product: prodCup._id, quantity: 1 }],
      });
    expect(workerCreate.status).toBe(403);

    const workerPay = await request(app)
      .post(`/api/v1/invoices/${invId}/payment`)
      .set('Authorization', `Bearer ${tokenWorker}`)
      .send({ amount: 10, paymentMethod: 'CASH' });
    expect(workerPay.status).toBe(403);

    // Warehouse access restriction: manager restricted to whMain cannot create invoice from whBranch
    const mgrWrongWh = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenManager}`)
      .send({
        customer: validBuyerDelhi(),
        sourceWarehouse: whBranch._id,
        items: [{ product: prodCup._id, quantity: 1 }],
        deductStock: false,
      });
    expect(mgrWrongWh.status).toBe(403);
  });
});
