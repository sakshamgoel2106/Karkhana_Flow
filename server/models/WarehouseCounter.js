const mongoose = require('mongoose');

const warehouseCounterSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  scopeKey: { type: String, required: true, trim: true, uppercase: true },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

warehouseCounterSchema.index({ company: 1, scopeKey: 1 }, { unique: true });

module.exports = mongoose.model('WarehouseCounter', warehouseCounterSchema);
