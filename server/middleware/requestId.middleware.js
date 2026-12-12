const crypto = require('crypto');

const requestIdMiddleware = (req, res, next) => {
  const incoming = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  const safeIncoming = /^[a-zA-Z0-9_-]{6,48}$/.test(incoming) ? incoming : null;
  const requestId = safeIncoming || `kf-${crypto.randomBytes(6).toString('hex')}`;
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
};

module.exports = requestIdMiddleware;
