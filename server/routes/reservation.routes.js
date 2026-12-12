const express = require('express');
const router = express.Router();
const {
  createReservation,
  getReservations,
  cancelReservation,
  fulfillReservation
} = require('../controllers/reservation.controller');
const { protect, requireCompany } = require('../middleware/auth.middleware');
const { validate, validateObjectIds } = require('../middleware/validate.middleware');
const { reservationSchemas } = require('../validations/schemas');

router.use(protect);
router.use(requireCompany);
router.param('id', validateObjectIds('id'));

router.route('/')
  .post(validate(reservationSchemas.create), createReservation)
  .get(getReservations);

router.route('/:id/cancel')
  .put(cancelReservation);

router.route('/:id/fulfill')
  .put(fulfillReservation);

module.exports = router;
