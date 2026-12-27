const mongoose = require('mongoose');

const mediaAssetSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      default: null,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    kind: {
      type: String,
      enum: ['COMPANY_LOGO', 'COMPANY_SIGNATURE', 'COMPANY_STAMP', 'USER_AVATAR'],
      required: true,
    },
    fileName: {
      type: String,
      trim: true,
      maxlength: 180,
      default: 'asset',
    },
    mimeType: {
      type: String,
      enum: ['image/png', 'image/jpeg', 'image/webp'],
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    width: {
      type: Number,
      required: true,
      min: 1,
    },
    height: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
    },
    accessToken: {
      type: String,
      required: true,
    },
    data: {
      type: Buffer,
      required: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

mediaAssetSchema.index({ company: 1, kind: 1, createdAt: -1 });
mediaAssetSchema.index({ user: 1, kind: 1, createdAt: -1 });

module.exports = mongoose.model('MediaAsset', mediaAssetSchema);
