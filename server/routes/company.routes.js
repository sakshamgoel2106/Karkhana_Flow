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
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const {
  uploadCompanyLogoHandler,
  deleteCompanyLogoHandler,
} = require('../controllers/upload.controller');
const { companySchemas } = require('../validations/schemas');

const generalApiLimiter = createRateLimiter('GENERAL_API');
const uploadLimiter = createRateLimiter('FILE_UPLOAD');
const invitationLimiter = createRateLimiter('TEAM_INVITATION');
const rolePermissionLimiter = createRateLimiter('ROLE_PERMISSION_WRITE');

router.use(protect);
router.use(generalApiLimiter);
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

router.post('/current/logo', requirePermission('company.uploadLogo'), uploadLimiter, parseSingleImageUpload('logo'), uploadCompanyLogoHandler);
router.delete('/current/logo', requirePermission('company.removeLogo'), uploadLimiter, deleteCompanyLogoHandler);

router.post('/current/assets', requirePermission('company.uploadLogo'), uploadLimiter, parseSingleImageUpload('file'), uploadCompanyAsset);
router.delete('/current/assets/:kind', requirePermission('company.removeLogo'), uploadLimiter, removeCompanyAsset);

router.route('/members')
  .get(requirePermission('team.view'), getCompanyMembers);

router.post('/members/direct', requirePermission('team.create'), rolePermissionLimiter, addMemberDirect);

router.route('/members/:id')
  .put(requirePermission('team.update'), rolePermissionLimiter, updateMember)
  .delete(requirePermission('team.remove'), rolePermissionLimiter, removeMember);

router.route('/members/:id/role')
  .put(requirePermission('team.changeRole'), rolePermissionLimiter, updateMemberRole);

router.route('/members/:id/warehouses')
  .put(requirePermission('team.assignWarehouses'), rolePermissionLimiter, updateMemberWarehouses);

router.route('/members/:id/status')
  .put(requirePermission('team.suspend'), rolePermissionLimiter, updateMemberStatus);

// Removal request & approval routes
router.post('/members/:id/request-removal', requirePermission('team.requestRemoval'), rolePermissionLimiter, requestMemberRemoval);
router.post('/members/:id/approve-removal', requirePermission('team.approveRemoval'), rolePermissionLimiter, approveMemberRemoval);
router.post('/members/:id/reject-removal', requirePermission('team.approveRemoval'), rolePermissionLimiter, rejectMemberRemoval);

router.route('/invitations')
  .post(requirePermission('team.invite'), invitationLimiter, createInvitation)
  .get(requirePermission('team.view'), getInvitations);

router.post('/invitations/:id/resend', requirePermission('team.invite'), invitationLimiter, resendInvitation);

router.route('/invitations/:id')
  .delete(requirePermission('team.invite'), invitationLimiter, revokeInvitation);

router.get('/team-activity', requirePermission('team.viewActivity'), getTeamActivity);

module.exports = router;
