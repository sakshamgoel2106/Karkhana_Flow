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

const generalApiLimiter = createRateLimiter('GENERAL_API');
const loginLimiter = createRateLimiter('AUTH_LOGIN');
const loginIpLimiter = createRateLimiter('AUTH_LOGIN_IP');
const googleAuthLimiter = createRateLimiter('AUTH_GOOGLE');
const registerLimiter = createRateLimiter('AUTH_REGISTER');
const forgotPasswordLimiter = createRateLimiter('AUTH_FORGOT_PASSWORD');
const forgotPasswordIpLimiter = createRateLimiter('AUTH_FORGOT_PASSWORD_IP');
const otpVerifyLimiter = createRateLimiter('AUTH_VERIFY_OTP');
const otpVerifyIpLimiter = createRateLimiter('AUTH_VERIFY_OTP_IP');
const resetPasswordLimiter = createRateLimiter('AUTH_RESET_PASSWORD');
const resetPasswordIpLimiter = createRateLimiter('AUTH_RESET_PASSWORD_IP');
const changePasswordLimiter = createRateLimiter('AUTH_CHANGE_PASSWORD');
const uploadLimiter = createRateLimiter('FILE_UPLOAD');

router.post('/register', registerLimiter, validate(authSchemas.register), authController.register);
router.post('/login', loginIpLimiter, loginLimiter, validate(authSchemas.login), authController.login);
router.post('/logout', authController.logout);
router.post('/invite-login', loginIpLimiter, loginLimiter, validate(authSchemas.inviteLogin), authController.inviteLogin);
router.post('/forgot-password', forgotPasswordIpLimiter, forgotPasswordLimiter, validate(authSchemas.forgotPassword), authController.forgotPassword);
router.post('/verify-otp', otpVerifyIpLimiter, otpVerifyLimiter, validate(authSchemas.verifyOtp), authController.verifyOTP);
router.post('/reset-password', resetPasswordIpLimiter, resetPasswordLimiter, validate(authSchemas.resetPassword), authController.resetPassword);
router.post('/google', googleAuthLimiter, validate(authSchemas.googleAuth), authController.googleAuth);

router.get('/me', protect, generalApiLimiter, requirePermission('profile.viewOwn'), authController.getMe);
router.put('/profile', protect, generalApiLimiter, requirePermission('profile.updateOwn'), validate(authSchemas.updateProfile), authController.updateProfile);
router.post('/profile/avatar', protect, requirePermission('profile.uploadAvatar'), uploadLimiter, parseSingleImageUpload('avatar'), uploadUserAvatarHandler);
router.delete('/profile/avatar', protect, requirePermission('profile.removeAvatar'), uploadLimiter, deleteUserAvatarHandler);
router.put('/password', protect, requirePermission('profile.changePassword'), changePasswordLimiter, validate(authSchemas.updatePassword), authController.updatePassword);
router.post('/logout-all', protect, generalApiLimiter, requirePermission('profile.viewOwn'), authController.logoutAllSessions);

module.exports = router;
