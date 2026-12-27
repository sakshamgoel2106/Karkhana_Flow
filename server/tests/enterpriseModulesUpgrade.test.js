const zlib = require('zlib');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const StockLedger = require('../models/StockLedger');
const Invoice = require('../models/Invoice');
const TeamActivity = require('../models/TeamActivity');
const { validateOperation } = require('../services/inventory.service');
const { runEnterpriseUpgradeMigration } = require('../scripts/migrateEnterpriseSettingsAndMemberships');
const { setImageKitClientForTest, resetImageKitClientForTest } = require('../config/imagekit');
const { getJwtSecret } = require('../config/env');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');

function createMockImageKitClient() {
  let seq = 0;
  const uploaded = new Map();
  const deletedIds = [];

  return {
    uploaded,
    deletedIds,
    failNextUpload: false,
    client: {
      files: {
        upload: async ({ fileName, folder, isPrivateFile }) => {
          if (this.failNextUpload) {
            throw new Error('ImageKit upstream timeout');
          }
          seq += 1;
          const fileId = `ik-file-${seq}`;
          const cleanFolder = String(folder || '/karkhanaflow').replace(/\/+$/, '');
          const filePath = `${cleanFolder}/${fileName}`;
          const url = `https://ik.imagekit.io/kf-test${filePath}`;
          const rec = {
            fileId,
            filePath,
            name: fileName,
            url,
            isPrivateFile: Boolean(isPrivateFile),
          };
          uploaded.set(fileId, rec);
          return rec;
        },
        delete: async (fileId) => {
          deletedIds.push(fileId);
          uploaded.delete(fileId);
        },
      },
      helper: {
        buildSrc: ({ urlEndpoint, src, signed, expiresIn }) => {
          const base = String(urlEndpoint || 'https://ik.imagekit.io/kf-test').replace(/\/+$/, '');
          const cleanSrc = String(src || '');
          const abs = /^https?:\/\//i.test(cleanSrc)
            ? cleanSrc
            : `${base}${cleanSrc.startsWith('/') ? '' : '/'}${cleanSrc}`;
          return signed ? `${abs}?ik-s=mock-sig&ik-t=${expiresIn || 3600}` : abs;
        },
      },
    },
  };
}

jest.setTimeout(120000);

const signToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '7d' });

function crc32Buf(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32Buf(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makeTestPngBuffer(width = 32, height = 32) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height, 0);
  for (let y = 0; y < height; y += 1) {
    raw[y * rowSize] = 0;
    for (let x = 0; x < width; x += 1) {
      const idx = y * rowSize + 1 + x * 3;
      raw[idx] = 217;
      raw[idx + 1] = 93;
      raw[idx + 2] = 57;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeTestPngDataUrl(width = 32, height = 32) {
  return `data:image/png;base64,${makeTestPngBuffer(width, height).toString('base64')}`;
}

beforeAll(async () => {
  await connectTestDB();
});

afterAll(async () => {
  await disconnectTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

describe('Enterprise Modules Upgrade: Valuation, Branding Assets, Company Settings, Team & Profile', () => {
  let adminUser;
  let adminToken;
  let workerUser;
  let workerToken;
  let company;
  let whA;
  let whB;
  let whEmpty;

  beforeEach(async () => {
    adminUser = await User.create({
      name: 'Owner Admin',
      email: 'owner@kf-enterprise.test',
      password: 'StrongPassword#1',
      role: 'ADMIN',
    });
    adminToken = signToken(adminUser._id);

    workerUser = await User.create({
      name: 'Scoped Worker',
      email: 'worker@kf-enterprise.test',
      password: 'StrongPassword#1',
      role: 'WORKER',
    });
    workerToken = signToken(workerUser._id);

    company = await Company.create({
      name: 'Apex Traders',
      code: 'APEX01',
      gstin: '27AABCU9603R1ZM',
      city: 'Mumbai',
      state: 'Maharashtra',
      createdBy: adminUser._id,
    });

    await Membership.create({
      userId: adminUser._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      warehouseAccessMode: 'ALL',
      status: 'ACTIVE',
    });

    whA = await Warehouse.create({
      name: 'Main Depot',
      code: 'WH-MH-001',
      company: company._id,
      owner: adminUser._id,
    });
    whB = await Warehouse.create({
      name: 'North Branch',
      code: 'WH-DL-001',
      company: company._id,
      owner: adminUser._id,
    });
    whEmpty = await Warehouse.create({
      name: 'Spare Annex',
      code: 'WH-MH-002',
      company: company._id,
      owner: adminUser._id,
    });

    await Membership.create({
      userId: workerUser._id,
      companyId: company._id,
      role: 'WORKER',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [whA._id],
      status: 'ACTIVE',
    });
  });

  test('A. Inventory Valuation: FIFO batches, UoM grouping, missing-cost vs zero-cost, restricted scope & PDF', async () => {
    const steelBolt = await Product.create({
      name: 'Steel Bolt M8',
      sku: 'BOLT-M8',
      category: 'Hardware',
      unitOfMeasure: 'pcs',
      costPrice: 50,
      company: company._id,
      owner: adminUser._id,
    });
    const copperWire = await Product.create({
      name: 'Copper Wire Spool',
      sku: 'WIRE-CU',
      category: 'Electrical',
      unitOfMeasure: 'kg',
      costPrice: 0,
      company: company._id,
      owner: adminUser._id,
    });
    const freeSample = await Product.create({
      name: 'Promo Washer',
      sku: 'WASH-FREE',
      category: 'Hardware',
      unitOfMeasure: 'pcs',
      costPrice: 0,
      company: company._id,
      owner: adminUser._id,
    });

    const createAndValidateReceipt = async (warehouseId, items, reference) => {
      const createRes = await request(app)
        .post('/api/v1/inventory/operations')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .send({
          type: 'RECEIPT',
          destinationWarehouse: String(warehouseId),
          items: items.map((i) => ({ ...i, product: String(i.product) })),
          reference,
        });
      expect(createRes.status).toBe(201);
      const valRes = await request(app)
        .post(`/api/v1/inventory/operations/${createRes.body._id}/validate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id));
      expect(valRes.status).toBe(200);
    };

    // WH A: 100 @ 50 + 50 @ 60 = 8000 (150 pcs)
    await createAndValidateReceipt(whA._id, [{ product: steelBolt._id, quantity: 100, unitCost: 50 }], 'REC-A1');
    await createAndValidateReceipt(whA._id, [{ product: steelBolt._id, quantity: 50, unitCost: 60 }], 'REC-A2');

    // WH B: 200 @ 40 = 8000 (200 pcs) using same SKU across warehouses
    await createAndValidateReceipt(whB._id, [{ product: steelBolt._id, quantity: 200, unitCost: 40 }], 'REC-B1');

    // Copper Wire in WH B without costPrice & without unitCost -> flagged missing cost (costMissing: true)
    await createAndValidateReceipt(whB._id, [{ product: copperWire._id, quantity: 10 }], 'REC-B2');

    // Promo Washer in WH A with explicit unitCost: 0 -> verified zero cost (costMissing: false)
    await createAndValidateReceipt(whA._id, [{ product: freeSample._id, quantity: 25, unitCost: 0 }], 'REC-A3');

    // Admin combined detailed valuation
    const adminAllRes = await request(app)
      .get('/api/v1/inventory/valuation?detailed=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));

    expect(adminAllRes.status).toBe(200);
    expect(adminAllRes.body.summary.totalValue).toBe(16000);
    expect(adminAllRes.body.summary.uniqueProductCount).toBe(3); // bolt counted once across WH A & WH B + wire + washer
    expect(adminAllRes.body.summary.totalAccessibleWarehouses).toBe(3); // includes whEmpty
    expect(adminAllRes.body.summary.missingCostRowCount).toBe(1);

    // UoM separation: pcs (150 + 200 + 25 = 375 pcs) and kg (10 kg) kept distinct
    const byUnitMap = Object.fromEntries(
      adminAllRes.body.summary.byUnit.map((u) => [u.unitOfMeasure, u.totalQuantity])
    );
    expect(byUnitMap.pcs).toBe(375);
    expect(byUnitMap.kg).toBe(10);

    // Warehouse comparison contributions (50% WH A, 50% WH B, 0% Spare Annex)
    const whMap = Object.fromEntries(
      adminAllRes.body.warehouses.map((w) => [String(w._id), w])
    );
    expect(whMap[String(whA._id)].totalValue).toBe(8000);
    expect(whMap[String(whA._id)].contributionPercent).toBe(50);
    expect(whMap[String(whB._id)].totalValue).toBe(8000);
    expect(whMap[String(whB._id)].contributionPercent).toBe(50);
    expect(whMap[String(whEmpty._id)].totalValue).toBe(0);

    // Promo washer explicit 0 cost must NOT be flagged missing cost; copper wire must be flagged
    const washerRow = adminAllRes.body.rows.find((r) => String(r.product._id) === String(freeSample._id));
    const wireRow = adminAllRes.body.rows.find((r) => String(r.product._id) === String(copperWire._id));
    expect(washerRow.hasMissingCost).toBe(false);
    expect(wireRow.hasMissingCost).toBe(true);

    // Worker role cannot access financial valuation (403)
    const workerForbiddenRes = await request(app)
      .get('/api/v1/inventory/valuation?detailed=true')
      .set('Authorization', `Bearer ${workerToken}`)
      .set('x-company-id', String(company._id));
    expect(workerForbiddenRes.status).toBe(403);

    // Restricted MANAGER scoped ONLY to WH A: sees ONLY WH A (8000), never WH B or company-wide 16000
    const restrictedMgr = await User.create({
      name: 'Scoped Manager',
      email: 'mgr-scoped@kf-enterprise.test',
      password: 'StrongPassword#1',
      role: 'MANAGER',
    });
    const restrictedMgrToken = signToken(restrictedMgr._id);
    await Membership.create({
      userId: restrictedMgr._id,
      companyId: company._id,
      role: 'MANAGER',
      warehouseAccessMode: 'SELECTED',
      warehouseIds: [whA._id],
      status: 'ACTIVE',
    });

    const mgrRes = await request(app)
      .get('/api/v1/inventory/valuation?detailed=true')
      .set('Authorization', `Bearer ${restrictedMgrToken}`)
      .set('x-company-id', String(company._id));

    expect(mgrRes.status).toBe(200);
    expect(mgrRes.body.summary.totalValue).toBe(8000);
    expect(mgrRes.body.summary.totalAccessibleWarehouses).toBe(1);
    expect(mgrRes.body.warehouses).toHaveLength(1);
    expect(String(mgrRes.body.warehouses[0]._id)).toBe(String(whA._id));

    // Restricted manager querying unauthorized WH B directly returns 403
    const forbiddenWhRes = await request(app)
      .get(`/api/v1/inventory/valuation?detailed=true&warehouse=${whB._id}`)
      .set('Authorization', `Bearer ${restrictedMgrToken}`)
      .set('x-company-id', String(company._id));
    expect(forbiddenWhRes.status).toBe(403);

    // Valuation PDF export
    const pdfRes = await request(app)
      .get('/api/v1/inventory/valuation/pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.slice(0, 8).toString('latin1')).toContain('%PDF-1.4');
  });

  test('B & E. My Profile, ImageKit Private Avatar + Multer/Sharp Validation, Password Security & /auth/me Masking', async () => {
    const prevEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;
    const prevPriv = process.env.IMAGEKIT_PRIVATE_KEY;
    const prevFolder = process.env.IMAGEKIT_FOLDER;
    process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/kf-test';
    process.env.IMAGEKIT_PRIVATE_KEY = 'private_test_key_123';
    process.env.IMAGEKIT_FOLDER = '/karkhanaflow';

    const ikHarness = createMockImageKitClient();
    setImageKitClientForTest(ikHarness.client);

    try {
      // Upload valid PNG avatar via Multer field 'avatar'
      const uploadRes = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', makeTestPngBuffer(640, 400), { filename: 'avatar.png', contentType: 'image/png' });

      expect(uploadRes.status).toBe(200);
      expect(uploadRes.body.success).toBe(true);
      expect(uploadRes.body.avatar.filePath).toContain(`/karkhanaflow/users/${adminUser._id}/avatars/`);
      expect(uploadRes.body.avatar.width).toBe(400); // Sharp square crop preserves <= 512x512
      expect(uploadRes.body.avatar.height).toBe(400);
      expect(uploadRes.body.avatar.isPrivate).toBe(true);
      expect(uploadRes.body.avatarUrl).toContain('ik-s=mock-sig');

      const dbUserAfterUpload = await User.findById(adminUser._id).lean();
      expect(dbUserAfterUpload.avatar.fileId).toBe(uploadRes.body.avatar.fileId);
      // Permanent DB record must NOT store temporary query token
      expect(dbUserAfterUpload.avatar.url).not.toContain('ik-s=');

      // Unsupported format -> 415
      const badFormat = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', Buffer.from('<html>evil</html>'), { filename: 'evil.html', contentType: 'text/html' });
      expect(badFormat.status).toBe(415);

      // Corrupted PNG -> 400
      const corruptedPng = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', Buffer.from('not-a-real-png-binary'), { filename: 'broken.png', contentType: 'image/png' });
      expect(corruptedPng.status).toBe(400);

      // > 2 MB -> 413
      const oversizedBuf = Buffer.alloc(2 * 1024 * 1024 + 500, 0x41);
      const tooLargeRes = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', oversizedBuf, { filename: 'huge.png', contentType: 'image/png' });
      expect(tooLargeRes.status).toBe(413);

      // Update profile + preferences
      const profRes = await request(app)
        .put('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Owner Admin Updated',
          displayName: 'Chief Ops',
          phone: '+91 98200 12345',
          personalPreferences: {
            dateFormat: 'YYYY-MM-DD',
            timezone: 'Asia/Kolkata',
            defaultWarehouseId: String(whA._id),
            emailAlerts: false,
          },
        });
      expect(profRes.status).toBe(200);

      // Change password: reject wrong current password, accept valid one & update passwordChangedAt
      const wrongPwRes = await request(app)
        .put('/api/v1/auth/password')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ currentPassword: 'WrongPassword!', newPassword: 'NewStrongPassword#2' });
      expect(wrongPwRes.status).toBe(400);

      const okPwRes = await request(app)
        .put('/api/v1/auth/password')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ currentPassword: 'StrongPassword#1', newPassword: 'NewStrongPassword#2' });
      expect(okPwRes.status).toBe(200);
      expect(okPwRes.body.passwordChangedAt).toBeTruthy();
      if (okPwRes.body.token) {
        adminToken = okPwRes.body.token;
      }

      // Google-only user without local password can set initial password without currentPassword
      const googleUser = await User.create({
        name: 'Google User',
        email: 'google.only@kf-enterprise.test',
        authProvider: 'google',
        googleId: 'g-12345',
      });
      const googleToken = signToken(googleUser._id);
      const setGooglePw = await request(app)
        .put('/api/v1/auth/password')
        .set('Authorization', `Bearer ${googleToken}`)
        .send({ newPassword: 'GoogleSetPassword#9' });
      expect(setGooglePw.status).toBe(200);

      // Replace avatar -> deletes old private fileId from ImageKit & preserves clean DB state
      const firstFileId = uploadRes.body.avatar.fileId;
      const replaceRes = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', makeTestPngBuffer(48, 48), { filename: 'avatar-v2.png', contentType: 'image/png' });
      expect(replaceRes.status).toBe(200);
      expect(ikHarness.deletedIds).toContain(firstFileId);

      // Simulated ImageKit failure -> 502 and preserves previous v2 avatar
      ikHarness.client.files.upload = async () => {
        throw new Error('Upstream error');
      };
      const ikFailRes = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', makeTestPngBuffer(32, 32), { filename: 'avatar-v3.png', contentType: 'image/png' });
      expect(ikFailRes.status).toBe(502);
      const stillV2 = await User.findById(adminUser._id).lean();
      expect(stillV2.avatar.fileId).toBe(replaceRes.body.avatar.fileId);

      // Missing ImageKit credentials -> 500 IMAGEKIT_NOT_CONFIGURED (app routes remain healthy)
      resetImageKitClientForTest();
      process.env.IMAGEKIT_PRIVATE_KEY = '';
      process.env.IMAGEKIT_URL_ENDPOINT = '';
      const missingCredsRes = await request(app)
        .post('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('avatar', makeTestPngBuffer(32, 32), { filename: 'avatar-v4.png', contentType: 'image/png' });
      expect(missingCredsRes.status).toBe(500);

      // Restore mock for /auth/me + Team Management signed avatar checks
      process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/kf-test';
      process.env.IMAGEKIT_PRIVATE_KEY = 'private_test_key_123';
      setImageKitClientForTest(ikHarness.client);

      await Company.updateOne(
        { _id: company._id },
        {
          $set: {
            'billingSettings.bankDetails': {
              bankName: 'HDFC Bank',
              accountHolder: 'Apex Traders',
              accountNumber: '123456789012',
              ifsc: 'HDFC0001234',
              upiId: 'apextraders@hdfcbank',
            },
          },
        }
      );

      const adminMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id));
      expect(adminMe.status).toBe(200);
      expect(adminMe.body.displayName).toBe('Chief Ops');
      expect(adminMe.body.avatarUrl).toContain('ik-s=mock-sig');
      expect(adminMe.body.activeCompany.billingSettings.bankDetails.accountNumber).toBe('123456789012');

      const membersRes = await request(app)
        .get('/api/v1/companies/members')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id));
      expect(membersRes.status).toBe(200);
      const adminMemberRow = membersRes.body.find((m) => String(m.userId?._id) === String(adminUser._id));
      expect(adminMemberRow.userId.avatarUrl).toContain('ik-s=mock-sig');

      const workerMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${workerToken}`)
        .set('x-company-id', String(company._id));
      expect(workerMe.status).toBe(200);
      expect(workerMe.body.activeCompany.billingSettings.bankDetails.accountNumber).toBe('XXXXXXXX9012');

      // Delete avatar clears DB and removes from ImageKit
      const delAvatar = await request(app)
        .delete('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delAvatar.status).toBe(200);
      expect(delAvatar.body.avatarUrl).toBe('');
      expect(ikHarness.deletedIds).toContain(replaceRes.body.avatar.fileId);
    } finally {
      resetImageKitClientForTest();
      process.env.IMAGEKIT_URL_ENDPOINT = prevEndpoint;
      process.env.IMAGEKIT_PRIVATE_KEY = prevPriv;
      process.env.IMAGEKIT_FOLDER = prevFolder;
    }
  });

  test('C. Company Settings, Branding Assets Isolation, Historical Invoice Preservation & PO Prefix', async () => {
    const logoV1 = makeTestPngDataUrl(64, 32);
    const logoV2 = makeTestPngDataUrl(80, 40);

    // Non-admin cannot upload company asset or edit settings
    const workerAssetRes = await request(app)
      .post('/api/v1/companies/current/assets')
      .set('Authorization', `Bearer ${workerToken}`)
      .set('x-company-id', String(company._id))
      .send({ kind: 'COMPANY_LOGO', fileName: 'logo.png', mimeType: 'image/png', dataUrl: logoV1 });
    expect(workerAssetRes.status).toBe(403);

    // Upload Logo v1 as Company Admin
    const uploadV1 = await request(app)
      .post('/api/v1/companies/current/assets')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ kind: 'COMPANY_LOGO', fileName: 'logo-v1.png', mimeType: 'image/png', dataUrl: logoV1 });
    expect(uploadV1.status).toBe(201);
    const v1Url = uploadV1.body.asset.url;

    // Bank mismatch validation
    const mismatchBank = await request(app)
      .put('/api/v1/companies/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        billingSettings: {
          bankDetails: {
            bankName: 'ICICI',
            accountNumber: '1122334455',
            confirmAccountNumber: '9999999999',
            ifsc: 'ICIC0000123',
          },
        },
      });
    expect(mismatchBank.status).toBe(400);

    // Changing company code is explicitly blocked with 400
    const changeCodeRes = await request(app)
      .put('/api/v1/companies/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ name: 'Apex Traders Pvt Ltd', code: 'HACKEDCODE' });
    expect(changeCodeRes.status).toBe(400);

    // Valid company settings update succeeds and preserves code
    const saveSettings = await request(app)
      .put('/api/v1/companies/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        name: 'Apex Traders Pvt Ltd',
        billingSettings: {
          legalName: 'Apex Traders Private Limited',
          purchaseOrderPrefix: 'KFPO',
          invoicePrefix: 'APEX',
          gstRegistrationStatus: 'REGISTERED',
          showSignature: true,
          paymentSettings: {
            showBankDetailsOnInvoice: false,
            showUpiOnInvoice: true,
            showPaymentQrOnInvoice: true,
          },
          bankDetails: {
            bankName: 'ICICI Bank',
            accountNumber: '112233445566',
            confirmAccountNumber: '112233445566',
            ifsc: 'ICIC0000123',
            upiId: 'apex@icici',
          },
        },
      });
    expect(saveSettings.status).toBe(200);
    expect(saveSettings.body.company.code).toBe('APEX01');

    // PO created now uses custom purchaseOrderPrefix KFPO
    const supplier = await Supplier.create({
      name: 'Bharat Steel Supply',
      company: company._id,
      owner: adminUser._id,
      status: 'ACTIVE',
    });
    const prod = await Product.create({
      name: 'Raw Sheet',
      sku: 'RAW-01',
      company: company._id,
      owner: adminUser._id,
      sellingPrice: 120,
    });
    const poRes = await request(app)
      .post('/api/v1/purchase-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        supplier: String(supplier._id),
        destinationWarehouse: String(whA._id),
        items: [{ product: String(prod._id), orderedQuantity: 10, unitCost: 80 }],
      });
    expect(poRes.status).toBe(201);
    expect(poRes.body.poNumber).toMatch(/^KFPO-\d{4}-0001$/);

    // Create Invoice -> stamps sellerSnapshot.logoUrl === v1Url
    const invRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        customer: {
          customerType: 'INDIVIDUAL',
          gstRegistrationStatus: 'UNREGISTERED',
          name: 'Metro Retail',
          companyName: 'Metro Retail',
          phone: '9820012345',
          address: { street: '45 Market St', city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
        },
        sourceWarehouse: String(whA._id),
        deductStock: false,
        items: [{ product: String(prod._id), name: 'Raw Sheet', quantity: 2, unitPrice: 120, taxRate: 18 }],
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.sellerSnapshot.logoUrl).toBe(v1Url);

    // Replace Logo with v2 -> Historical Invoice MUST still point to v1Url AND old v1Url STILL resolves 200!
    const uploadV2 = await request(app)
      .post('/api/v1/companies/current/assets')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ kind: 'COMPANY_LOGO', fileName: 'logo-v2.png', mimeType: 'image/png', dataUrl: logoV2 });
    expect(uploadV2.status).toBe(201);
    expect(uploadV2.body.asset.url).not.toBe(v1Url);

    const oldInvoice = await Invoice.findById(invRes.body._id).lean();
    expect(oldInvoice.sellerSnapshot.logoUrl).toBe(v1Url);

    const oldAssetFetch = await request(app).get(v1Url);
    expect(oldAssetFetch.status).toBe(200);
    expect(oldAssetFetch.headers['cross-origin-resource-policy']).toBe('cross-origin');

    // Legacy /companies/current/assets upload + PDF embedded image verification, PLUS ImageKit /companies/current/logo lifecycle!
    const mpLogo = await request(app)
      .post('/api/v1/companies/current/assets')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .field('kind', 'COMPANY_SIGNATURE')
      .attach('file', makeTestPngBuffer(90, 36), { filename: 'signature.png', contentType: 'image/png' });
    expect(mpLogo.status).toBe(201);
    expect(mpLogo.body.asset.width).toBe(90);

    // Download invoice PDF and confirm embedded logo /XObject /Subtype /Image is rendered cleanly
    const invPdfRes = await request(app)
      .get(`/api/v1/invoices/${invRes.body._id}/pdf`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(invPdfRes.status).toBe(200);
    expect(invPdfRes.body.slice(0, 8).toString('latin1')).toContain('%PDF-1.4');
    expect(invPdfRes.body.toString('latin1')).toContain('/Subtype /Image');

    // Now test ImageKit Company Logo pipeline (/companies/current/logo)
    const prevEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;
    const prevPriv = process.env.IMAGEKIT_PRIVATE_KEY;
    const prevFolder = process.env.IMAGEKIT_FOLDER;
    process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/kf-test';
    process.env.IMAGEKIT_PRIVATE_KEY = 'private_test_key_123';
    process.env.IMAGEKIT_FOLDER = '/karkhanaflow';
    const ikHarness = createMockImageKitClient();
    setImageKitClientForTest(ikHarness.client);

    try {
      // Non-admin blocked from uploading company logo -> 403
      const workerLogoRes = await request(app)
        .post('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${workerToken}`)
        .set('x-company-id', String(company._id))
        .attach('logo', makeTestPngBuffer(100, 50), { filename: 'unauth.png', contentType: 'image/png' });
      expect(workerLogoRes.status).toBe(403);

      // Horizontal 1400x350 logo resized proportionally by Sharp to 1200x300 (never cropped)
      const ikLogoV1 = await request(app)
        .post('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .attach('logo', makeTestPngBuffer(1400, 350), { filename: 'wide-logo.png', contentType: 'image/png' });
      expect(ikLogoV1.status).toBe(200);
      expect(ikLogoV1.body.logo.width).toBe(1200);
      expect(ikLogoV1.body.logo.height).toBe(300);
      expect(ikLogoV1.body.logo.filePath).toContain(`/karkhanaflow/companies/${company._id}/logos/`);

      // Generate invoice -> snapshots ImageKit logo URL
      const ikInvRes = await request(app)
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .send({
          customer: {
            customerType: 'INDIVIDUAL',
            gstRegistrationStatus: 'UNREGISTERED',
            name: 'ImageKit Buyer',
            companyName: 'ImageKit Buyer',
            phone: '9820012345',
            address: { street: '1 Link Road', city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
          },
          sourceWarehouse: String(whA._id),
          deductStock: false,
          items: [{ product: String(prod._id), name: 'Raw Sheet', quantity: 1, unitPrice: 120, taxRate: 18 }],
        });
      expect(ikInvRes.status).toBe(201);
      expect(ikInvRes.body.sellerSnapshot.logoUrl).toBe(ikLogoV1.body.logo.url);

      // Replace logo with v2 -> v1 MUST NOT be deleted because ikInvRes references it!
      const ikLogoV2 = await request(app)
        .post('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .attach('logo', makeTestPngBuffer(200, 100), { filename: 'logo-v2.png', contentType: 'image/png' });
      expect(ikLogoV2.status).toBe(200);
      expect(ikHarness.deletedIds).not.toContain(ikLogoV1.body.logo.fileId);

      // Replace v2 (unreferenced by any invoice) with v3 -> v2 IS safely deleted!
      const ikLogoV3 = await request(app)
        .post('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .attach('logo', makeTestPngBuffer(180, 90), { filename: 'logo-v3.png', contentType: 'image/png' });
      expect(ikLogoV3.status).toBe(200);
      expect(ikHarness.deletedIds).toContain(ikLogoV2.body.logo.fileId);

      // Simulated DB save failure -> cleans up newly uploaded orphan on ImageKit & keeps v3 intact!
      const origSave = Company.prototype.save;
      Company.prototype.save = async function failOnce() {
        Company.prototype.save = origSave;
        throw new Error('Simulated MongoDB write failure');
      };
      const dbFailRes = await request(app)
        .post('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id))
        .attach('logo', makeTestPngBuffer(150, 80), { filename: 'orphan-logo.png', contentType: 'image/png' });
      expect(dbFailRes.status).toBe(500);
      Company.prototype.save = origSave;

      const compAfterFail = await Company.findById(company._id).lean();
      expect(compAfterFail.logo.fileId).toBe(ikLogoV3.body.logo.fileId);
      expect(ikHarness.deletedIds.length).toBeGreaterThanOrEqual(2);

      // DELETE /companies/current/logo removes active reference cleanly
      const delLogo = await request(app)
        .delete('/api/v1/companies/current/logo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-company-id', String(company._id));
      expect(delLogo.status).toBe(200);
      expect(delLogo.body.company.logo.url).toBe('');
      expect(ikHarness.deletedIds).toContain(ikLogoV3.body.logo.fileId);
    } finally {
      resetImageKitClientForTest();
      process.env.IMAGEKIT_URL_ENDPOINT = prevEndpoint;
      process.env.IMAGEKIT_PRIVATE_KEY = prevPriv;
      process.env.IMAGEKIT_FOLDER = prevFolder;
    }
  });

  test('D. Team Management: Direct add, atomic edit, invite duplicate/resend, last-admin protection & removal', async () => {
    const secondUser = await User.create({
      name: 'Second Admin Candidate',
      email: 'candidate@kf-enterprise.test',
      password: 'StrongPassword#1',
    });

    // Reject direct add with SELECTED access and empty warehouses
    const badAdd = await request(app)
      .post('/api/v1/companies/members/direct')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        name: secondUser.name,
        email: secondUser.email,
        role: 'MANAGER',
        warehouseAccessMode: 'SELECTED',
        warehouseIds: [],
      });
    expect(badAdd.status).toBe(400);

    // Valid direct add with employeeId
    const okAdd = await request(app)
      .post('/api/v1/companies/members/direct')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        name: secondUser.name,
        email: secondUser.email,
        role: 'MANAGER',
        warehouseAccessMode: 'SELECTED',
        warehouseIds: [String(whA._id)],
        employeeId: 'EMP-101',
        designation: 'Branch Lead',
      });
    expect(okAdd.status).toBe(201);
    const secondMembershipId = okAdd.body.membership._id;

    // Duplicate pending invite blocked (409), resend rotates token
    const inv1 = await request(app)
      .post('/api/v1/companies/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({
        email: 'newbie@kf-enterprise.test',
        role: 'WORKER',
        warehouseAccessMode: 'SELECTED',
        warehouseIds: [String(whA._id)],
        employeeId: 'EMP-202',
      });
    expect(inv1.status).toBe(201);

    const dupInv = await request(app)
      .post('/api/v1/companies/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ email: 'newbie@kf-enterprise.test', role: 'WORKER', warehouseAccessMode: 'ALL' });
    expect(dupInv.status).toBe(409);

    const resendRes = await request(app)
      .post(`/api/v1/companies/invitations/${inv1.body.invitation._id}/resend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(resendRes.status).toBe(200);
    expect(resendRes.body.rawToken).toBeTruthy();

    // Atomic PUT /members/:id rejects empty SELECTED warehouses, accepts valid role + warehouse update
    const badPut = await request(app)
      .put(`/api/v1/companies/members/${secondMembershipId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ role: 'COMPANY_ADMIN', warehouseAccessMode: 'SELECTED', warehouseIds: [] });
    expect(badPut.status).toBe(400);

    // Last active COMPANY_ADMIN cannot demote/suspend/remove themselves while only 1 active admin exists
    const adminMembership = await Membership.findOne({ userId: adminUser._id, companyId: company._id });
    const selfDemote = await request(app)
      .put(`/api/v1/companies/members/${adminMembership._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ role: 'MANAGER', warehouseAccessMode: 'ALL' });
    expect(selfDemote.status).toBe(400);

    const selfRemoveReq = await request(app)
      .post(`/api/v1/companies/members/${adminMembership._id}/request-removal`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(selfRemoveReq.status).toBe(400);

    // Removal without pending request blocked (400), then request -> approve removes member while preserving ledger
    await StockLedger.create({
      product: new (require('mongoose').Types.ObjectId)(),
      warehouse: whA._id,
      operationType: 'RECEIPT',
      quantityChange: 5,
      previousQuantity: 0,
      newQuantity: 5,
      user: secondUser._id,
      owner: adminUser._id,
      company: company._id,
    });

    // Approving removal without pending request must fail (400), then request -> approve removes member while preserving ledger
    const prematureApprove = await request(app)
      .post(`/api/v1/companies/members/${secondMembershipId}/approve-removal`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(prematureApprove.status).toBe(400);

    const reqRemoval = await request(app)
      .post(`/api/v1/companies/members/${secondMembershipId}/request-removal`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id))
      .send({ reason: 'Role ended' });
    expect(reqRemoval.status).toBe(200);

    const execRemoval = await request(app)
      .post(`/api/v1/companies/members/${secondMembershipId}/approve-removal`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(execRemoval.status).toBe(200);

    const ledgerPreserved = await StockLedger.countDocuments({ user: secondUser._id, company: company._id });
    expect(ledgerPreserved).toBe(1);

    const activityRes = await request(app)
      .get('/api/v1/companies/team-activity')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', String(company._id));
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.activities.length).toBeGreaterThanOrEqual(4);
    expect(await TeamActivity.countDocuments({ company: company._id })).toBeGreaterThanOrEqual(4);
  });

  test('Migration script: dry-run makes 0 writes, apply backfills idempotently without overwriting existing fields', async () => {
    const legacyOwner = await User.create({
      name: 'Legacy Owner',
      email: 'legacy@kf-enterprise.test',
      password: 'Password#1',
    });
    const legacyComp = await Company.create({
      name: 'Legacy Works',
      code: 'LEG01',
      address: '12 Old Market Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      createdBy: legacyOwner._id,
    });
    // Simulate legacy membership missing warehouseAccessMode & joinedAt
    await Membership.collection.insertOne({
      userId: legacyOwner._id,
      companyId: legacyComp._id,
      role: 'COMPANY_ADMIN',
      warehouseIds: [whA._id],
      status: 'ACTIVE',
      createdAt: new Date('2025-01-01T00:00:00Z'),
    });

    const dry = await runEnterpriseUpgradeMigration({ apply: false });
    expect(dry.mode).toBe('DRY_RUN');
    expect(dry.companies.updated).toBeGreaterThanOrEqual(1);
    expect(dry.memberships.updated).toBeGreaterThanOrEqual(1);

    // Dry run must NOT have mutated DB
    const stillLegacy = await Company.findById(legacyComp._id).lean();
    expect(stillLegacy.registeredAddress?.addressLine1 || '').toBe('');

    const applied = await runEnterpriseUpgradeMigration({ apply: true });
    expect(applied.mode).toBe('APPLY');

    const migratedComp = await Company.findById(legacyComp._id).lean();
    expect(migratedComp.registeredAddress.addressLine1).toBe('12 Old Market Road');
    expect(migratedComp.registeredAddress.city).toBe('Pune');

    const migratedMem = await Membership.findOne({ userId: legacyOwner._id, companyId: legacyComp._id }).lean();
    expect(migratedMem.warehouseAccessMode).toBe('SELECTED');
    expect(migratedMem.joinedAt).toBeTruthy();

    // Second apply is idempotent
    const secondRun = await runEnterpriseUpgradeMigration({ apply: true });
    expect(secondRun.companies.updated).toBe(0);
    expect(secondRun.memberships.updated).toBe(0);
  });
});
