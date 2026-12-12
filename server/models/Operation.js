const mongoose = require('mongoose');

const operationSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { 
    type: String, 
    enum: ['RECEIPT', 'DELIVERY', 'TRANSFER', 'ADJUSTMENT', 'RETURN'], 
    required: true 
  },
  status: { 
    type: String, 
    enum: ['DRAFT', 'VALIDATED', 'CANCELLED'], 
    default: 'DRAFT' 
  },
  approvalStatus: {
    type: String,
    enum: ['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'],
    default: 'NOT_REQUIRED'
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvalReason: { type: String },
  sourceWarehouse: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Warehouse',
    required: function() {
      return this.type === 'DELIVERY' || this.type === 'TRANSFER';
    }
  },
  destinationWarehouse: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Warehouse',
    required: function() {
      return this.type === 'RECEIPT' || this.type === 'TRANSFER' || this.type === 'RETURN';
    }
  },
  originalOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  returnDisposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: null },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
  idempotencyKey: { type: String, trim: true, default: null },
  items: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    quantity: { type: Number, required: true, min: [0, 'Quantity cannot be negative'] },
    unitCost: { type: Number, default: 0 }, // Used for RECEIPTS to track valuation
    purchaseOrderItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    serialNumbers: [{ type: String, trim: true }],
    lotNumber: { type: String, trim: true, default: null },
    expiryDate: { type: Date, default: null },
    lotAllocations: [{
      lotNumber: { type: String, required: true, trim: true },
      expiryDate: { type: Date, default: null },
      quantity: { type: Number, required: true, min: [0.0001, 'Lot quantity must be positive'] },
      _id: false,
    }],
    disposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: null },
  }],
  customer: {
    name: { type: String, trim: true },
    companyName: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true },
    gstin: { type: String, trim: true, uppercase: true },
    address: {
      street: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
      country: { type: String, default: 'India' }
    }
  },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validatedAt: { type: Date }
}, { timestamps: true });

operationSchema.index(
  { company: 1, purchaseOrder: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      purchaseOrder: { $type: 'objectId' },
      idempotencyKey: { $type: 'string', $gt: '' },
    },
  }
);

module.exports = mongoose.model('Operation', operationSchema);
