const mongoose = require('mongoose');

const stockLedgerSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  operation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation' },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
  purchaseOrderItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
  productionRun: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionRun', default: null },
  serviceJob: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceJob', default: null },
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
  },
  notes: { type: String, trim: true, default: '' },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  warehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  quantityChange: { type: Number, required: true },
  previousQuantity: { type: Number, required: true },
  newQuantity: { type: Number, required: true },
  inspectionDelta: { type: Number, default: 0 },
  disposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: null },
  serialNumbers: [{ type: String, trim: true }],
  lotAllocations: [{
    lotNumber: { type: String, required: true, trim: true },
    expiryDate: { type: Date, default: null },
    quantity: { type: Number, required: true },
    _id: false,
  }],
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

// Index for fast query of stock movements
stockLedgerSchema.index({ product: 1, warehouse: 1 });
stockLedgerSchema.index({ operation: 1 });

module.exports = mongoose.model('StockLedger', stockLedgerSchema);
