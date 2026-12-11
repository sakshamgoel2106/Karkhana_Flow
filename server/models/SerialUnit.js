const mongoose = require('mongoose');

const serialHistorySchema = new mongoose.Schema({
  operation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  operationType: {
    type: String,
    enum: [
      'RECEIPT',
      'DELIVERY',
      'TRANSFER',
      'ADJUSTMENT',
      'RETURN',
      'PRODUCTION_CONSUME',
      'PRODUCTION_WASTAGE',
      'PRODUCTION_OUTPUT',
      'SERVICE_ISSUE',
      'SERVICE_USAGE',
      'SERVICE_RETURN',
    ],
    required: true,
  },
  action: {
    type: String,
    enum: [
      'RECEIVED',
      'TRANSFERRED',
      'DELIVERED',
      'RETURNED_SELLABLE',
      'RETURNED_INSPECTION',
      'CONSUMED_IN_PRODUCTION',
      'SCRAPPED_IN_PRODUCTION',
      'PRODUCED',
      'ISSUED_TO_TECHNICIAN',
      'USED_IN_SERVICE',
      'RETURNED_FROM_SERVICE',
    ],
    required: true,
  },
  fromWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
  toWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
  disposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: null },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  note: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now },
}, { _id: false });

const serialUnitSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  serialNumber: { type: String, required: true, trim: true },
  serialNumberNormalized: { type: String, required: true, trim: true, uppercase: true },
  status: {
    type: String,
    enum: ['IN_STOCK', 'DELIVERED', 'IN_INSPECTION', 'ISSUED', 'CONSUMED'],
    default: 'IN_STOCK',
  },
  currentWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
  unitCost: { type: Number, default: 0 },
  receivedAt: { type: Date, default: Date.now },
  lastOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  lastDeliveryOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  issuedToServiceJob: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceJob', default: null },
  consumedByProductionRun: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionRun', default: null },
  history: [serialHistorySchema],
}, { timestamps: true });

serialUnitSchema.index({ company: 1, serialNumberNormalized: 1 }, { unique: true });
serialUnitSchema.index({ company: 1, product: 1, currentWarehouse: 1, status: 1 });

serialUnitSchema.pre('validate', function () {
  if (this.serialNumber) {
    this.serialNumber = this.serialNumber.trim();
    this.serialNumberNormalized = this.serialNumber.toUpperCase();
  }
});

module.exports = mongoose.model('SerialUnit', serialUnitSchema);
