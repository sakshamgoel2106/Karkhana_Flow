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
const StockLayer = require('../models/StockLayer');
const StockLedger = require('../models/StockLedger');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');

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

describe('Company-Scoped Suppliers & Purchase Orders', () => {
  let adminA, restrictedWorkerA, adminB;
  let tokenAdminA, tokenRestrictedA, tokenAdminB;
  let companyA, companyB;
  let whA1, whA2, whB1;
  let prodA, prodB;

  beforeEach(async () => {
    adminA = await User.create({ name: 'Admin A', email: 'admina@kf.com', password: 'Password123!', role: 'ADMIN' });
    restrictedWorkerA = await User.create({ name: 'Worker WH2', email: 'workera@kf.com', password: 'Password123!', role: 'WORKER' });
    adminB = await User.create({ name: 'Admin B', email: 'adminb@kf.com', password: 'Password123!', role: 'ADMIN' });

    tokenAdminA = generateToken(adminA._id);
    tokenRestrictedA = generateToken(restrictedWorkerA._id);
    tokenAdminB = generateToken(adminB._id);

    companyA = await Company.create({ name: 'Alpha Trading', code: 'ALPHA1', createdBy: adminA._id });
    companyB = await Company.create({ name: 'Beta Retail', code: 'BETA1', createdBy: adminB._id });

    whA1 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Alpha Main', code: 'A-WH1' });
    whA2 = await Warehouse.create({ company: companyA._id, owner: adminA._id, name: 'Alpha Annex', code: 'A-WH2' });
    whB1 = await Warehouse.create({ company: companyB._id, owner: adminB._id, name: 'Beta Main', code: 'B-WH1' });

    await Membership.create({ userId: adminA._id, companyId: companyA._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({
      userId: restrictedWorkerA._id,
      companyId: companyA._id,
      role: 'WORKER',
      status: 'ACTIVE',
      warehouseIds: [whA2._id]
    });
    await Membership.create({ userId: adminB._id, companyId: companyB._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });

    prodA = await Product.create({
      company: companyA._id,
      owner: adminA._id,
      name: 'Brass Coupling 10mm',
      sku: 'BRS-010',
      prices: [{ currency: 'INR', amount: 120 }],
      costPrice: 50
    });

    prodB = await Product.create({
      company: companyB._id,
      owner: adminB._id,
      name: 'Copper Pipe',
      sku: 'COP-001',
      prices: [{ currency: 'INR', amount: 300 }],
      costPrice: 180
    });
  });

  const authHeaders = (token, companyId) => ({
    Authorization: `Bearer ${token}`,
    'x-company-id': String(companyId)
  });

  it('enforces company-scoped supplier CRUD, duplicate code per company, and delete guard when POs exist', async () => {
    const createRes = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        name: 'Shree Metals Pvt Ltd',
        code: 'SUP-01',
        contactPerson: 'Ramesh',
        email: 'sales@shreemetals.in',
        phone: '9876543210',
        paymentTermsDays: 45
      });

    expect(createRes.status).toBe(201);
    const supA = createRes.body;
    expect(supA.code).toBe('SUP-01');
    expect(supA.paymentTermsDays).toBe(45);

    // Duplicate code in Company A rejected
    const dupRes = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ name: 'Duplicate Code Supplier', code: 'SUP-01' });
    expect(dupRes.status).toBe(400);

    // Same code allowed in Company B (company-scoped uniqueness)
    const createBRes = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenAdminB, companyB._id))
      .send({ name: 'Beta Metals', code: 'SUP-01' });
    expect(createBRes.status).toBe(201);

    // Restricted worker cannot create supplier (403)
    const workerCreate = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenRestrictedA, companyA._id))
      .send({ name: 'Unauthorized Supplier' });
    expect(workerCreate.status).toBe(403);

    // Company B cannot read or mutate Company A supplier
    const crossGet = await request(app)
      .get(`/api/v1/suppliers/${supA._id}`)
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(crossGet.status).toBe(404);

    const listB = await request(app)
      .get('/api/v1/suppliers')
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(listB.status).toBe(200);
    expect(listB.body).toHaveLength(1);
    expect(listB.body[0].name).toBe('Beta Metals');

    // Update works in Company A
    const updateRes = await request(app)
      .put(`/api/v1/suppliers/${supA._id}`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ contactPerson: 'Suresh', status: 'ACTIVE' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.contactPerson).toBe('Suresh');

    // Create PO referencing supA -> delete must fail with 400
    const poRes = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supA._id,
        destinationWarehouse: whA1._id,
        items: [{ product: prodA._id, orderedQuantity: 10, unitCost: 50 }]
      });
    expect(poRes.status).toBe(201);

    const blockedDelete = await request(app)
      .delete(`/api/v1/suppliers/${supA._id}`)
      .set(authHeaders(tokenAdminA, companyA._id));
    expect(blockedDelete.status).toBe(400);

    // Unreferenced supplier in Company B deletes cleanly
    const okDelete = await request(app)
      .delete(`/api/v1/suppliers/${createBRes.body._id}`)
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(okDelete.status).toBe(200);
    expect(await Supplier.findById(createBRes.body._id)).toBeNull();
  });

  it('handles 100-unit PO partial receipt of 60, repeated confirmation guard, StockLedger linking, and completion of remaining 40', async () => {
    const supRes = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ name: 'Precision Brass Co', code: 'PBC-1' });
    const supId = supRes.body._id;

    // 1. Create DRAFT PO for 100 units at cost 50
    const createPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supId,
        destinationWarehouse: whA1._id,
        items: [{ product: prodA._id, orderedQuantity: 100, unitCost: 50 }],
        notes: 'Initial bulk order'
      });
    expect(createPo.status).toBe(201);
    const poId = createPo.body._id;
    const poLineId = createPo.body.items[0]._id;
    expect(createPo.body.status).toBe('DRAFT');
    expect(createPo.body.summary.totalOrdered).toBe(100);
    expect(createPo.body.summary.totalOutstanding).toBe(100);

    // Draft receipt blocked before approval
    const draftReceive = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 10 }]
      });
    expect(draftReceive.status).toBe(400);

    // Update allowed while DRAFT
    const draftEdit = await request(app)
      .put(`/api/v1/purchase-orders/${poId}`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ notes: 'Updated draft notes' });
    expect(draftEdit.status).toBe(200);
    expect(draftEdit.body.notes).toBe('Updated draft notes');

    // Approve DRAFT -> APPROVED
    const approveRes = await request(app)
      .put(`/api/v1/purchase-orders/${poId}/approve`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe('APPROVED');

    // Double approve blocked (409); draft edit blocked (409)
    const doubleApprove = await request(app)
      .put(`/api/v1/purchase-orders/${poId}/approve`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(doubleApprove.status).toBe(409);

    const postApproveEdit = await request(app)
      .put(`/api/v1/purchase-orders/${poId}`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ notes: 'Should fail' });
    expect(postApproveEdit.status).toBe(409);

    // 2. Receive 60 units -> leaves 40 outstanding, adds exactly 60 to stock
    const recv60 = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        idempotencyKey: 'po-rcpt-60-a',
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 60 }]
      });

    expect(recv60.status).toBe(201);
    expect(recv60.body.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');
    expect(recv60.body.purchaseOrder.items[0].orderedQuantity).toBe(100);
    expect(recv60.body.purchaseOrder.items[0].receivedQuantity).toBe(60);
    expect(recv60.body.purchaseOrder.items[0].outstandingQuantity).toBe(40);
    expect(recv60.body.purchaseOrder.summary.totalReceived).toBe(60);
    expect(recv60.body.purchaseOrder.summary.totalOutstanding).toBe(40);

    const stockAfter60 = await Stock.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(stockAfter60.quantity).toBe(60);

    const layerAfter60 = await StockLayer.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(layerAfter60.originalQuantity).toBe(60);
    expect(layerAfter60.remainingQuantity).toBe(60);
    expect(layerAfter60.unitCost).toBe(50);

    // 3. Repeated confirmation with same idempotencyKey must NOT add stock again
    const repeatIdemp = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        idempotencyKey: 'po-rcpt-60-a',
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 60 }]
      });
    expect(repeatIdemp.status).toBe(409);

    const stockStill60 = await Stock.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(stockStill60.quantity).toBe(60);

    // Over-receiving 41 units (> 40 outstanding) must fail cleanly
    const overReceive = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 41 }]
      });
    expect(overReceive.status).toBe(409);

    // 4. Create PO-linked draft Operation for 10 units and fire two concurrent validate requests
    const draftOpRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        type: 'RECEIPT',
        destinationWarehouse: whA1._id,
        purchaseOrder: poId,
        items: [{ product: prodA._id, purchaseOrderItemId: poLineId, quantity: 10 }]
      });
    expect(draftOpRes.status).toBe(201);
    const draftOpId = draftOpRes.body._id;

    const [valA, valB] = await Promise.all([
      request(app).post(`/api/v1/inventory/operations/${draftOpId}/validate`).set(authHeaders(tokenAdminA, companyA._id)).send(),
      request(app).post(`/api/v1/inventory/operations/${draftOpId}/validate`).set(authHeaders(tokenAdminA, companyA._id)).send()
    ]);

    expect([valA.status, valB.status].sort((a, b) => a - b)).toEqual([200, 400]);

    const stockAfter70 = await Stock.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(stockAfter70.quantity).toBe(70);

    const poAfter70 = await PurchaseOrder.findById(poId).lean();
    expect(poAfter70.items[0].receivedQuantity).toBe(70);
    expect(poAfter70.status).toBe('PARTIALLY_RECEIVED');

    // 5. Receive remaining 30 units -> COMPLETED
    const recv30 = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 30 }]
      });
    expect(recv30.status).toBe(201);
    expect(recv30.body.purchaseOrder.status).toBe('COMPLETED');
    expect(recv30.body.purchaseOrder.items[0].receivedQuantity).toBe(100);
    expect(recv30.body.purchaseOrder.items[0].outstandingQuantity).toBe(0);

    const finalStock = await Stock.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(finalStock.quantity).toBe(100);

    // Completed PO rejects further receives or cancellation
    const cancelCompleted = await request(app)
      .put(`/api/v1/purchase-orders/${poId}/cancel`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(cancelCompleted.status).toBe(409);

    const recvCompleted = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 1 }] });
    expect(recvCompleted.status).toBe(409);

    // 6. Verify StockLedger link & PO detail endpoint
    const poDetail = await request(app)
      .get(`/api/v1/purchase-orders/${poId}`)
      .set(authHeaders(tokenAdminA, companyA._id));
    expect(poDetail.status).toBe(200);
    expect(poDetail.body.ledgerEntries).toHaveLength(3);
    expect(poDetail.body.ledgerEntries.map((e) => e.quantityChange).sort((a, b) => a - b)).toEqual([10, 30, 60]);

    const ledgerRes = await request(app)
      .get('/api/v1/inventory/ledger')
      .set(authHeaders(tokenAdminA, companyA._id));
    expect(ledgerRes.status).toBe(200);
    const linkedLedgerRows = ledgerRes.body.filter((row) => String(row.purchaseOrder?._id) === String(poId));
    expect(linkedLedgerRows).toHaveLength(3);
    expect(linkedLedgerRows.every((row) => row.purchaseOrder.poNumber === createPo.body.poNumber)).toBe(true);
    expect(linkedLedgerRows.every((row) => String(row.purchaseOrderItemId) === String(poLineId))).toBe(true);
  });

  it('supports receiving 60 of 100 units and cancelling the remaining 40 without losing received stock', async () => {
    const supRes = await request(app)
      .post('/api/v1/suppliers')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ name: 'Midway Components', code: 'MID-1' });

    const createPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supRes.body._id,
        destinationWarehouse: whA1._id,
        items: [{ product: prodA._id, orderedQuantity: 100, unitCost: 55 }]
      });
    const poId = createPo.body._id;
    const poLineId = createPo.body.items[0]._id;

    await request(app)
      .put(`/api/v1/purchase-orders/${poId}/approve`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();

    const recv60 = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 60 }]
      });
    expect(recv60.status).toBe(201);
    expect(recv60.body.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');
    expect(recv60.body.purchaseOrder.summary.totalOutstanding).toBe(40);

    // Cancel remaining 40 units
    const cancelRes = await request(app)
      .put(`/api/v1/purchase-orders/${poId}/cancel`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ reason: 'Supplier discontinued batch' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe('CANCELLED');
    expect(cancelRes.body.items[0].orderedQuantity).toBe(100);
    expect(cancelRes.body.items[0].receivedQuantity).toBe(60);
    expect(cancelRes.body.items[0].cancelledQuantity).toBe(40);
    expect(cancelRes.body.items[0].outstandingQuantity).toBe(0);
    expect(cancelRes.body.summary.totalOutstanding).toBe(0);
    expect(cancelRes.body.cancelReason).toBe('Supplier discontinued batch');

    // Stock remains 60 on hand
    const stock = await Stock.findOne({ company: companyA._id, product: prodA._id, warehouse: whA1._id }).lean();
    expect(stock.quantity).toBe(60);

    // Cancelled PO rejects further receipts or re-cancellation
    const postCancelRecv = await request(app)
      .post(`/api/v1/purchase-orders/${poId}/receive`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({ items: [{ purchaseOrderItemId: poLineId, product: prodA._id, quantity: 10 }] });
    expect(postCancelRecv.status).toBe(409);

    const doubleCancel = await request(app)
      .put(`/api/v1/purchase-orders/${poId}/cancel`)
      .set(authHeaders(tokenAdminA, companyA._id))
      .send();
    expect(doubleCancel.status).toBe(409);
  });

  it('enforces company isolation and warehouse-level access control on Purchase Orders', async () => {
    const supA = await Supplier.create({ company: companyA._id, owner: adminA._id, name: 'Supplier A', code: 'SA-1' });
    const supB = await Supplier.create({ company: companyB._id, owner: adminB._id, name: 'Supplier B', code: 'SB-1' });

    // Cross-company supplier rejected (404 not found in active company)
    const badSupplierPo = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supB._id,
        destinationWarehouse: whA1._id,
        items: [{ product: prodA._id, orderedQuantity: 10, unitCost: 50 }]
      });
    expect(badSupplierPo.status).toBe(404);

    // Create two POs in Company A: one for whA1 (restrictedWorkerA has NO access), one for whA2 (restrictedWorkerA HAS access)
    const poWh1 = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supA._id,
        destinationWarehouse: whA1._id,
        items: [{ product: prodA._id, orderedQuantity: 20, unitCost: 50 }]
      });
    const poWh2 = await request(app)
      .post('/api/v1/purchase-orders')
      .set(authHeaders(tokenAdminA, companyA._id))
      .send({
        supplier: supA._id,
        destinationWarehouse: whA2._id,
        items: [{ product: prodA._id, orderedQuantity: 15, unitCost: 50 }]
      });

    await request(app).put(`/api/v1/purchase-orders/${poWh1.body._id}/approve`).set(authHeaders(tokenAdminA, companyA._id)).send();
    await request(app).put(`/api/v1/purchase-orders/${poWh2.body._id}/approve`).set(authHeaders(tokenAdminA, companyA._id)).send();

    // Restricted worker only sees whA2 PO
    const workerList = await request(app)
      .get('/api/v1/purchase-orders')
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(workerList.status).toBe(200);
    expect(workerList.body).toHaveLength(1);
    expect(workerList.body[0]._id).toBe(String(poWh2.body._id));

    // Restricted worker gets 403 on whA1 PO read and receive
    const forbiddenGet = await request(app)
      .get(`/api/v1/purchase-orders/${poWh1.body._id}`)
      .set(authHeaders(tokenRestrictedA, companyA._id));
    expect(forbiddenGet.status).toBe(403);

    const forbiddenRecv = await request(app)
      .post(`/api/v1/purchase-orders/${poWh1.body._id}/receive`)
      .set(authHeaders(tokenRestrictedA, companyA._id))
      .send({ items: [{ product: prodA._id, quantity: 5 }] });
    expect(forbiddenRecv.status).toBe(403);

    // Restricted worker can receive on whA2 PO
    const allowedRecv = await request(app)
      .post(`/api/v1/purchase-orders/${poWh2.body._id}/receive`)
      .set(authHeaders(tokenRestrictedA, companyA._id))
      .send({ items: [{ product: prodA._id, quantity: 15 }] });
    expect(allowedRecv.status).toBe(201);
    expect(allowedRecv.body.purchaseOrder.status).toBe('COMPLETED');

    // Company B gets 404 on Company A PO
    const crossCompanyGet = await request(app)
      .get(`/api/v1/purchase-orders/${poWh1.body._id}`)
      .set(authHeaders(tokenAdminB, companyB._id));
    expect(crossCompanyGet.status).toBe(404);
  });
});
