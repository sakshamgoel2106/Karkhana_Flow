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
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { auditSchemas } = require('../validations/schemas');

const readLimiter = createRateLimiter('INVENTORY_READ');
const writeLimiter = createRateLimiter('INVENTORY_WRITE');
const decisionLimiter = createRateLimiter('INVENTORY_DECISION');

router.use(protect);
router.use(requireCompany);
router.use(createRateLimiter('GENERAL_API'));
router.param('id', validateObjectIds('id'));

router.route('/')
  .post(writeLimiter, requirePermission('audits.create'), validate(auditSchemas.create), createAudit)
  .get(readLimiter, requirePermission('audits.view'), getAudits);

router.route('/:id')
  .get(readLimiter, requirePermission('audits.view'), getAuditById);

router.route('/:id/count')
  .put(writeLimiter, requirePermission('audits.count'), validate(auditSchemas.updateCounts), updateAuditCounts);

router.route('/:id/submit')
  .post(decisionLimiter, requirePermission('audits.submit'), submitAudit);

router.route('/:id/recount')
  .post(writeLimiter, requirePermission('audits.recount'), recountAudit);

router.route('/:id/approve')
  .post(decisionLimiter, requirePermission('audits.approve'), approveAudit);

router.route('/:id/reject')
  .post(decisionLimiter, requirePermission('audits.reject'), rejectAudit);

module.exports = router;
