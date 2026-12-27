const express = require('express');
const router = express.Router();
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { parseSingleImageUpload } = require('../middleware/upload.middleware');
const {
  uploadCompanyLogoHandler,
  deleteCompanyLogoHandler,
  uploadUserAvatarHandler,
  deleteUserAvatarHandler,
} = require('../controllers/upload.controller');

router.use(protect);

router.post('/profile/avatar', parseSingleImageUpload('avatar'), uploadUserAvatarHandler);
router.delete('/profile/avatar', deleteUserAvatarHandler);

router.post('/company/logo', requireCompany, authorize('COMPANY_ADMIN'), parseSingleImageUpload('logo'), uploadCompanyLogoHandler);
router.delete('/company/logo', requireCompany, authorize('COMPANY_ADMIN'), deleteCompanyLogoHandler);

module.exports = router;
