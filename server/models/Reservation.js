// LEGACY READ-ONLY COMPATIBILITY MODEL — NO ACTIVE ROUTES
const mongoose = require('mongoose');

const reservationSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  quantity: { type: Number, required: true, min: [0.0001, 'Quantity must be positive'] },
  fulfilledQuantity: { type: Number, default: 0, min: 0 },
  fulfilledOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  expiresAt: { type: Date, default: null },
  orderReference: { type: String, required: true },
  status: { type: String, enum: ['ACTIVE', 'FULFILLED', 'CANCELLED', 'EXPIRED'], default: 'ACTIVE' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

module.exports = mongoose.model('Reservation', reservationSchema);
