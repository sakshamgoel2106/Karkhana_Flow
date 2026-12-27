const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  displayName: { type: String, trim: true, default: '' },
  email: { type: String, required: true, unique: true },
  phone: { type: String, trim: true, default: '' },
  avatarUrl: { type: String, trim: true, default: '' },
  avatarAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'MediaAsset', default: null },
  avatar: {
    url: { type: String, trim: true, default: '' },
    fileId: { type: String, trim: true, default: '' },
    filePath: { type: String, trim: true, default: '' },
    fileName: { type: String, trim: true, default: '' },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    isPrivate: { type: Boolean, default: true },
    updatedAt: { type: Date, default: null },
  },
  lastLoginAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 },
  personalPreferences: {
    dateFormat: {
      type: String,
      enum: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'],
      default: 'DD/MM/YYYY',
    },
    timezone: { type: String, trim: true, default: 'Asia/Kolkata' },
    defaultWarehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
    emailAlerts: { type: Boolean, default: true },
  },
  password: { 
    type: String, 
    required: function() {
      return !this.googleId;
    } 
  }, 
  googleId: { type: String, sparse: true, unique: true },
  role: { type: String, enum: ['ADMIN', 'MANAGER', 'WORKER', 'COMPANY_ADMIN'], default: 'WORKER' },
  resetPasswordOtpHash: String,
  resetPasswordOtpExpires: Date,
  resetPasswordAttempts: { type: Number, default: 0 },
  resetPasswordLastSent: Date,
  resetPasswordToken: String,
  resetPasswordTokenExpires: Date,
}, { timestamps: true });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
