const mongoose = require('mongoose');

const supplierSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: [true, 'Supplier name is required'], trim: true },
  code: { type: String, trim: true, uppercase: true, default: '' },
  contactPerson: { type: String, trim: true, default: '' },
  email: { type: String, trim: true, default: '' },
  phone: { type: String, trim: true, default: '' },
  gstin: { type: String, trim: true, uppercase: true, default: '' },
  address: { type: String, trim: true, default: '' },
  paymentTermsDays: { type: Number, default: 30, min: 0 },
  notes: { type: String, trim: true, default: '' },
  status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
}, { timestamps: true });

supplierSchema.index({ company: 1, name: 1 });
supplierSchema.index(
  { company: 1, code: 1 },
  { unique: true, partialFilterExpression: { code: { $type: 'string', $gt: '' } } }
);

module.exports = mongoose.model('Supplier', supplierSchema);
