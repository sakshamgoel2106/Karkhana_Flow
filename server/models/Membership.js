const mongoose = require('mongoose');

const membershipSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  companyId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Company', 
    required: true 
  },
  role: { 
    type: String, 
    enum: ['WORKER', 'MANAGER', 'COMPANY_ADMIN'], 
    default: 'WORKER',
    required: true
  },
  status: { 
    type: String, 
    enum: ['ACTIVE', 'INVITED', 'SUSPENDED', 'PENDING_REMOVAL'], 
    default: 'ACTIVE',
    required: true
  },
  // Removal approval request tracking (member stays ACTIVE while request is pending)
  removalRequest: {
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', null],
      default: null,
    },
    requestedBy: { 
      type: mongoose.Schema.Types.ObjectId, 
      ref: 'User' 
    },
    reason: { 
      type: String, 
      default: '' 
    },
    requestedAt: { 
      type: Date 
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    }
  },
  employeeId: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  designation: {
    type: String,
    trim: true,
    default: ''
  },
  businessPhone: {
    type: String,
    trim: true,
    default: ''
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  warehouseAccessMode: {
    type: String,
    enum: ['ALL', 'SELECTED'],
    default: 'ALL'
  },
  // If warehouseAccessMode is ALL (or legacy empty warehouseIds), user has access to all company warehouses.
  // If warehouseAccessMode is SELECTED, access is strictly restricted to warehouseIds (must have >= 1 warehouse).
  warehouseIds: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Warehouse' 
  }],
  preferences: {
    defaultWarehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
    },
  },
  invitedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }
}, { timestamps: true });

// Ensure a user can only have one membership per company
membershipSchema.index({ userId: 1, companyId: 1 }, { unique: true });
membershipSchema.index({ companyId: 1, status: 1 });
membershipSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model('Membership', membershipSchema);
