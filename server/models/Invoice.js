const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema({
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

const invoiceItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String, required: true },
  sku: { type: String, default: '' },
  hsnCode: { type: String, trim: true, uppercase: true, default: '' },
  unitOfMeasure: { type: String, default: 'Units' },
  quantity: { type: Number, required: true, min: [0.0001, 'Quantity must be positive'] },
  unitPrice: { type: Number, required: true, min: [0, 'Unit price cannot be negative'] },
  taxRate: { type: Number, default: 18 },
  discount: { type: Number, default: 0 },
  taxableAmount: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  cgstAmount: { type: Number, default: 0 },
  sgstAmount: { type: Number, default: 0 },
  utgstAmount: { type: Number, default: 0 },
  igstAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, required: true }
});

const taxSummaryGroupSchema = new mongoose.Schema({
  hsnCode: { type: String, default: '' },
  taxRate: { type: Number, default: 0 },
  taxableAmount: { type: Number, default: 0 },
  cgstRate: { type: Number, default: 0 },
  cgstAmount: { type: Number, default: 0 },
  sgstRate: { type: Number, default: 0 },
  sgstAmount: { type: Number, default: 0 },
  utgstRate: { type: Number, default: 0 },
  utgstAmount: { type: Number, default: 0 },
  igstRate: { type: Number, default: 0 },
  igstAmount: { type: Number, default: 0 },
  totalTax: { type: Number, default: 0 },
}, { _id: false });

const paymentRecordSchema = new mongoose.Schema({
  receiptNumber: { type: String, required: true },
  amount: { type: Number, required: true, min: [0.01, 'Payment amount must be greater than 0'] },
  paymentDate: { type: Date, default: Date.now },
  paymentMethod: {
    type: String,
    enum: [
      'UPI', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS',
      'CASH', 'CREDIT_CARD', 'NET_BANKING', 'CHEQUE', 'DEMAND_DRAFT', 'OTHER', 'PENDING'
    ],
    default: 'UPI'
  },
  transactionReference: { type: String, trim: true, default: '' },
  bankName: { type: String, trim: true, default: '' },
  payerDetails: { type: String, trim: true, default: '' },
  chequeNumber: { type: String, trim: true, default: '' },
  chequeDate: { type: Date, default: null },
  notes: { type: String, trim: true, default: '' },
  idempotencyKey: { type: String, trim: true, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  status: {
    type: String,
    enum: ['SUCCESS', 'PENDING_CLEARANCE', 'BOUNCED', 'REFUNDED'],
    default: 'SUCCESS'
  }
}, { timestamps: true });

const invoiceSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  invoiceNumber: { type: String, required: true, uppercase: true, trim: true },
  documentType: {
    type: String,
    enum: ['TAX_INVOICE', 'BILL_OF_SUPPLY', 'COMMERCIAL_INVOICE', 'PROFORMA'],
    default: 'TAX_INVOICE',
  },
  invoiceDate: { type: Date, default: Date.now },
  dueDate: { type: Date },
  // Strictly for DELIVERY operations; internal TRANSFERS cannot be billed
  operation: { type: mongoose.Schema.Types.ObjectId, ref: 'Operation' },
  sourceWarehouse: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  idempotencyKey: { type: String, trim: true, default: null },
  sellerSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  buyerSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  customer: {
    customerType: { type: String, enum: ['BUSINESS', 'INDIVIDUAL'], default: 'BUSINESS' },
    gstRegistrationStatus: { type: String, enum: ['REGISTERED', 'UNREGISTERED'], default: 'UNREGISTERED' },
    name: { type: String, required: [true, 'Customer name is required'], trim: true },
    contactName: { type: String, trim: true, default: '' },
    companyName: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    sameAsBilling: { type: Boolean, default: true },
    address: { type: addressSchema, default: () => ({ country: 'India' }) },
    shippingAddress: { type: addressSchema, default: () => ({ country: 'India' }) },
  },
  dispatchDetails: {
    deliveryNumber: { type: String, trim: true, default: '' },
    deliveryDate: { type: Date, default: null },
    deliveryMode: { type: String, trim: true, default: '' },
    customerReference: { type: String, trim: true, default: '' },
    vehicleNumber: { type: String, trim: true, default: '' },
    lrNumber: { type: String, trim: true, default: '' },
    transporterName: { type: String, trim: true, default: '' },
    ewayBillNumber: { type: String, trim: true, default: '' },
    placeOfSupply: { type: String, trim: true, default: '' },
    placeOfSupplyCode: { type: String, trim: true, default: '' },
  },
  items: [invoiceItemSchema],
  subtotal: { type: Number, required: true, min: 0 },
  taxBreakdown: {
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    utgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    totalTax: { type: Number, default: 0 }
  },
  taxSummary: [taxSummaryGroupSchema],
  isInterState: { type: Boolean, default: false },
  shippingCharge: { type: Number, default: 0, min: 0 },
  otherCharges: { type: Number, default: 0, min: 0 },
  discountTotal: { type: Number, default: 0, min: 0 },
  roundOff: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  creditAdjustments: { type: Number, default: 0, min: 0 },
  currency: { type: String, default: 'INR' },
  status: {
    type: String,
    enum: ['DRAFT', 'SENT', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED'],
    default: 'DRAFT'
  },
  paidAmount: { type: Number, default: 0, min: 0 },
  paymentMethod: {
    type: String,
    enum: [
      'UPI', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS',
      'CASH', 'CREDIT_CARD', 'NET_BANKING', 'CHEQUE', 'DEMAND_DRAFT', 'OTHER', 'PENDING'
    ],
    default: 'PENDING'
  },
  paymentReference: { type: String, default: '' },
  paymentDate: { type: Date },
  payments: [paymentRecordSchema],
  notes: { type: String, default: 'Thank you for your business.' },
  terms: { type: String, default: 'Payment due within 15 days of invoice date.' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

invoiceSchema.index({ company: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index(
  { company: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
invoiceSchema.index({ company: 1, status: 1 });
invoiceSchema.index({ company: 1, invoiceDate: -1 });
invoiceSchema.index({ operation: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
