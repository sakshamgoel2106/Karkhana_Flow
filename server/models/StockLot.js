const mongoose = require('mongoose');

const lotHistorySchema = new mongoose.Schema({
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
      'SERVICE_RETURN',
    ],
    required: true,
  },
  action: {
    type: String,
    enum: [
      'RECEIVED',
      'TRANSFERRED_OUT',
      'TRANSFERRED_IN',
      'DELIVERED',
      'RETURNED_SELLABLE',
      'RETURNED_INSPECTION',
      'CONSUMED_IN_PRODUCTION',
      'SCRAPPED_IN_PRODUCTION',
      'PRODUCED',
      'ISSUED_TO_TECHNICIAN',
      'RETURNED_FROM_SERVICE',
    ],
    required: true,
  },
  quantity: { type: Number, required: true },
  fromWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
  toWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
  disposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: null },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  note: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now },
}, { _id: false });

const stockLotSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  lotNumber: { type: String, required: true, trim: true },
  lotNumberNormalized: { type: String, required: true, trim: true, uppercase: true },
  expiryDate: { type: Date, default: null },
  quantity: { type: Number, required: true, default: 0, min: 0 },
  inspectionQuantity: { type: Number, required: true, default: 0, min: 0 },
  receivedAt: { type: Date, default: Date.now },
  lastOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  history: [lotHistorySchema],
}, { timestamps: true });

stockLotSchema.index(
  { company: 1, product: 1, warehouse: 1, lotNumberNormalized: 1 },
  { unique: true }
);
stockLotSchema.index({ company: 1, product: 1, warehouse: 1, expiryDate: 1, receivedAt: 1 });

stockLotSchema.pre('validate', function () {
  if (this.lotNumber) {
    this.lotNumber = this.lotNumber.trim();
    this.lotNumberNormalized = this.lotNumber.toUpperCase();
  }
});

module.exports = mongoose.model('StockLot', stockLotSchema);
