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
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { serviceJobSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .get(getServiceJobs)
  .post(validate(serviceJobSchemas.create), createServiceJob);

router.route('/:id')
  .get(getServiceJobById);

router.route('/:id/issue')
  .post(validate(serviceJobSchemas.partItems), issuePartsToTechnician);

router.route('/:id/record-usage')
  .post(validate(serviceJobSchemas.partItems), recordPartsUsed);

router.route('/:id/return')
  .post(validate(serviceJobSchemas.partItems), returnUnusedParts);

router.route('/:id/complete')
  .put(completeServiceJob);

router.route('/:id/cancel')
  .put(authorize('COMPANY_ADMIN', 'ADMIN', 'MANAGER'), cancelServiceJob);

module.exports = router;
