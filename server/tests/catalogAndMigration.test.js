const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const { getJwtSecret } = require('../config/env');
const { computeGstinCheckDigit } = require('../utils/indianTaxAndValidation');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');
const {
  inspectCompanyIndexMigration,
  applyCompanyIndexMigration,
} = require('../scripts/migrateCompanyIndexes');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');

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

describe('Company Defaults, Valuation Method, Catalog Search/Categories & Index Migration', () => {
  it('1. Creates new real companies with empty contact/tax defaults and enforces FIFO-only valuation', async () => {
    const owner = await User.create({
      name: 'Founder',
      email: 'founder@workshop.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(owner._id);

    const avcoCreate = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Valuation Co', code: 'BADVAL', settings: { valuationMethod: 'AVCO' } });
    expect(avcoCreate.statusCode).toBe(400);
    expect(avcoCreate.body.message).toMatch(/FIFO/i);

    const createRes = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Precision Turning Works', code: 'PTW' });
    expect(createRes.statusCode).toBe(201);

    const { company } = createRes.body;
    expect(company.gstin).toBe('');
    expect(company.address).toBe('');
    expect(company.city).toBe('');
    expect(company.state).toBe('');
    expect(company.pincode).toBe('');
    expect(company.phone).toBe('');
    expect(company.email).toBe('');
    expect(company.settings.valuationMethod).toBe('FIFO');

    const avcoUpdate = await request(app)
      .put('/api/v1/companies/current')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', company._id)
      .send({ settings: { valuationMethod: 'AVCO' } });
    expect(avcoUpdate.statusCode).toBe(400);
    expect(avcoUpdate.body.message).toMatch(/FIFO/i);

    const validGstin = `29ABCDE1234F1Z${computeGstinCheckDigit('29ABCDE1234F1Z')}`;
    const fifoUpdate = await request(app)
      .put('/api/v1/companies/current')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', company._id)
      .send({ gstin: validGstin, settings: { valuationMethod: 'FIFO', currency: 'INR' } });
    expect(fifoUpdate.statusCode).toBe(200);
    expect(fifoUpdate.body.company.gstin).toBe(validGstin);
    expect(fifoUpdate.body.company.settings.valuationMethod).toBe('FIFO');
  });

  it('2. Loads distinct catalog categories per company and searches products by name or SKU', async () => {
    const user = await User.create({
      name: 'Catalog Manager',
      email: 'catalog@karkhana.test',
      password: 'Password123!',
      role: 'ADMIN',
    });
    const token = generateToken(user._id);

    const comp1 = await Company.create({ name: 'Shop One', code: 'SHOP1', createdBy: user._id });
    const comp2 = await Company.create({ name: 'Factory Two', code: 'FAC2', createdBy: user._id });
    await Membership.create({ userId: user._id, companyId: comp1._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({ userId: user._id, companyId: comp2._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    await Product.create([
      { company: comp1._id, owner: user._id, name: 'Cotton Yarn', sku: 'YRN-01', category: 'Textiles' },
      { company: comp1._id, owner: user._id, name: 'Brass Valve', sku: 'VLV-02', category: 'Plumbing' },
      { company: comp1._id, owner: user._id, name: 'Loom Bobbin', sku: 'BOB-03', category: 'Textiles' },
      { company: comp1._id, owner: user._id, name: 'Misc Bolt', sku: 'BLT-04', category: '' },
      { company: comp2._id, owner: user._id, name: 'CNC Spindle', sku: 'CNC-99', category: 'Machining' },
    ]);

    const catRes = await request(app)
      .get('/api/v1/products/categories')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', comp1._id.toString());
    expect(catRes.statusCode).toBe(200);
    expect(catRes.body).toEqual(['Plumbing', 'Textiles']);

    const searchByName = await request(app)
      .get('/api/v1/products?search=Valve')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', comp1._id.toString());
    expect(searchByName.statusCode).toBe(200);
    expect(searchByName.body.map((p) => p.sku)).toEqual(['VLV-02']);

    const searchBySku = await request(app)
      .get('/api/v1/products?search=BOB-03')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', comp1._id.toString());
    expect(searchBySku.statusCode).toBe(200);
    expect(searchBySku.body.map((p) => p.name)).toEqual(['Loom Bobbin']);
  });

  it('3. Enforces SKU and warehouse code uniqueness per company rather than per owner', async () => {
    await Product.syncIndexes();
    await Warehouse.syncIndexes();

    const owner1 = await User.create({ name: 'Owner One', email: 'o1@kf.test', password: 'Password123!', role: 'ADMIN' });
    const owner2 = await User.create({ name: 'Owner Two', email: 'o2@kf.test', password: 'Password123!', role: 'ADMIN' });

    const comp1 = await Company.create({ name: 'Company One', code: 'COMP1', createdBy: owner1._id });
    const comp2 = await Company.create({ name: 'Company Two', code: 'COMP2', createdBy: owner1._id });

    // Same owner can reuse SKU and warehouse code across different companies
    const p1 = await Product.create({ company: comp1._id, owner: owner1._id, name: 'Widget', sku: 'WID-01' });
    const p2 = await Product.create({ company: comp2._id, owner: owner1._id, name: 'Widget Copy', sku: 'WID-01' });
    expect(p1.sku).toBe('WID-01');
    expect(p2.sku).toBe('WID-01');

    const w1 = await Warehouse.create({ company: comp1._id, owner: owner1._id, name: 'Main Bay', code: 'MAIN' });
    const w2 = await Warehouse.create({ company: comp2._id, owner: owner1._id, name: 'Main Bay 2', code: 'MAIN' });
    expect(w1.code).toBe('MAIN');
    expect(w2.code).toBe('MAIN');

    // Different owners CANNOT create duplicate SKU or warehouse code inside the SAME company
    await expect(
      Product.create({ company: comp1._id, owner: owner2._id, name: 'Dup Widget', sku: 'WID-01' })
    ).rejects.toMatchObject({ code: 11000 });

    await expect(
      Warehouse.create({ company: comp1._id, owner: owner2._id, name: 'Dup Bay', code: 'MAIN' })
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('4. Dry-run detects duplicates/missing-company safely without deleting, and apply migrates once clean', async () => {
    const db = mongoose.connection.db;
    const owner1 = new mongoose.Types.ObjectId();
    const owner2 = new mongoose.Types.ObjectId();
    const comp1 = new mongoose.Types.ObjectId();

    const productsCol = db.collection('products');
    const warehousesCol = db.collection('warehouses');

    // Simulate legacy deployment with owner-scoped unique indexes and no company-scoped unique indexes
    await productsCol.dropIndexes().catch(() => {});
    await warehousesCol.dropIndexes().catch(() => {});
    await productsCol.createIndex({ owner: 1, sku: 1 }, { unique: true, name: 'owner_1_sku_1' });
    await warehousesCol.createIndex({ owner: 1, code: 1 }, { unique: true, name: 'owner_1_code_1' });

    const missingCompProdId = new mongoose.Types.ObjectId();
    const dupProd1Id = new mongoose.Types.ObjectId();
    const dupProd2Id = new mongoose.Types.ObjectId();
    const dupWh1Id = new mongoose.Types.ObjectId();
    const dupWh2Id = new mongoose.Types.ObjectId();

    await productsCol.insertMany([
      { _id: missingCompProdId, owner: owner1, name: 'Orphan Legacy Part', sku: 'ORPHAN-1' },
      { _id: dupProd1Id, company: comp1, owner: owner1, name: 'Bolt A', sku: 'DUP-SKU' },
      { _id: dupProd2Id, company: comp1, owner: owner2, name: 'Bolt B', sku: 'DUP-SKU' },
    ]);

    await warehousesCol.insertMany([
      { _id: dupWh1Id, company: comp1, owner: owner1, name: 'Yard 1', code: 'DUP-WH' },
      { _id: dupWh2Id, company: comp1, owner: owner2, name: 'Yard 2', code: 'DUP-WH' },
    ]);

    const dryRunReport = await inspectCompanyIndexMigration(mongoose.connection);
    expect(dryRunReport.safeToApply).toBe(false);
    expect(dryRunReport.products.legacyOwnerIndexPresent).toBe(true);
    expect(dryRunReport.products.companyIndexPresent).toBe(false);
    expect(dryRunReport.products.missingCompanyCount).toBe(1);
    expect(dryRunReport.products.duplicateGroupCount).toBe(1);
    expect(dryRunReport.warehouses.duplicateGroupCount).toBe(1);

    // Apply MUST abort and keep every conflicting document intact
    await expect(applyCompanyIndexMigration(mongoose.connection)).rejects.toThrow(/Migration aborted/i);
    expect(await productsCol.countDocuments({})).toBe(3);
    expect(await warehousesCol.countDocuments({})).toBe(2);

    // Resolve conflicts manually (operator renames/assigns company)
    await productsCol.updateOne({ _id: missingCompProdId }, { $set: { company: comp1 } });
    await productsCol.updateOne({ _id: dupProd2Id }, { $set: { sku: 'DUP-SKU-2' } });
    await warehousesCol.updateOne({ _id: dupWh2Id }, { $set: { code: 'DUP-WH-2' } });

    const applyResult = await applyCompanyIndexMigration(mongoose.connection);
    expect(applyResult.report.safeToApply).toBe(true);
    expect(applyResult.report.products.companyIndexPresent).toBe(true);
    expect(applyResult.report.products.legacyOwnerIndexPresent).toBe(false);
    expect(applyResult.report.warehouses.companyIndexPresent).toBe(true);
    expect(applyResult.report.warehouses.legacyOwnerIndexPresent).toBe(false);
    expect(await productsCol.countDocuments({})).toBe(3);
    expect(await warehousesCol.countDocuments({})).toBe(2);
  });
});
