const mongoose = require('mongoose');

const purchaseOrderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  orderedQuantity: { type: Number, required: true, min: [0.0001, 'Ordered quantity must be positive'] },
  receivedQuantity: { type: Number, required: true, default: 0, min: 0 },
  cancelledQuantity: { type: Number, required: true, default: 0, min: 0 },
  unitCost: { type: Number, required: true, default: 0, min: 0 },
});

const purchaseOrderSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  poNumber: { type: String, required: true, trim: true, uppercase: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  destinationWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  status: {
    type: String,
    enum: ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'],
    default: 'DRAFT',
  },
  items: {
    type: [purchaseOrderItemSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'Purchase order must contain at least one line item',
    },
  },
  expectedDeliveryDate: { type: Date, default: null },
  notes: { type: String, trim: true, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  cancelledAt: { type: Date, default: null },
  cancelReason: { type: String, trim: true, default: '' },
  completedAt: { type: Date, default: null },
  linkedOperations: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Operation' }],
  supplierTermsSnapshot: {
    name: { type: String, trim: true, default: '' },
    code: { type: String, trim: true, default: '' },
    paymentTermsType: { type: String, trim: true, default: '' },
    paymentTermsDays: { type: Number, default: null },
    preferredPaymentMethod: { type: String, trim: true, default: '' },
    leadTimeDays: { type: Number, default: null },
    gstin: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
  },
}, { timestamps: true });

purchaseOrderSchema.index({ company: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ company: 1, destinationWarehouse: 1, status: 1 });
purchaseOrderSchema.index({ company: 1, supplier: 1 });

module.exports = mongoose.model('PurchaseOrder', purchaseOrderSchema);
