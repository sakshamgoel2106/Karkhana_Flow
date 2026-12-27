// LEGACY READ-ONLY COMPATIBILITY MODEL — NO ACTIVE ROUTES
const mongoose = require('mongoose');

const serviceLotSchema = new mongoose.Schema({
  lotNumber: { type: String, required: true, trim: true },
  expiryDate: { type: Date, default: null },
  quantity: { type: Number, required: true, min: [0.0001, 'Lot quantity must be positive'] },
}, { _id: false });

const servicePartLineSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  issuedQuantity: { type: Number, default: 0, min: 0 },
  usedQuantity: { type: Number, default: 0, min: 0 },
  returnedQuantity: { type: Number, default: 0, min: 0 },
  issuedTotalCost: { type: Number, default: 0, min: 0 },
  issuedSerialNumbers: [{ type: String, trim: true }],
  usedSerialNumbers: [{ type: String, trim: true }],
  returnedSerialNumbers: [{ type: String, trim: true }],
  issuedLotAllocations: [serviceLotSchema],
  returnedLotAllocations: [serviceLotSchema],
}, { _id: true });

const serviceJobSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  jobNumber: { type: String, required: true, trim: true, uppercase: true },
  title: { type: String, required: true, trim: true },
  customerName: { type: String, trim: true, default: '' },
  customerPhone: { type: String, trim: true, default: '' },
  assetInfo: { type: String, trim: true, default: '' },
  warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  technician: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: '' },
  },
  status: {
    type: String,
    enum: ['OPEN', 'PARTS_ISSUED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
    default: 'OPEN',
  },
  parts: [servicePartLineSchema],
  notes: { type: String, trim: true, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  completedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
}, { timestamps: true });

serviceJobSchema.index({ company: 1, jobNumber: 1 }, { unique: true });
serviceJobSchema.index({ company: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ServiceJob', serviceJobSchema);
