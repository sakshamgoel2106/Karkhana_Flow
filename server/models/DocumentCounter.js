const mongoose = require('mongoose');

const documentCounterSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  docType: {
    type: String,
    enum: ['INVOICE', 'RECEIPT', 'DELIVERY'],
    required: true,
  },
  periodKey: { type: String, required: true, trim: true },
  seq: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

documentCounterSchema.index({ company: 1, docType: 1, periodKey: 1 }, { unique: true });

module.exports = mongoose.model('DocumentCounter', documentCounterSchema);
