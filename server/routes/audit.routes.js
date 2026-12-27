const express = require('express');
const router = express.Router();
const {
  createAudit,
  updateAuditCounts,
  submitAudit,
  getAudits,
  getAuditById,
  approveAudit,
  rejectAudit,
  recountAudit
} = require('../controllers/audit.controller');

const { protect, requireCompany } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { auditSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .post(requirePermission('audits.create'), validate(auditSchemas.create), createAudit)
  .get(requirePermission('audits.view'), getAudits);

router.route('/:id')
  .get(requirePermission('audits.view'), getAuditById);

router.route('/:id/count')
  .put(requirePermission('audits.count'), validate(auditSchemas.updateCounts), updateAuditCounts);

router.route('/:id/submit')
  .post(requirePermission('audits.submit'), submitAudit);

router.route('/:id/recount')
  .post(requirePermission('audits.recount'), recountAudit);

router.route('/:id/approve')
  .post(requirePermission('audits.approve'), approveAudit);

router.route('/:id/reject')
  .post(requirePermission('audits.reject'), rejectAudit);

module.exports = router;
