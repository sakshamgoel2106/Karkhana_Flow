const mongoose = require('mongoose');
const { TRACKING_MODE_CODES } = require('../config/industryPresets');

const productSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  sku: { type: String, required: true },
  barcode: { type: String, trim: true, default: '' },
  hsnCode: { type: String, trim: true, uppercase: true, default: '' },
  description: { type: String },
  category: { type: String },
  prices: [{
    currency: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 }
  }],
  costPrice: { type: Number, default: 0 },
  leadTimeDays: { type: Number, default: 4 },
  safetyStockDays: { type: Number, default: 3 },
  minOrderQuantity: { type: Number, default: 1 },
  unitOfMeasure: { type: String, default: 'Units' },
  reorderLevel: { type: Number, default: 0 },
  trackingMode: {
    type: String,
    enum: TRACKING_MODE_CODES,
    default: 'QUANTITY',
  },
  parentProduct: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    default: null,
  },
  variantAttributes: [{
    name: { type: String, required: true, trim: true },
    value: { type: String, required: true, trim: true },
    _id: false,
  }],
  status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
}, { timestamps: true });

productSchema.index({ company: 1, sku: 1 }, { unique: true });
productSchema.index({ company: 1, barcode: 1 });
productSchema.index({ company: 1, parentProduct: 1 });

module.exports = mongoose.model('Product', productSchema);
