const express = require('express');
const router = express.Router();
const {
  getServiceJobs,
  getServiceJobById,
  createServiceJob,
  issuePartsToTechnician,
  recordPartsUsed,
  returnUnusedParts,
  completeServiceJob,
  cancelServiceJob,
} = require('../controllers/serviceJob.controller');
const { protect, requireCompany, authorize } = require('../middleware/auth.middleware');

router.use(protect);
router.use(requireCompany);

router.route('/')
  .get(getServiceJobs)
  .post(createServiceJob);

router.route('/:id')
  .get(getServiceJobById);

router.route('/:id/issue')
  .post(issuePartsToTechnician);

router.route('/:id/record-usage')
  .post(recordPartsUsed);

router.route('/:id/return')
  .post(returnUnusedParts);

router.route('/:id/complete')
  .put(completeServiceJob);

router.route('/:id/cancel')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), cancelServiceJob);

module.exports = router;
