// LEGACY READ-ONLY COMPATIBILITY MODEL — NO ACTIVE ROUTES
const mongoose = require('mongoose');

const lotAllocationSchema = new mongoose.Schema({
  lotNumber: { type: String, required: true, trim: true },
  expiryDate: { type: Date, default: null },
  quantity: { type: Number, required: true, min: [0.0001, 'Lot quantity must be positive'] },
}, { _id: false });

const productionMaterialSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  plannedQuantity: { type: Number, required: true, min: 0 },
  consumedQuantity: { type: Number, required: true, min: 0 },
  wastageQuantity: { type: Number, default: 0, min: 0 },
  totalDeductedQuantity: { type: Number, default: 0, min: 0 },
  serialNumbers: [{ type: String, trim: true }],
  wastageSerialNumbers: [{ type: String, trim: true }],
  lotAllocations: [lotAllocationSchema],
  wastageLotAllocations: [lotAllocationSchema],
  fifoConsumedCost: { type: Number, default: 0, min: 0 },
}, { _id: true });

const productionRunSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  runNumber: { type: String, required: true, trim: true, uppercase: true },
  bom: { type: mongoose.Schema.Types.ObjectId, ref: 'BillOfMaterial', required: true },
  finishedProduct: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  rawMaterialWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  finishedGoodsWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  status: {
    type: String,
    enum: ['DRAFT', 'COMPLETED', 'CANCELLED'],
    default: 'DRAFT',
  },
  plannedOutputQuantity: { type: Number, required: true, min: [0.0001, 'Planned output must be positive'] },
  actualOutputQuantity: { type: Number, required: true, min: [0.0001, 'Actual output must be positive'] },
  materials: [productionMaterialSchema],
  finishedGoods: {
    unitCost: { type: Number, default: 0, min: 0 },
    totalCost: { type: Number, default: 0, min: 0 },
    serialNumbers: [{ type: String, trim: true }],
    lotNumber: { type: String, trim: true, default: null },
    expiryDate: { type: Date, default: null },
    lotAllocations: [lotAllocationSchema],
  },
  totalMaterialCost: { type: Number, default: 0, min: 0 },
  notes: { type: String, trim: true, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  executedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  completedAt: { type: Date, default: null },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledAt: { type: Date, default: null },
}, { timestamps: true });

productionRunSchema.index({ company: 1, runNumber: 1 }, { unique: true });
productionRunSchema.index({ company: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ProductionRun', productionRunSchema);
