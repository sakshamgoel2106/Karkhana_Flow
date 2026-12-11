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

const generateToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '30d' });

describe('Product Variants, Barcode Lookup Workflows & Bulk Spreadsheet Variant Import', () => {
  let admin, token, company, otherCompany, wh1, wh2;

  beforeEach(async () => {
    admin = await User.create({
      name: 'Retail Admin',
      email: 'retail-variants@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const otherAdmin = await User.create({
      name: 'Other Admin',
      email: 'other-variants@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    token = generateToken(admin._id);

    company = await Company.create({
      name: 'Apparel Retail Co',
      code: 'APRL',
      createdBy: admin._id,
      settings: { industryPreset: 'RETAIL', requireTransferApproval: false },
    });
    otherCompany = await Company.create({
      name: 'Second Apparel Co',
      code: 'APRL2',
      createdBy: otherAdmin._id,
      settings: { industryPreset: 'RETAIL' },
    });

    await Membership.create({ userId: admin._id, companyId: company._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({ userId: otherAdmin._id, companyId: otherCompany._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    wh1 = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Flagship Store', code: 'FLG-1' });
    wh2 = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Annex Store', code: 'ANX-2' });
  });

  const headers = () => ({ Authorization: `Bearer ${token}`, 'x-company-id': company._id.toString() });

  it('1. Keeps Blue Shirt Size M and Size L isolated across receipt, dispatch, and return while supporting barcode lookup and preserving simple products', async () => {
    // Two simple products without barcodes must coexist without collision
    const simple1 = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({ name: 'Cotton Tote Bag', sku: 'TOTE-01', prices: [{ currency: 'INR', amount: 199 }] });
    const simple2 = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({ name: 'Canvas Belt', sku: 'BELT-01', prices: [{ currency: 'INR', amount: 499 }] });
    expect(simple1.statusCode).toBe(201);
    expect(simple2.statusCode).toBe(201);

    // Base product + Blue Shirt Size M + Blue Shirt Size L
    const baseRes = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({ name: 'Classic Blue Shirt', sku: 'SHIRT-BLU', category: 'Apparel', prices: [{ currency: 'INR', amount: 1299 }] });
    expect(baseRes.statusCode).toBe(201);

    const varMRes = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({
        name: 'Classic Blue Shirt (Size M)',
        sku: 'SHIRT-BLU-M',
        barcode: '890123400001',
        category: 'Apparel',
        prices: [{ currency: 'INR', amount: 1299 }],
        parentProduct: baseRes.body._id,
        variantAttributes: [
          { name: 'Colour', value: 'Blue' },
          { name: 'Size', value: 'M' },
        ],
      });
    expect(varMRes.statusCode).toBe(201);

    const varLRes = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({
        name: 'Classic Blue Shirt (Size L)',
        sku: 'SHIRT-BLU-L',
        barcode: '890123400002',
        category: 'Apparel',
        prices: [{ currency: 'INR', amount: 1299 }],
        parentProduct: baseRes.body._id,
        variantAttributes: [
          { name: 'Colour', value: 'Blue' },
          { name: 'Size', value: 'L' },
        ],
      });
    expect(varLRes.statusCode).toBe(201);

    // Duplicate non-empty barcode in the SAME company is rejected cleanly (400)
    const dupBarcodeRes = await request(app)
      .post('/api/v1/products')
      .set(headers())
      .send({
        name: 'Classic Blue Shirt (Size XL)',
        sku: 'SHIRT-BLU-XL',
        barcode: '890123400001',
        prices: [{ currency: 'INR', amount: 1299 }],
      });
    expect(dupBarcodeRes.statusCode).toBe(400);

    // Same barcode allowed in a DIFFERENT company
    await Product.create({
      company: otherCompany._id,
      owner: admin._id,
      name: 'Other Co Shirt',
      sku: 'OTH-SHIRT',
      barcode: '890123400001',
    });

    // Initial warehouse stock:
    // WH1: 10 M, 15 L, 5 Simple Tote; WH2: 5 L
    const rcptInitWh1 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [
          { product: varMRes.body._id, quantity: 10, unitCost: 650 },
          { product: varLRes.body._id, quantity: 15, unitCost: 650 },
          { product: simple1.body._id, quantity: 5, unitCost: 90 },
        ],
      });
    await request(app).post(`/api/v1/inventory/operations/${rcptInitWh1.body._id}/validate`).set(headers()).expect(200);

    const rcptInitWh2 = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh2._id,
        items: [{ product: varLRes.body._id, quantity: 5, unitCost: 650 }],
      });
    await request(app).post(`/api/v1/inventory/operations/${rcptInitWh2.body._id}/validate`).set(headers()).expect(200);

    // Barcode lookup at RECEIPT: scan 890123400001 -> finds ONLY Size M -> receive +4 units into WH1
    const lookupAtReceipt = await request(app)
      .get('/api/v1/products/lookup?code=890123400001')
      .set(headers());
    expect(lookupAtReceipt.statusCode).toBe(200);
    expect(lookupAtReceipt.body.exactMatch.sku).toBe('SHIRT-BLU-M');

    const rcptMoreM = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh1._id,
        items: [{ product: lookupAtReceipt.body.exactMatch._id, quantity: 4, unitCost: 650 }],
      });
    await request(app).post(`/api/v1/inventory/operations/${rcptMoreM.body._id}/validate`).set(headers()).expect(200);

    expect((await Stock.findOne({ company: company._id, product: varMRes.body._id, warehouse: wh1._id })).quantity).toBe(14);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh1._id })).quantity).toBe(15);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh2._id })).quantity).toBe(5);

    // Barcode search at DISPATCH: check stock balance & deliver 6 units of Size M from WH1
    const stockByBarcode = await request(app)
      .get('/api/v1/inventory/stock?search=890123400001')
      .set(headers());
    expect(stockByBarcode.statusCode).toBe(200);
    expect(stockByBarcode.body).toHaveLength(1);
    expect(stockByBarcode.body[0].product.sku).toBe('SHIRT-BLU-M');
    expect(stockByBarcode.body[0].quantity).toBe(14);

    const delivM = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh1._id,
        items: [{ product: stockByBarcode.body[0].product._id, quantity: 6, unitCost: 1299 }],
        customer: { name: 'Walk-in', companyName: 'Buyer' },
      });
    await request(app).post(`/api/v1/inventory/operations/${delivM.body._id}/validate`).set(headers()).expect(200);

    // Selling M changed ONLY WH1 M (14 -> 8); WH1 L (15) & WH2 L (5) untouched
    expect((await Stock.findOne({ company: company._id, product: varMRes.body._id, warehouse: wh1._id })).quantity).toBe(8);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh1._id })).quantity).toBe(15);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh2._id })).quantity).toBe(5);

    // Barcode lookup at RETURN: returnable delivery metadata exposes barcode & attributes, returning 2 M affects only M
    const returnable = await request(app)
      .get(`/api/v1/inventory/deliveries/${delivM.body._id}/returnable`)
      .set(headers());
    expect(returnable.statusCode).toBe(200);
    expect(returnable.body.items[0].product.barcode).toBe('890123400001');
    expect(returnable.body.items[0].product.variantAttributes).toEqual([
      { name: 'Colour', value: 'Blue' },
      { name: 'Size', value: 'M' },
    ]);

    const retM = await request(app)
      .post('/api/v1/inventory/returns')
      .set(headers())
      .send({
        originalOperation: delivM.body._id,
        destinationWarehouse: wh1._id,
        returnDisposition: 'SELLABLE',
        items: [{ product: returnable.body.items[0].product._id, quantity: 2 }],
      });
    expect(retM.statusCode).toBe(201);

    expect((await Stock.findOne({ company: company._id, product: varMRes.body._id, warehouse: wh1._id })).quantity).toBe(10);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh1._id })).quantity).toBe(15);
    expect((await Stock.findOne({ company: company._id, product: varLRes.body._id, warehouse: wh2._id })).quantity).toBe(5);
    expect((await Stock.findOne({ company: company._id, product: simple1.body._id, warehouse: wh1._id })).quantity).toBe(5);
  });

  it('2. Bulk spreadsheet import resolves parentSku variants regardless of row order, preserves simple products, and rejects duplicate barcodes', async () => {
    // Deliberately put child variants BEFORE parent row in batch + include a simple product + duplicate barcode row
    const bulkRes = await request(app)
      .post('/api/v1/products/bulk')
      .set(headers())
      .send({
        products: [
          {
            name: 'Polo Shirt (Size M)',
            sku: 'POLO-M',
            barcode: '8909990001',
            parentSku: 'POLO-BASE',
            variantAttributes: [{ name: 'Colour', value: 'Green' }, { name: 'Size', value: 'M' }],
            trackingMode: 'QUANTITY',
            price: 999,
          },
          {
            name: 'Polo Shirt (Size L)',
            sku: 'POLO-L',
            barcode: '8909990002',
            parentSku: 'POLO-BASE',
            variantAttributes: 'Colour=Green; Size=L',
            trackingMode: 'QUANTITY',
            price: 999,
          },
          {
            name: 'Polo Shirt Base',
            sku: 'POLO-BASE',
            category: 'Apparel',
            price: 999,
          },
          {
            name: 'Simple Packing Tape',
            sku: 'TAPE-PACK',
            category: 'Supplies',
            price: 60,
          },
          {
            name: 'Conflicting Barcode Item',
            sku: 'POLO-XL',
            barcode: '8909990001',
            price: 999,
          },
        ],
      });

    expect(bulkRes.statusCode).toBe(201);
    expect(bulkRes.body.successCount).toBe(4);
    expect(bulkRes.body.failedCount).toBe(1);
    expect(bulkRes.body.errors[0].sku).toBe('POLO-XL');
    expect(bulkRes.body.errors[0].error).toMatch(/barcode/i);

    const parent = await Product.findOne({ company: company._id, sku: 'POLO-BASE' }).lean();
    const varM = await Product.findOne({ company: company._id, sku: 'POLO-M' }).lean();
    const varL = await Product.findOne({ company: company._id, sku: 'POLO-L' }).lean();
    const tape = await Product.findOne({ company: company._id, sku: 'TAPE-PACK' }).lean();

    expect(parent).toBeTruthy();
    expect(String(varM.parentProduct)).toBe(String(parent._id));
    expect(String(varL.parentProduct)).toBe(String(parent._id));
    expect(varM.barcode).toBe('8909990001');
    expect(varL.variantAttributes).toEqual([
      { name: 'Colour', value: 'Green' },
      { name: 'Size', value: 'L' },
    ]);
    expect(tape.parentProduct).toBeNull();
    expect(tape.barcode).toBe('');
  });
});
