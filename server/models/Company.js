const mongoose = require('mongoose');
const {
  INDUSTRY_PRESET_CODES,
  TRACKING_MODE_CODES,
} = require('../config/industryPresets');

const companySchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Company name is required'],
    trim: true,
    maxlength: [100, 'Company name cannot exceed 100 characters']
  },
  code: {
    type: String,
    required: [true, 'Company code is required'],
    unique: true,
    uppercase: true,
    trim: true,
    maxlength: [20, 'Company code cannot exceed 20 characters']
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  gstin: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  address: { type: String, default: '' },
  city: { type: String, default: '' },
  state: { type: String, default: '' },
  pincode: { type: String, default: '' },
  phone: { type: String, default: '' },
  email: { type: String, default: '' },
  settings: {
    currency: { type: String, default: 'INR' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    requireTransferApproval: { type: Boolean, default: true },
    lowStockThreshold: { type: Number, default: 10 },
    valuationMethod: { type: String, enum: ['FIFO'], default: 'FIFO' },
    industryPreset: {
      type: String,
      enum: INDUSTRY_PRESET_CODES,
      default: 'CUSTOM',
    },
    defaultProductTrackingMode: {
      type: String,
      enum: TRACKING_MODE_CODES,
      default: 'QUANTITY',
    },
    presetUpdatedAt: { type: Date, default: null },
  }
}, { timestamps: true });

module.exports = mongoose.model('Company', companySchema);
