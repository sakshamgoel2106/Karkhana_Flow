const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const {
  uploadUserAvatarHandler,
  deleteUserAvatarHandler,
} = require('../controllers/upload.controller');
const { protect } = require('../middleware/auth.middleware');
const { validate } = require('../middleware/validate.middleware');
const { parseSingleImageUpload } = require('../middleware/upload.middleware');
const { authSchemas } = require('../validations/schemas');

router.post('/register', validate(authSchemas.register), authController.register);
router.post('/login', validate(authSchemas.login), authController.login);
router.post('/invite-login', validate(authSchemas.inviteLogin), authController.inviteLogin);
router.post('/forgot-password', validate(authSchemas.forgotPassword), authController.forgotPassword);
router.post('/verify-otp', validate(authSchemas.verifyOtp), authController.verifyOTP);
router.post('/reset-password', validate(authSchemas.resetPassword), authController.resetPassword);
router.post('/google', validate(authSchemas.googleAuth), authController.googleAuth);
router.get('/me', protect, authController.getMe);
router.put('/profile', protect, validate(authSchemas.updateProfile), authController.updateProfile);
router.post('/profile/avatar', protect, parseSingleImageUpload('avatar'), uploadUserAvatarHandler);
router.delete('/profile/avatar', protect, deleteUserAvatarHandler);
router.delete('/profile/avatar', protect, authController.removeAvatar);
router.put('/password', protect, validate(authSchemas.updatePassword), authController.updatePassword);

module.exports = router;
