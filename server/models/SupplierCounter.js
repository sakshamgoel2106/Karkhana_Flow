const mongoose = require('mongoose');

const supplierCounterSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, unique: true },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

module.exports = mongoose.model('SupplierCounter', supplierCounterSchema);
