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

const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { auditSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .post(validate(auditSchemas.create), createAudit)
  .get(getAudits);

router.route('/:id')
  .get(getAuditById);

router.route('/:id/count')
  .put(validate(auditSchemas.updateCounts), updateAuditCounts);

router.route('/:id/submit')
  .post(submitAudit);

router.route('/:id/recount')
  .post(recountAudit);

// Manager / Admin only routes
router.use(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'));

router.route('/:id/approve')
  .post(approveAudit);

router.route('/:id/reject')
  .post(rejectAudit);

module.exports = router;
