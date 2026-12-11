const mongoose = require('mongoose');

const bomComponentSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  quantityPerBatch: { type: Number, required: true, min: [0.0001, 'Component quantity must be positive'] },
  expectedWastagePercent: { type: Number, default: 0, min: 0, max: 100 },
  notes: { type: String, trim: true, default: '' },
});

const billOfMaterialSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  finishedProduct: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  outputQuantity: { type: Number, required: true, default: 1, min: [0.0001, 'Output quantity must be positive'] },
  components: {
    type: [bomComponentSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'A bill of materials requires at least one component',
    },
  },
  status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
  notes: { type: String, trim: true, default: '' },
}, { timestamps: true });

billOfMaterialSchema.index({ company: 1, code: 1 }, { unique: true });
billOfMaterialSchema.index({ company: 1, finishedProduct: 1, status: 1 });

module.exports = mongoose.model('BillOfMaterial', billOfMaterialSchema);
