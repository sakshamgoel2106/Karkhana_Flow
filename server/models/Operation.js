const mongoose = require('mongoose');

const addressSubSchema = new mongoose.Schema({
  street: { type: String, trim: true, default: '' },
  line2: { type: String, trim: true, default: '' },
  landmark: { type: String, trim: true, default: '' },
  city: { type: String, trim: true, default: '' },
  district: { type: String, trim: true, default: '' },
  state: { type: String, trim: true, default: '' },
  stateCode: { type: String, trim: true, default: '' },
  pincode: { type: String, trim: true, default: '' },
  country: { type: String, trim: true, default: 'India' }
}, { _id: false });

const operationItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  purchaseOrderItemId: { type: mongoose.Schema.Types.ObjectId, default: null },
  quantity: { type: Number, required: true, min: [0.0001, 'Quantity must be positive'] },
  unitCost: { type: Number, default: null },
  unitPrice: { type: Number, default: null },
  taxRate: { type: Number, default: 18 },
  discount: { type: Number, default: 0 },
  hsnCode: { type: String, trim: true, uppercase: true, default: '' },
  sku: { type: String, trim: true, default: '' },
  serialNumbers: [{ type: String, trim: true }],
  lotNumber: { type: String, trim: true, uppercase: true, default: '' },
  expiryDate: { type: Date, default: null },
  lotAllocations: [{
    lotNumber: { type: String, required: true, trim: true, uppercase: true },
    expiryDate: { type: Date, default: null },
    quantity: { type: Number, required: true, min: 0.0001 },
    _id: false,
  }],
  disposition: { type: String, enum: ['SELLABLE', 'INSPECTION'], default: 'SELLABLE' }
});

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
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvalReason: { type: String, default: '' },
  sourceWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  destinationWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  originalOperation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation', default: null },
  returnDisposition: { type: String, enum: ['SELLABLE', 'INSPECTION', null], default: null },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
  receiptNumber: { type: String, trim: true, default: '' },
  deliveryNumber: { type: String, trim: true, default: '' },
  deliveryDate: { type: Date, default: null },
  expectedDeliveryDate: { type: Date, default: null },
  deliveryType: {
    type: String,
    enum: ['SALES', 'SAMPLE', 'REPLACEMENT', 'WARRANTY', 'OTHER'],
    default: 'SALES',
  },
  deliveryMode: {
    type: String,
    enum: ['SHIPPING', 'PICKUP', 'COURIER', 'SELF_TRANSPORT'],
    default: 'SHIPPING',
  },
  customerReference: { type: String, trim: true, default: '' },
  isInterState: { type: Boolean, default: null },
  shippingCharge: { type: Number, min: 0, default: 0 },
  otherCharges: { type: Number, min: 0, default: 0 },
  discountTotal: { type: Number, min: 0, default: 0 },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
  supplierReference: { type: String, trim: true, default: '' },
  receiptDate: { type: Date, default: null },
  notes: { type: String, trim: true, default: '' },
  idempotencyKey: { type: String, trim: true, default: null },
  items: [operationItemSchema],
  dispatchDetails: {
    vehicleNumber: { type: String, trim: true, default: '' },
    lrNumber: { type: String, trim: true, default: '' },
    transporterName: { type: String, trim: true, default: '' },
    ewayBillNumber: { type: String, trim: true, default: '' },
  },
  customer: {
    customerType: { type: String, enum: ['BUSINESS', 'INDIVIDUAL'], default: 'BUSINESS' },
    gstRegistrationStatus: { type: String, enum: ['REGISTERED', 'UNREGISTERED'], default: 'UNREGISTERED' },
    name: { type: String, trim: true, default: '' },
    contactName: { type: String, trim: true, default: '' },
    companyName: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    sameAsBilling: { type: Boolean, default: true },
    address: { type: addressSubSchema, default: () => ({ country: 'India' }) },
    shippingAddress: { type: addressSubSchema, default: () => ({ country: 'India' }) },
  },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validatedAt: { type: Date }
}, { timestamps: true });

operationSchema.index({ company: 1, type: 1, createdAt: -1 });
operationSchema.index(
  { company: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
operationSchema.index({ company: 1, deliveryNumber: 1 });

module.exports = mongoose.model('Operation', operationSchema);
