const mongoose = require('mongoose');

const teamActivitySchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorName: { type: String, trim: true, default: '' },
    actorEmail: { type: String, trim: true, default: '' },
    targetMembership: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null,
    },
    targetUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    targetEmail: { type: String, trim: true, default: '' },
    targetName: { type: String, trim: true, default: '' },
    action: {
      type: String,
      enum: [
        'MEMBER_INVITED',
        'INVITATION_RESENT',
        'INVITATION_REVOKED',
        'MEMBER_JOINED',
        'MEMBER_CREATED',
        'ROLE_CHANGED',
        'WAREHOUSE_ACCESS_CHANGED',
        'MEMBER_UPDATED',
        'MEMBER_SUSPENDED',
        'MEMBER_REACTIVATED',
        'REMOVAL_REQUESTED',
        'REMOVAL_APPROVED',
        'REMOVAL_REJECTED',
        'MEMBER_REMOVED',
      ],
      required: true,
    },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    reason: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

teamActivitySchema.index({ company: 1, createdAt: -1 });

module.exports = mongoose.model('TeamActivity', teamActivitySchema);
