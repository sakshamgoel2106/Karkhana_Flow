const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const { INDUSTRY_PRESET_CODES } = require('../config/industryPresets');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const Operation = require('../models/Operation');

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

describe('Industry-Specific Inventory Foundation (Presets, Tracking Modes, Variants & Transitions)', () => {
  it('1. Keeps an existing legacy company, products without trackingMode, stock balances, and operations compatible', async () => {
    const db = mongoose.connection.db;
    const owner = await User.create({
      name: 'Legacy Owner',
      email: 'legacy@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(owner._id);

    const legacyCompanyId = new mongoose.Types.ObjectId();
    const legacyWhId = new mongoose.Types.ObjectId();
    const legacyProdId = new mongoose.Types.ObjectId();

    // Insert raw legacy documents without industryPreset or trackingMode fields
    await db.collection('companies').insertOne({
      _id: legacyCompanyId,
      name: 'Legacy Foundry',
      code: 'LEGFND',
      createdBy: owner._id,
      settings: {
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        requireTransferApproval: true,
        lowStockThreshold: 10,
        valuationMethod: 'FIFO',
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await Membership.create({
      userId: owner._id,
      companyId: legacyCompanyId,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseIds: [],
    });

    await db.collection('warehouses').insertOne({
      _id: legacyWhId,
      company: legacyCompanyId,
      owner: owner._id,
      name: 'Legacy Shed',
      code: 'LEG-01',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await db.collection('products').insertOne({
      _id: legacyProdId,
      company: legacyCompanyId,
      owner: owner._id,
      name: 'Cast Iron Housing',
      sku: 'CIH-100',
      category: 'Castings',
      prices: [{ currency: 'INR', amount: 450 }],
      costPrice: 300,
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await Stock.create({
      company: legacyCompanyId,
      owner: owner._id,
      product: legacyProdId,
      warehouse: legacyWhId,
      quantity: 12,
      reservedQuantity: 0,
    });
    await StockLayer.create({
      company: legacyCompanyId,
      owner: owner._id,
      product: legacyProdId,
      warehouse: legacyWhId,
      originalQuantity: 12,
      remainingQuantity: 12,
      unitCost: 300,
      receivedAt: new Date(Date.now() - 86400000),
    });

    // Legacy company defaults cleanly without altering existing threshold
    const compRes = await request(app)
      .get('/api/v1/companies/current')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', legacyCompanyId.toString());
    expect(compRes.statusCode).toBe(200);
    expect(compRes.body.company.settings.industryPreset).toBe('CUSTOM');
    expect(compRes.body.company.settings.lowStockThreshold).toBe(10);

    // Legacy product without trackingMode hydrates as QUANTITY and appears under ?trackingMode=QUANTITY
    const listRes = await request(app)
      .get('/api/v1/products?trackingMode=QUANTITY')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', legacyCompanyId.toString());
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].trackingMode).toBe('QUANTITY');

    // Old API client omitting trackingMode can update fields and post quantity deliveries cleanly
    const updateRes = await request(app)
      .put(`/api/v1/products/${legacyProdId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', legacyCompanyId.toString())
      .send({ name: 'Cast Iron Housing v2', reorderLevel: 5 });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.body.trackingMode).toBe('QUANTITY');

    const opRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', legacyCompanyId.toString())
      .send({
        type: 'DELIVERY',
        sourceWarehouse: legacyWhId,
        items: [{ product: legacyProdId, quantity: 4 }],
      });
    expect(opRes.statusCode).toBe(201);

    const valRes = await request(app)
      .post(`/api/v1/inventory/operations/${opRes.body._id}/validate`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', legacyCompanyId.toString());
    expect(valRes.statusCode).toBe(200);

    const updatedStock = await Stock.findOne({ company: legacyCompanyId, product: legacyProdId });
    expect(updatedStock.quantity).toBe(8);
  });

  it('2. Supports all 7 onboarding presets, exposes honest tracking readiness, and saves preset defaults cleanly', async () => {
    const owner = await User.create({
      name: 'New Business Owner',
      email: 'owner@newshop.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(owner._id);

    const presetsRes = await request(app)
      .get('/api/v1/companies/presets')
      .set('Authorization', `Bearer ${token}`);
    expect(presetsRes.statusCode).toBe(200);
    expect(presetsRes.body.presets.map((p) => p.code).sort()).toEqual([...INDUSTRY_PRESET_CODES].sort());

    const readinessByMode = Object.fromEntries(
      presetsRes.body.trackingModes.map((m) => [m.code, m.readyForDailyUse])
    );
    expect(readinessByMode).toEqual({
      QUANTITY: true,
      LOT_BATCH: true,
      SERIAL: true,
    });

    // Reject unknown preset
    const badRes = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Invalid Preset Co', code: 'BADPRE', settings: { industryPreset: 'AEROSPACE' } });
    expect(badRes.statusCode).toBe(400);

    // Onboarding with GROCERY_FOOD applies recommended defaults while preserving explicit currency override
    const groceryRes = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'FreshBasket Grocers',
        code: 'FRESHB',
        settings: { industryPreset: 'GROCERY_FOOD', currency: 'USD' },
      });
    expect(groceryRes.statusCode).toBe(201);
    expect(groceryRes.body.company.settings.industryPreset).toBe('GROCERY_FOOD');
    expect(groceryRes.body.company.settings.lowStockThreshold).toBe(25);
    expect(groceryRes.body.company.settings.requireTransferApproval).toBe(true);
    expect(groceryRes.body.company.settings.currency).toBe('USD');
    expect(groceryRes.body.company.settings.valuationMethod).toBe('FIFO');
    expect(groceryRes.body.company.settings.defaultProductTrackingMode).toBe('QUANTITY');
  });

  it('3. Supports mixed tracking modes + separate variants with own SKUs and blocks unsafe mode transitions until stock is 0', async () => {
    const admin = await User.create({
      name: 'Catalog Admin',
      email: 'mixed@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(admin._id);

    const company = await Company.create({
      name: 'Multi-Line Retail',
      code: 'MLRET',
      createdBy: admin._id,
      settings: { industryPreset: 'RETAIL' },
    });
    await Membership.create({
      userId: admin._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseIds: [],
    });
    const wh = await Warehouse.create({
      company: company._id,
      owner: admin._id,
      name: 'Showroom Hub',
      code: 'SHW-1',
    });

    const headers = {
      Authorization: `Bearer ${token}`,
      'x-company-id': company._id.toString(),
    };

    // Base product + two variants with separate SKUs and independent tracking modes + serialized gadget
    const baseRes = await request(app)
      .post('/api/v1/products')
      .set(headers)
      .send({
        name: 'Canvas Work Jacket',
        sku: 'JKT-BASE',
        category: 'Apparel',
        prices: [{ currency: 'INR', amount: 1800 }],
        trackingMode: 'QUANTITY',
      });
    expect(baseRes.statusCode).toBe(201);

    const varQtyRes = await request(app)
      .post('/api/v1/products')
      .set(headers)
      .send({
        name: 'Canvas Work Jacket',
        sku: 'JKT-M-NVY',
        category: 'Apparel',
        prices: [{ currency: 'INR', amount: 1800 }],
        trackingMode: 'QUANTITY',
        parentProduct: baseRes.body._id,
        variantAttributes: [
          { name: 'Size', value: 'M' },
          { name: 'Colour', value: 'Navy' },
        ],
      });
    expect(varQtyRes.statusCode).toBe(201);
    expect(varQtyRes.body.parentProduct._id).toBe(baseRes.body._id);
    expect(varQtyRes.body.variantAttributes).toEqual([
      { name: 'Size', value: 'M' },
      { name: 'Colour', value: 'Navy' },
    ]);

    const varLotRes = await request(app)
      .post('/api/v1/products')
      .set(headers)
      .send({
        name: 'Canvas Work Jacket Dye Lot',
        sku: 'JKT-L-OLV',
        category: 'Apparel',
        prices: [{ currency: 'INR', amount: 1850 }],
        trackingMode: 'LOT_BATCH',
        parentProduct: baseRes.body._id,
        variantAttributes: [
          { name: 'Size', value: 'L' },
          { name: 'Colour', value: 'Olive' },
        ],
      });
    expect(varLotRes.statusCode).toBe(201);
    expect(varLotRes.body.trackingMode).toBe('LOT_BATCH');

    const serialRes = await request(app)
      .post('/api/v1/products')
      .set(headers)
      .send({
        name: 'POS Handheld Terminal',
        sku: 'POS-PRO-1',
        category: 'Hardware',
        prices: [{ currency: 'INR', amount: 12500 }],
        trackingMode: 'SERIAL',
      });
    expect(serialRes.statusCode).toBe(201);

    // Mixed catalog query verification
    const variantsOfBase = await request(app)
      .get(`/api/v1/products?parentProduct=${baseRes.body._id}`)
      .set(headers);
    expect(variantsOfBase.statusCode).toBe(200);
    expect(variantsOfBase.body.map((p) => p.sku).sort()).toEqual(['JKT-L-OLV', 'JKT-M-NVY']);

    // Receive 5 units of JKT-M-NVY -> safe transition to LOT_BATCH must now be BLOCKED
    const rcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh._id,
        items: [{ product: varQtyRes.body._id, quantity: 5, unitCost: 900 }],
      });
    expect(rcpt.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${rcpt.body._id}/validate`).set(headers).expect(200);

    const blockedElig = await request(app)
      .get(`/api/v1/products/${varQtyRes.body._id}/tracking-eligibility`)
      .set(headers);
    expect(blockedElig.statusCode).toBe(200);
    expect(blockedElig.body.canChangeTrackingMode).toBe(false);
    expect(blockedElig.body.blockers.onHandQuantity).toBe(5);

    const blockedUpdate = await request(app)
      .put(`/api/v1/products/${varQtyRes.body._id}`)
      .set(headers)
      .send({ trackingMode: 'LOT_BATCH' });
    expect(blockedUpdate.statusCode).toBe(409);
    expect(blockedUpdate.body.code).toBe('TRACKING_MODE_TRANSITION_BLOCKED');

    // Non-tracking field update while stocked remains allowed
    const attrUpdate = await request(app)
      .put(`/api/v1/products/${varQtyRes.body._id}`)
      .set(headers)
      .send({ reorderLevel: 8 });
    expect(attrUpdate.statusCode).toBe(200);
    expect(attrUpdate.body.reorderLevel).toBe(8);
    expect(attrUpdate.body.trackingMode).toBe('QUANTITY');

    // Also block transition when a DRAFT operation holds the product at 0 stock
    const dlv = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: wh._id,
        items: [{ product: varQtyRes.body._id, quantity: 5 }],
      });
    expect(dlv.statusCode).toBe(201);
    await request(app).post(`/api/v1/inventory/operations/${dlv.body._id}/validate`).set(headers).expect(200);

    const draftHold = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh._id,
        items: [{ product: varQtyRes.body._id, quantity: 2, unitCost: 900 }],
      });
    expect(draftHold.statusCode).toBe(201);

    const draftBlocked = await request(app)
      .put(`/api/v1/products/${varQtyRes.body._id}`)
      .set(headers)
      .send({ trackingMode: 'SERIAL' });
    expect(draftBlocked.statusCode).toBe(409);
    expect(draftBlocked.body.blockers.draftOperationsCount).toBe(1);

    // Cancel draft -> stock and drafts are now 0, safe transition succeeds without deleting ledger history
    await Operation.deleteOne({ _id: draftHold.body._id });

    const unlockedElig = await request(app)
      .get(`/api/v1/products/${varQtyRes.body._id}/tracking-eligibility`)
      .set(headers);
    expect(unlockedElig.statusCode).toBe(200);
    expect(unlockedElig.body.canChangeTrackingMode).toBe(true);

    const unlockedUpdate = await request(app)
      .put(`/api/v1/products/${varQtyRes.body._id}`)
      .set(headers)
      .send({ trackingMode: 'LOT_BATCH' });
    expect(unlockedUpdate.statusCode).toBe(200);
    expect(unlockedUpdate.body.trackingMode).toBe('LOT_BATCH');

    const ledgerEntries = await StockLedger.find({ company: company._id, product: varQtyRes.body._id }).sort({ createdAt: 1 });
    expect(ledgerEntries).toHaveLength(2);
    expect(ledgerEntries.map((e) => e.quantityChange)).toEqual([5, -5]);
  });

  it('4. Changing company industry preset updates settings only and never reinterprets existing products, stock, or historical ledger entries', async () => {
    const admin = await User.create({
      name: 'Switch Admin',
      email: 'switch@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(admin._id);

    const createCo = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Hybrid Works',
        code: 'HYBWRK',
        settings: { industryPreset: 'RETAIL' },
      });
    expect(createCo.statusCode).toBe(201);
    const companyId = createCo.body.company._id;

    const headers = {
      Authorization: `Bearer ${token}`,
      'x-company-id': companyId,
    };

    const wh = await Warehouse.create({ company: companyId, owner: admin._id, name: 'Main WH', code: 'MWH-1' });
    const qtyProd = await Product.create({
      company: companyId,
      owner: admin._id,
      name: 'Standard Bolt Pack',
      sku: 'BOLT-QTY',
      trackingMode: 'QUANTITY',
    });
    const serialProd = await Product.create({
      company: companyId,
      owner: admin._id,
      name: 'Calibrator Unit',
      sku: 'CAL-SER',
      trackingMode: 'SERIAL',
    });

    const rcpt = await request(app)
      .post('/api/v1/inventory/operations')
      .set(headers)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh._id,
        items: [{ product: qtyProd._id, quantity: 10, unitCost: 25 }],
      });
    await request(app).post(`/api/v1/inventory/operations/${rcpt.body._id}/validate`).set(headers).expect(200);

    const stockBefore = await Stock.findOne({ company: companyId, product: qtyProd._id }).lean();
    const layersBefore = await StockLayer.find({ company: companyId, product: qtyProd._id }).lean();
    const ledgerBefore = await StockLedger.find({ company: companyId }).sort({ createdAt: 1 }).lean();

    // Change preset from RETAIL -> ELECTRONICS -> MANUFACTURING with applyPresetDefaults
    const switch1 = await request(app)
      .put('/api/v1/companies/current')
      .set(headers)
      .send({
        applyPresetDefaults: true,
        settings: { industryPreset: 'ELECTRONICS' },
      });
    expect(switch1.statusCode).toBe(200);
    expect(switch1.body.company.settings.industryPreset).toBe('ELECTRONICS');
    expect(switch1.body.company.settings.lowStockThreshold).toBe(5);
    expect(switch1.body.company.settings.requireTransferApproval).toBe(true);
    expect(switch1.body.company.settings.presetUpdatedAt).toBeTruthy();

    const switch2 = await request(app)
      .put('/api/v1/companies/current')
      .set(headers)
      .send({
        settings: { industryPreset: 'MANUFACTURING' },
      });
    expect(switch2.statusCode).toBe(200);
    expect(switch2.body.company.settings.industryPreset).toBe('MANUFACTURING');
    // Without applyPresetDefaults, custom threshold (5) stays untouched
    expect(switch2.body.company.settings.lowStockThreshold).toBe(5);

    // Products, stock balances, FIFO layers, and historical ledger must be strictly unchanged
    const qtyAfter = await Product.findById(qtyProd._id).lean();
    const serialAfter = await Product.findById(serialProd._id).lean();
    const stockAfter = await Stock.findOne({ company: companyId, product: qtyProd._id }).lean();
    const layersAfter = await StockLayer.find({ company: companyId, product: qtyProd._id }).lean();
    const ledgerAfter = await StockLedger.find({ company: companyId }).sort({ createdAt: 1 }).lean();

    expect(qtyAfter.trackingMode).toBe('QUANTITY');
    expect(serialAfter.trackingMode).toBe('SERIAL');
    expect(stockAfter.quantity).toBe(stockBefore.quantity);
    expect(stockAfter.reservedQuantity).toBe(stockBefore.reservedQuantity);
    expect(layersAfter).toEqual(layersBefore);
    expect(ledgerAfter).toEqual(ledgerBefore);
  });

  it('6. Keeps frontend and backend industryPresets definitions synchronized as a single source of truth', () => {
    const fs = require('fs');
    const path = require('path');
    const serverPresets = require('../config/industryPresets');

    const clientFile = fs.readFileSync(
      path.resolve(__dirname, '../../client/src/config/industryPresets.js'),
      'utf8'
    );
    const transformed = clientFile
      .replace(/export const /g, 'const ')
      .concat('\nreturn { TRACKING_MODES, INDUSTRY_PRESETS };');
    const clientPresets = new Function(transformed)();

    expect(Object.keys(clientPresets.INDUSTRY_PRESETS)).toEqual(Object.keys(serverPresets.INDUSTRY_PRESETS));
    expect(Object.keys(clientPresets.TRACKING_MODES)).toEqual(Object.keys(serverPresets.TRACKING_MODES));

    for (const [code, sDef] of Object.entries(serverPresets.INDUSTRY_PRESETS)) {
      const cDef = clientPresets.INDUSTRY_PRESETS[code];
      expect(cDef.code).toBe(sDef.code);
      expect(cDef.label).toBe(sDef.label);
      expect(cDef.tagline).toBe(sDef.tagline);
      expect(cDef.defaults).toEqual(sDef.defaults);
      expect(cDef.recommendedTrackingModes).toEqual(sDef.recommendedTrackingModes);
      expect(cDef.emphasizeVariants).toBe(sDef.emphasizeVariants);
      expect(cDef.variantExamples).toEqual(sDef.variantExamples);
    }

    for (const [code, sMode] of Object.entries(serverPresets.TRACKING_MODES)) {
      const cMode = clientPresets.TRACKING_MODES[code];
      expect(cMode.code).toBe(sMode.code);
      expect(cMode.label).toBe(sMode.label);
      expect(cMode.shortLabel).toBe(sMode.shortLabel);
      expect(cMode.readyForDailyUse).toBe(sMode.readyForDailyUse);
    }
  });
});
