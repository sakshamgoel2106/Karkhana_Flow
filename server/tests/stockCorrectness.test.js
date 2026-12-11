const mongoose = require('mongoose');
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
const Operation = require('../models/Operation');
const Reservation = require('../models/Reservation');
const Audit = require('../models/Audit');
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

describe('Stock Correctness, ATP Enforcement, Concurrency & Transaction Atomicity', () => {
  let admin, manager, tokenAdmin, tokenManager;
  let company, whA, whB, prod1, prod2;

  beforeEach(async () => {
    admin = await User.create({ name: 'Admin', email: 'admin@kf.com', password: 'Password123!', role: 'ADMIN' });
    manager = await User.create({ name: 'Manager', email: 'manager@kf.com', password: 'Password123!', role: 'MANAGER' });
    tokenAdmin = generateToken(admin._id);
    tokenManager = generateToken(manager._id);

    company = await Company.create({ name: 'Correctness Corp', code: 'CORR1', createdBy: admin._id });
    await Membership.create({ userId: admin._id, companyId: company._id, role: 'COMPANY_ADMIN', status: 'ACTIVE' });
    await Membership.create({ userId: manager._id, companyId: company._id, role: 'MANAGER', status: 'ACTIVE' });

    whA = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Warehouse A', code: 'WH-A' });
    whB = await Warehouse.create({ company: company._id, owner: admin._id, name: 'Warehouse B', code: 'WH-B' });

    prod1 = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Precision Valve',
      sku: 'VAL-001',
      prices: [{ currency: 'INR', amount: 500 }],
      costPrice: 300
    });

    prod2 = await Product.create({
      company: company._id,
      owner: admin._id,
      name: 'Industrial Gasket',
      sku: 'GAS-002',
      prices: [{ currency: 'INR', amount: 200 }],
      costPrice: 120
    });
  });

  const receiveStock = async (productId, warehouseId, quantity, unitCost = 300) => {
    const createRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'RECEIPT',
        destinationWarehouse: warehouseId,
        items: [{ product: productId, quantity, unitCost }]
      });
    expect(createRes.status).toBe(201);

    const valRes = await request(app)
      .post(`/api/v1/inventory/operations/${createRes.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(valRes.status).toBe(200);
  };

  it('1 & 2. Enforces available stock (on-hand minus reserved) for delivery/transfer and fulfills reservation to 0/0', async () => {
    await receiveStock(prod1._id, whA._id, 10, 300);

    // Reserve 8 units (10 on hand, 8 reserved => 2 available)
    const reserveRes = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        product: prod1._id,
        warehouse: whA._id,
        quantity: 8,
        orderReference: 'PO-1001'
      });
    expect(reserveRes.status).toBe(201);
    const reservationId = reserveRes.body._id;

    // Ordinary delivery of 3 MUST FAIL (only 2 available)
    const delFailOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 3 }]
      });
    const delFailVal = await request(app)
      .post(`/api/v1/inventory/operations/${delFailOp.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(delFailVal.status).toBe(400);
    expect(delFailVal.body.message).toMatch(/Insufficient available stock/i);

    // Outgoing transfer of 3 MUST ALSO FAIL (only 2 available)
    const trFailOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'TRANSFER',
        sourceWarehouse: whA._id,
        destinationWarehouse: whB._id,
        items: [{ product: prod1._id, quantity: 3 }]
      });
    const trFailVal = await request(app)
      .post(`/api/v1/inventory/operations/${trFailOp.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(trFailVal.status).toBe(400);
    expect(trFailVal.body.message).toMatch(/Insufficient available stock/i);
    expect(await Stock.findOne({ product: prod1._id, warehouse: whB._id })).toBeNull();

    // Ordinary delivery of 2 SUCCEEDS (leaves 8 on hand, 8 reserved)
    const delOkOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 2 }]
      });
    const delOkVal = await request(app)
      .post(`/api/v1/inventory/operations/${delOkOp.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(delOkVal.status).toBe(200);

    let stockAfterDel = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(stockAfterDel.quantity).toBe(8);
    expect(stockAfterDel.reservedQuantity).toBe(8);

    // Fulfilling the 8 reserved units leaves 0 on hand and 0 reserved
    const fulfillRes = await request(app)
      .put(`/api/v1/reservations/${reservationId}/fulfill`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(fulfillRes.status).toBe(200);
    expect(fulfillRes.body.reservation.status).toBe('FULFILLED');
    expect(fulfillRes.body.operation.status).toBe('VALIDATED');

    const finalStock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(finalStock.quantity).toBe(0);
    expect(finalStock.reservedQuantity).toBe(0);

    const layers = await StockLayer.find({ product: prod1._id, warehouse: whA._id });
    expect(layers.reduce((sum, l) => sum + l.remainingQuantity, 0)).toBe(0);
  });

  it('3. Rolls back entire two-item delivery when second item fails (stock, FIFO layers, ledger, and operation status unchanged)', async () => {
    await receiveStock(prod1._id, whA._id, 10, 300);
    await receiveStock(prod2._id, whA._id, 2, 120);

    const ledgerCountBefore = await StockLedger.countDocuments({ company: company._id });

    // Item 1 asks for 5 (valid), Item 2 asks for 5 (only 2 on hand -> fails)
    const opRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [
          { product: prod1._id, quantity: 5 },
          { product: prod2._id, quantity: 5 }
        ]
      });
    expect(opRes.status).toBe(201);

    const valRes = await request(app)
      .post(`/api/v1/inventory/operations/${opRes.body._id}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(valRes.status).toBe(400);

    const stock1 = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    const stock2 = await Stock.findOne({ product: prod2._id, warehouse: whA._id });
    expect(stock1.quantity).toBe(10);
    expect(stock2.quantity).toBe(2);

    const layer1 = await StockLayer.findOne({ product: prod1._id, warehouse: whA._id });
    const layer2 = await StockLayer.findOne({ product: prod2._id, warehouse: whA._id });
    expect(layer1.remainingQuantity).toBe(10);
    expect(layer2.remainingQuantity).toBe(2);

    const ledgerCountAfter = await StockLedger.countDocuments({ company: company._id });
    expect(ledgerCountAfter).toBe(ledgerCountBefore);

    const opAfter = await Operation.findById(opRes.body._id);
    expect(opAfter.status).toBe('DRAFT');
  });

  it('4. Concurrent and duplicate confirmations never post the same movement twice', async () => {
    await receiveStock(prod1._id, whA._id, 50, 300);

    const opRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 10 }]
      });
    const opId = opRes.body._id;

    // Two concurrent validation confirmations
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/v1/inventory/operations/${opId}/validate`).set('Authorization', `Bearer ${tokenAdmin}`),
      request(app).post(`/api/v1/inventory/operations/${opId}/validate`).set('Authorization', `Bearer ${tokenAdmin}`)
    ]);

    const statuses = [r1.status, r2.status];
    expect(statuses.filter(s => s === 200).length).toBe(1);
    expect(statuses.filter(s => s !== 200).length).toBe(1);

    // Sequential retry also rejected
    const retryRes = await request(app)
      .post(`/api/v1/inventory/operations/${opId}/validate`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(retryRes.status).toBe(400);

    const stock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(stock.quantity).toBe(40);

    const deliveryLedgers = await StockLedger.find({ operation: opId });
    expect(deliveryLedgers.length).toBe(1);
    expect(deliveryLedgers[0].quantityChange).toBe(-10);

    // Concurrent reservation fulfilment also posts only once
    const resCreate = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ product: prod1._id, warehouse: whA._id, quantity: 15, orderReference: 'ORD-CONC' });
    expect(resCreate.status).toBe(201);

    const [f1, f2] = await Promise.all([
      request(app).put(`/api/v1/reservations/${resCreate.body._id}/fulfill`).set('Authorization', `Bearer ${tokenAdmin}`),
      request(app).put(`/api/v1/reservations/${resCreate.body._id}/fulfill`).set('Authorization', `Bearer ${tokenAdmin}`)
    ]);
    expect([f1.status, f2.status].filter(s => s === 200).length).toBe(1);

    const finalStock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(finalStock.quantity).toBe(25);
    expect(finalStock.reservedQuantity).toBe(0);
  });

  it('5a. Failed invoice dispatch rolls back delivery, stock, FIFO layers, and ledger with no misleading invoice', async () => {
    await receiveStock(prod1._id, whA._id, 10, 300);

    // Simulate Invoice save failure AFTER delivery validation runs inside the shared transaction
    jest.spyOn(Invoice.prototype, 'save').mockRejectedValueOnce(new Error('Simulated invoice write failure'));

    const invRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        customer: { name: 'Rollback Client' },
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 4, unitPrice: 500 }],
        deductStock: true
      });
    expect(invRes.status).toBe(400);

    expect(await Invoice.countDocuments({ company: company._id })).toBe(0);
    expect(await Operation.countDocuments({ company: company._id, type: 'DELIVERY' })).toBe(0);

    const stock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(stock.quantity).toBe(10);

    const layer = await StockLayer.findOne({ product: prod1._id, warehouse: whA._id });
    expect(layer.remainingQuantity).toBe(10);

    // Also test createInvoiceFromDelivery rollback on a DRAFT delivery
    const draftOp = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 4 }]
      });

    jest.spyOn(Invoice.prototype, 'save').mockRejectedValueOnce(new Error('Simulated invoice failure'));
    const billRes = await request(app)
      .post(`/api/v1/invoices/from-delivery/${draftOp.body._id}`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ dispatchGoods: true, customer: { name: 'Client Two' } });
    expect(billRes.status).toBe(400);

    const opAfter = await Operation.findById(draftOp.body._id);
    expect(opAfter.status).toBe('DRAFT');
    expect(opAfter.invoice).toBeUndefined();
    expect((await Stock.findOne({ product: prod1._id, warehouse: whA._id })).quantity).toBe(10);
  });

  it('5b. Failed audit adjustment rolls back audit approval so audit never stays APPROVED without stock correction', async () => {
    await receiveStock(prod1._id, whA._id, 10, 300);

    const audit = await Audit.create({
      company: company._id,
      owner: admin._id,
      warehouse: whA._id,
      status: 'PENDING_REVIEW',
      items: [{
        product: prod1._id,
        countedQuantity: 6,
        systemQuantitySnapshot: 10,
        variance: -4
      }],
      countedBy: admin._id
    });

    // Fail inside validateOperation (when writing StockLedger) after Audit.APPROVED was staged in transaction
    jest.spyOn(StockLedger.prototype, 'save').mockRejectedValueOnce(new Error('Simulated ledger failure'));

    const approveRes = await request(app)
      .post(`/api/v1/audits/${audit._id}/approve`)
      .set('Authorization', `Bearer ${tokenManager}`)
      .send({ reasons: { [audit.items[0]._id]: { reason: 'Damage' } } });
    expect(approveRes.status).toBe(400);

    const auditAfter = await Audit.findById(audit._id);
    expect(auditAfter.status).toBe('PENDING_REVIEW');
    expect(auditAfter.operationRef).toBeUndefined();

    const stock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
    expect(stock.quantity).toBe(10);

    const layer = await StockLayer.findOne({ product: prod1._id, warehouse: whA._id });
    expect(layer.remainingQuantity).toBe(10);

    expect(await Operation.countDocuments({ company: company._id, type: 'ADJUSTMENT' })).toBe(0);
  });

  it('6. Fails before changing any records when MongoDB cannot provide transactions', async () => {
    await receiveStock(prod1._id, whA._id, 10, 300);

    const opRes = await request(app)
      .post('/api/v1/inventory/operations')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        type: 'DELIVERY',
        sourceWarehouse: whA._id,
        items: [{ product: prod1._id, quantity: 3 }]
      });

    // Simulate standalone MongoDB topology (no replica set)
    const origType = mongoose.connection.client.topology.description.type;
    const origReplicaSetOpt = mongoose.connection.client.s.options.replicaSet;
    mongoose.connection.client.topology.description.type = 'Single';
    delete mongoose.connection.client.s.options.replicaSet;

    try {
      const valRes = await request(app)
        .post(`/api/v1/inventory/operations/${opRes.body._id}/validate`)
        .set('Authorization', `Bearer ${tokenAdmin}`);

      expect(valRes.status).toBe(503);
      expect(valRes.body.message).toMatch(/replica set transactions are required/i);

      const stock = await Stock.findOne({ product: prod1._id, warehouse: whA._id });
      expect(stock.quantity).toBe(10);
      expect((await Operation.findById(opRes.body._id)).status).toBe('DRAFT');
    } finally {
      mongoose.connection.client.topology.description.type = origType;
      mongoose.connection.client.s.options.replicaSet = origReplicaSetOpt;
    }
  });
});
