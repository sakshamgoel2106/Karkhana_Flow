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
  getPermissionsCatalog,
  getSystemCacheHealth,
} = require('../controllers/company.controller');

const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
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

router.get('/permissions-catalog', getPermissionsCatalog);
router.get('/system-health', requirePermission('company.viewSettings'), getSystemCacheHealth);

router.route('/current')
  .get(requirePermission('company.viewSettings'), getCurrentCompany)
  .put(requirePermission('company.updateSettings'), validate(companySchemas.update), updateCompanySettings);

router.post('/current/logo', requirePermission('company.uploadLogo'), parseSingleImageUpload('logo'), uploadCompanyLogoHandler);
router.delete('/current/logo', requirePermission('company.removeLogo'), deleteCompanyLogoHandler);

router.post('/current/assets', requirePermission('company.uploadLogo'), parseSingleImageUpload('file'), uploadCompanyAsset);
router.delete('/current/assets/:kind', requirePermission('company.removeLogo'), removeCompanyAsset);

router.route('/members')
  .get(requirePermission('team.view'), getCompanyMembers);

router.post('/members/direct', requirePermission('team.create'), addMemberDirect);

router.route('/members/:id')
  .put(requirePermission('team.update'), updateMember)
  .delete(requirePermission('team.remove'), removeMember);

router.route('/members/:id/role')
  .put(requirePermission('team.changeRole'), updateMemberRole);

router.route('/members/:id/warehouses')
  .put(requirePermission('team.assignWarehouses'), updateMemberWarehouses);

router.route('/members/:id/status')
  .put(requirePermission('team.suspend'), updateMemberStatus);

// Removal request & approval routes
router.post('/members/:id/request-removal', requirePermission('team.requestRemoval'), requestMemberRemoval);
router.post('/members/:id/approve-removal', requirePermission('team.approveRemoval'), approveMemberRemoval);
router.post('/members/:id/reject-removal', requirePermission('team.approveRemoval'), rejectMemberRemoval);

router.route('/invitations')
  .post(requirePermission('team.invite'), createInvitation)
  .get(requirePermission('team.view'), getInvitations);

router.post('/invitations/:id/resend', requirePermission('team.invite'), resendInvitation);

router.route('/invitations/:id')
  .delete(requirePermission('team.invite'), revokeInvitation);

router.get('/team-activity', requirePermission('team.viewActivity'), getTeamActivity);

module.exports = router;
