const mongoose = require('mongoose');
const { WAREHOUSE_TYPE_CODES } = require('../utils/warehouseAddress');

const warehouseAddressSchema = new mongoose.Schema({
  country: { type: String, trim: true, default: 'India' },
  state: { type: String, trim: true, default: '' },
  city: { type: String, trim: true, default: '' },
  postalCode: { type: String, trim: true, default: '' },
  addressLine1: { type: String, trim: true, default: '' },
  addressLine2: { type: String, trim: true, default: '' },
}, { _id: false });

const warehouseSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', index: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  warehouseType: {
    type: String,
    enum: WAREHOUSE_TYPE_CODES,
    default: 'OTHER',
  },
  manager: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  contactNumber: { type: String, trim: true, default: '' },
  address: {
    type: warehouseAddressSchema,
    default: () => ({ country: 'India' }),
  },
  location: { type: String, trim: true, default: '' },
  transitLeadTimeDays: { type: Number, default: 1, min: 0 },
  transferCostPerUnit: { type: Number, default: 2, min: 0 },
  isActive: { type: Boolean, default: true },
  isArchived: { type: Boolean, default: false },
  archivedAt: { type: Date, default: null },
  archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

warehouseSchema.index({ company: 1, code: 1 }, { unique: true });
warehouseSchema.index({ company: 1, isArchived: 1, isActive: 1 });
warehouseSchema.index({ company: 1, warehouseType: 1 });
warehouseSchema.index({ company: 1, manager: 1 });

module.exports = mongoose.model('Warehouse', warehouseSchema);
