const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const MediaAsset = require('../models/MediaAsset');
const { AppError } = require('../utils/appError');

// @desc    Serve versioned immutable image asset via unguessable asset ID + access token
// @route   GET /api/v1/assets/:id/:token
// @access  Public with secret capability token (scoped, no listing, non-enumerable)
const serveMediaAsset = asyncHandler(async (req, res) => {
  const { id, token } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id) || !token || !/^[0-9a-f]{32}$/i.test(token)) {
    throw new AppError('Asset not found.', { statusCode: 404, code: 'ASSET_NOT_FOUND' });
  }

  const asset = await MediaAsset.findOne({ _id: id, accessToken: token }).lean();
  if (!asset) {
    throw new AppError('Asset not found.', { statusCode: 404, code: 'ASSET_NOT_FOUND' });
  }

  const raw = asset.data;
  const buf = Buffer.isBuffer(raw)
    ? raw
    : Buffer.from(raw?.buffer ? raw.buffer : raw);

  res.setHeader('Content-Type', asset.mimeType);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  res.send(buf);
});

module.exports = { serveMediaAsset };
