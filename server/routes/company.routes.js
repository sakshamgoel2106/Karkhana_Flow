const express = require('express');
const router = express.Router();
const {
  getIndustryPresets,
  createCompany,
  getCurrentCompany,
  updateCompanySettings,
  getCompanyMembers,
  updateMember,
  updateMemberRole,
  updateMemberWarehouses,
  updateMemberStatus,
  removeMember,
  addMemberDirect,
  requestMemberRemoval,
  approveMemberRemoval,
  rejectMemberRemoval,
  createInvitation,
  getInvitations,
  resendInvitation,
  revokeInvitation,
  acceptInvitation,
  uploadCompanyAsset,
  removeCompanyAsset,
  getTeamActivity,
} = require('../controllers/company.controller');

const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { parseSingleImageUpload } = require('../middleware/upload.middleware');
const {
  uploadCompanyLogoHandler,
  deleteCompanyLogoHandler,
} = require('../controllers/upload.controller');
const { companySchemas } = require('../validations/schemas');

router.use(protect);
router.param('id', validateObjectIds('id'));

// Public onboarding routes for authenticated user
router.get('/presets', getIndustryPresets);
router.post('/', validate(companySchemas.create), createCompany);
router.post('/invitations/accept', acceptInvitation);

// Routes requiring active company membership
router.use(requireCompany);

router.route('/current')
  .get(getCurrentCompany)
  .put(authorize('COMPANY_ADMIN'), validate(companySchemas.update), updateCompanySettings);

router.post('/current/logo', authorize('COMPANY_ADMIN'), parseSingleImageUpload('logo'), uploadCompanyLogoHandler);
router.delete('/current/logo', authorize('COMPANY_ADMIN'), deleteCompanyLogoHandler);

router.post('/current/assets', authorize('COMPANY_ADMIN'), parseSingleImageUpload('file'), uploadCompanyAsset);
router.delete('/current/assets/:kind', authorize('COMPANY_ADMIN'), removeCompanyAsset);

router.route('/members')
  .get(authorize('COMPANY_ADMIN', 'MANAGER'), getCompanyMembers);

router.post('/members/direct', authorize('COMPANY_ADMIN'), addMemberDirect);

router.route('/members/:id')
  .put(authorize('COMPANY_ADMIN'), updateMember)
  .delete(authorize('COMPANY_ADMIN'), removeMember);

router.route('/members/:id/role')
  .put(authorize('COMPANY_ADMIN'), updateMemberRole);

router.route('/members/:id/warehouses')
  .put(authorize('COMPANY_ADMIN'), updateMemberWarehouses);

router.route('/members/:id/status')
  .put(authorize('COMPANY_ADMIN'), updateMemberStatus);

// Removal request & approval routes
router.post('/members/:id/request-removal', authorize('COMPANY_ADMIN', 'MANAGER'), requestMemberRemoval);
router.post('/members/:id/approve-removal', authorize('COMPANY_ADMIN'), approveMemberRemoval);
router.post('/members/:id/reject-removal', authorize('COMPANY_ADMIN'), rejectMemberRemoval);

router.route('/invitations')
  .post(authorize('COMPANY_ADMIN'), createInvitation)
  .get(authorize('COMPANY_ADMIN', 'MANAGER'), getInvitations);

router.post('/invitations/:id/resend', authorize('COMPANY_ADMIN'), resendInvitation);

router.route('/invitations/:id')
  .delete(authorize('COMPANY_ADMIN'), revokeInvitation);

router.get('/team-activity', authorize('COMPANY_ADMIN', 'MANAGER'), getTeamActivity);

module.exports = router;
