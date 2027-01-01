const express = require('express');
const router = express.Router();
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { parseSingleImageUpload } = require('../middleware/upload.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const {
  uploadCompanyLogoHandler,
  deleteCompanyLogoHandler,
  uploadUserAvatarHandler,
  deleteUserAvatarHandler,
} = require('../controllers/upload.controller');

const uploadLimiter = createRateLimiter('FILE_UPLOAD');

router.use(protect);

// Upload rate limiter executes before multipart parsing
router.post('/profile/avatar', uploadLimiter, parseSingleImageUpload('avatar'), uploadUserAvatarHandler);
router.delete('/profile/avatar', uploadLimiter, deleteUserAvatarHandler);

router.post('/company/logo', requireCompany, authorize('COMPANY_ADMIN'), uploadLimiter, parseSingleImageUpload('logo'), uploadCompanyLogoHandler);
router.delete('/company/logo', requireCompany, authorize('COMPANY_ADMIN'), uploadLimiter, deleteCompanyLogoHandler);

module.exports = router;
