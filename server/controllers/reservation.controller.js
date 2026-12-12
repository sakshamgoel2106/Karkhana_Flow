const asyncHandler = require('express-async-handler');
const Reservation = require('../models/Reservation');
const Stock = require('../models/Stock');
const Operation = require('../models/Operation');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const { validateOperation, runWithTransaction } = require('../services/inventory.service');
const { assertWarehouseAccess, applyWarehouseFilter } = require('../middleware/auth.middleware');

// @desc    Create a reservation
// @route   POST /api/v1/reservations
// @access  Private
const createReservation = asyncHandler(async (req, res) => {
  const { product, warehouse, quantity, orderReference } = req.body;
  const userId = req.user._id;
  const companyId = req.company._id;

  assertWarehouseAccess(req, warehouse);

  const [prod, wh] = await Promise.all([
    Product.findOne({ _id: product, company: companyId }).select('_id'),
    Warehouse.findOne({ _id: warehouse, company: companyId }).select('_id')
  ]);
  if (!prod || !wh) {
    res.status(404);
    throw new Error('Product or warehouse not found in active company');
  }

  try {
    const savedReservation = await runWithTransaction(async (session) => {
      const stock = await Stock.findOne({ company: companyId, product, warehouse }).session(session);
      if (!stock) throw new Error('Stock record not found for this product and warehouse');

      const availableStock = stock.quantity - (stock.reservedQuantity || 0);
      if (availableStock < quantity) throw new Error('Insufficient available stock to reserve');

      stock.reservedQuantity = (stock.reservedQuantity || 0) + quantity;
      await stock.save({ session });

      const reservation = new Reservation({
        product,
        warehouse,
        quantity,
        orderReference,
        user: userId,
        company: companyId,
        owner: userId,
        status: 'ACTIVE'
      });
      return await reservation.save({ session });
    });

    res.status(201).json(savedReservation);
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }
});

// @desc    Get all reservations
// @route   GET /api/v1/reservations
// @access  Private
const getReservations = asyncHandler(async (req, res) => {
  const query = {};
  if (req.company) query.company = req.company._id;

  const warehouseFilter = applyWarehouseFilter(req, req.query.warehouse || null, false);
  if (warehouseFilter !== undefined) {
    query.warehouse = warehouseFilter;
  }

  const reservations = await Reservation.find(query)
    .populate('product', 'name sku')
    .populate('warehouse', 'name code')
    .populate('user', 'name email')
    .sort({ createdAt: -1 });
  res.json(reservations);
});

// @desc    Cancel a reservation
// @route   PUT /api/v1/reservations/:id/cancel
// @access  Private
const cancelReservation = asyncHandler(async (req, res) => {
  const companyId = req.company._id;

  try {
    const reservation = await runWithTransaction(async (session) => {
      const existing = await Reservation.findOne({ _id: req.params.id, company: companyId }).session(session);
      if (!existing) {
        const err = new Error('Reservation not found');
        err.statusCode = 404;
        throw err;
      }
      assertWarehouseAccess(req, existing.warehouse);

      const claimed = await Reservation.findOneAndUpdate(
        { _id: req.params.id, company: companyId, status: 'ACTIVE' },
        { $set: { status: 'CANCELLED' } },
        { new: true, session }
      );
      if (!claimed) {
        throw new Error(`Cannot cancel a reservation that is ${existing.status}`);
      }

      const stock = await Stock.findOne({
        company: companyId,
        product: claimed.product,
        warehouse: claimed.warehouse
      }).session(session);
      if (stock) {
        stock.reservedQuantity = Math.max(0, (stock.reservedQuantity || 0) - claimed.quantity);
        await stock.save({ session });
      }

      return claimed;
    });

    res.json({ message: 'Reservation cancelled successfully', reservation });
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }
});

// @desc    Fulfill a reservation (releases reservation and posts delivery in one transaction)
// @route   PUT /api/v1/reservations/:id/fulfill
// @access  Private
const fulfillReservation = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const userRole = req.membership ? req.membership.role : (req.user ? req.user.role : null);
  const companyId = req.company._id;

  try {
    const { reservation, operation } = await runWithTransaction(async (session) => {
      const existing = await Reservation.findOne({ _id: req.params.id, company: companyId }).session(session);
      if (!existing) {
        const err = new Error('Reservation not found');
        err.statusCode = 404;
        throw err;
      }
      assertWarehouseAccess(req, existing.warehouse);

      // Atomically claim the ACTIVE reservation to prevent concurrent double-fulfilment
      const claimed = await Reservation.findOneAndUpdate(
        { _id: req.params.id, company: companyId, status: 'ACTIVE' },
        { $set: { status: 'FULFILLED' } },
        { new: true, session }
      );
      if (!claimed) {
        throw new Error(`Cannot fulfill a reservation that is ${existing.status}`);
      }

      const stock = await Stock.findOne({
        company: companyId,
        product: claimed.product,
        warehouse: claimed.warehouse
      }).session(session);

      if (!stock) {
        throw new Error('Stock record not found for reservation fulfillment');
      }
      if ((stock.reservedQuantity || 0) < claimed.quantity) {
        throw new Error('Reserved stock balance is inconsistent with reservation quantity');
      }

      stock.reservedQuantity = stock.reservedQuantity - claimed.quantity;
      await stock.save({ session });

      const op = new Operation({
        type: 'DELIVERY',
        sourceWarehouse: claimed.warehouse,
        items: [{
          product: claimed.product,
          quantity: claimed.quantity
        }],
        createdBy: userId,
        company: companyId,
        owner: userId,
        status: 'DRAFT',
        approvalStatus: 'NOT_REQUIRED'
      });
      await op.save({ session });

      // Validate and post the delivery within the exact same transaction session
      const validatedOp = await validateOperation(op._id, userId, userRole, { session });

      return { reservation: claimed, operation: validatedOp };
    });

    res.json({ message: 'Reservation fulfilled successfully', reservation, operation });
  } catch (err) {
    if (!err.statusCode && err.name !== 'AppError') err.statusCode = 400;
    throw err;
  }
});

module.exports = {
  createReservation,
  getReservations,
  cancelReservation,
  fulfillReservation
};
