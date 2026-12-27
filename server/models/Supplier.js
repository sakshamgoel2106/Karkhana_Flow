const mongoose = require('mongoose');
const {
  PAYMENT_TERM_TYPES,
  PAYMENT_METHODS,
  SUPPLIER_STATUSES,
} = require('../utils/supplierAddress');

const supplierAddressDetailsSchema = new mongoose.Schema({
  country: { type: String, trim: true, default: 'India' },
  state: { type: String, trim: true, default: '' },
  city: { type: String, trim: true, default: '' },
  postalCode: { type: String, trim: true, default: '' },
  addressLine1: { type: String, trim: true, default: '' },
  addressLine2: { type: String, trim: true, default: '' },
}, { _id: false });

const supplierSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: [true, 'Supplier name is required'], trim: true },
  code: { type: String, trim: true, uppercase: true, default: '' },
  contactPerson: { type: String, trim: true, default: '' },
  email: { type: String, trim: true, lowercase: true, default: '' },
  phone: { type: String, trim: true, default: '' },
  gstin: { type: String, trim: true, uppercase: true, default: '' },
  address: { type: String, trim: true, default: '' },
  addressDetails: {
    type: supplierAddressDetailsSchema,
    default: () => ({ country: 'India' }),
  },
  leadTimeDays: { type: Number, min: 0, default: null },
  paymentTermsType: {
    type: String,
    enum: PAYMENT_TERM_TYPES,
    default: 'NET',
  },
  paymentTermsDays: { type: Number, default: 30, min: 0 },
  preferredPaymentMethod: {
    type: String,
    enum: [...PAYMENT_METHODS, ''],
    default: '',
  },
  notes: { type: String, trim: true, default: '' },
  status: {
    type: String,
    enum: SUPPLIER_STATUSES,
    default: 'ACTIVE',
  },
  archivedAt: { type: Date, default: null },
  archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

supplierSchema.index({ company: 1, name: 1 });
supplierSchema.index({ company: 1, status: 1 });
supplierSchema.index({ company: 1, gstin: 1 });
supplierSchema.index(
  { company: 1, code: 1 },
  { unique: true, partialFilterExpression: { code: { $type: 'string', $gt: '' } } }
);

module.exports = mongoose.model('Supplier', supplierSchema);
