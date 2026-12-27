const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const {
  uploadUserAvatarHandler,
  deleteUserAvatarHandler,
} = require('../controllers/upload.controller');
const { protect } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validate } = require('../middleware/validate.middleware');
const { parseSingleImageUpload } = require('../middleware/upload.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { authSchemas } = require('../validations/schemas');

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  code: 'AUTH_RATE_LIMITED',
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  keyGenerator: (req) => `login:${req.ip}:${String(req.body?.email || '').toLowerCase().trim()}`,
});

const registerLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 20,
  code: 'REGISTER_RATE_LIMITED',
  message: 'Too many registration requests from this network. Please try again later.',
});

const forgotPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  code: 'OTP_RATE_LIMITED',
  message: 'Too many password reset requests. Please wait before requesting another OTP.',
  keyGenerator: (req) => `forgot:${req.ip}:${String(req.body?.email || '').toLowerCase().trim()}`,
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  code: 'OTP_VERIFY_RATE_LIMITED',
  message: 'Too many verification attempts. Please wait before trying again.',
  keyGenerator: (req) => `verify:${req.ip}:${String(req.body?.email || '').toLowerCase().trim()}`,
});

router.post('/register', registerLimiter, validate(authSchemas.register), authController.register);
router.post('/login', loginLimiter, validate(authSchemas.login), authController.login);
router.post('/invite-login', loginLimiter, validate(authSchemas.inviteLogin), authController.inviteLogin);
router.post('/forgot-password', forgotPasswordLimiter, validate(authSchemas.forgotPassword), authController.forgotPassword);
router.post('/verify-otp', otpVerifyLimiter, validate(authSchemas.verifyOtp), authController.verifyOTP);
router.post('/reset-password', otpVerifyLimiter, validate(authSchemas.resetPassword), authController.resetPassword);
router.post('/google', loginLimiter, validate(authSchemas.googleAuth), authController.googleAuth);
router.get('/me', protect, requirePermission('profile.viewOwn'), authController.getMe);
router.put('/profile', protect, requirePermission('profile.updateOwn'), validate(authSchemas.updateProfile), authController.updateProfile);
router.post('/profile/avatar', protect, requirePermission('profile.uploadAvatar'), parseSingleImageUpload('avatar'), uploadUserAvatarHandler);
router.delete('/profile/avatar', protect, requirePermission('profile.removeAvatar'), deleteUserAvatarHandler);
router.put('/password', protect, requirePermission('profile.changePassword'), validate(authSchemas.updatePassword), authController.updatePassword);
router.post('/logout-all', protect, requirePermission('profile.viewOwn'), authController.logoutAllSessions);

module.exports = router;
