const express = require('express');
const router = express.Router();
const { serveMediaAsset } = require('../controllers/asset.controller');

router.get('/:id/:token', serveMediaAsset);

module.exports = router;
