const { AppError, redactText, redactSensitive } = require('../utils/appError');

const notFound = (req, res, next) => {
  next(
    new AppError(`Route not found: ${req.method} ${req.originalUrl}`, {
      statusCode: 404,
      code: 'ROUTE_NOT_FOUND',
      expose: true,
    })
  );
};

const mapDuplicateKeyError = (err) => {
  const keys = Object.keys(err.keyPattern || err.keyValue || {});
  const lowerMsg = String(err.message || '').toLowerCase();

  if (keys.includes('sku') || lowerMsg.includes('sku')) {
    return new AppError('This SKU is already used in your company. Enter a different SKU.', {
      statusCode: 400,
      code: 'DUPLICATE_SKU',
      fieldErrors: { sku: 'This SKU is already used in your company. Enter a different SKU.' },
    });
  }
  if (keys.includes('barcode') || lowerMsg.includes('barcode')) {
    return new AppError('This barcode is already assigned to another product in your company.', {
      statusCode: 400,
      code: 'DUPLICATE_BARCODE',
      fieldErrors: { barcode: 'This barcode is already assigned to another product.' },
    });
  }
  if (keys.includes('email') || lowerMsg.includes('email')) {
    return new AppError('An account with this email address already exists.', {
      statusCode: 400,
      code: 'DUPLICATE_EMAIL',
      fieldErrors: { email: 'An account with this email address already exists.' },
    });
  }
  if (keys.includes('serialNumberNormalized') || keys.includes('serialNumber')) {
    return new AppError('One or more serial numbers already exist in your company inventory.', {
      statusCode: 409,
      code: 'DUPLICATE_SERIAL',
      fieldErrors: { serialNumbers: 'Duplicate serial number detected in company inventory.' },
    });
  }
  if (keys.includes('code') || lowerMsg.includes('code_1')) {
    return new AppError('This code is already used in your company. Enter a different code.', {
      statusCode: 400,
      code: 'DUPLICATE_CODE',
      fieldErrors: { code: 'This code is already used in your company. Enter a different code.' },
    });
  }

  return new AppError('A record with these details already exists.', {
    statusCode: 409,
    code: 'DUPLICATE_RECORD',
  });
};

const mapMongooseValidationError = (err) => {
  const fieldErrors = {};
  for (const [path, detail] of Object.entries(err.errors || {})) {
    const cleanMsg = String(detail?.message || 'Invalid value')
      .replace(/^Path `([^`]+)` is required\.?$/i, 'This field is required.');
    fieldErrors[path] = cleanMsg;
  }
  const firstMsg = Object.values(fieldErrors)[0] || 'Please review the highlighted fields and try again.';
  return new AppError(firstMsg, {
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    fieldErrors,
  });
};

const normalizeError = (err, res) => {
  if (err instanceof AppError) {
    return err;
  }

  if (err?.code === 11000) {
    return mapDuplicateKeyError(err);
  }

  if (err?.name === 'ValidationError' && err.errors) {
    return mapMongooseValidationError(err);
  }

  if (err?.name === 'CastError') {
    const field = err.path && err.path !== '_id' ? err.path : null;
    return new AppError('The requested identifier format is invalid.', {
      statusCode: 400,
      code: 'INVALID_ID',
      fieldErrors: field ? { [field]: 'Invalid ID format.' } : null,
    });
  }

  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return new AppError('The submitted request data could not be parsed. Please try again.', {
      statusCode: 400,
      code: 'INVALID_JSON',
    });
  }

  if (
    err?.name === 'MongoServerSelectionError' ||
    err?.name === 'MongoNetworkError' ||
    err?.name === 'MongoNetworkTimeoutError' ||
    err?.name === 'MongooseServerSelectionError'
  ) {
    return new AppError('Database service is temporarily unavailable. Please try again shortly.', {
      statusCode: 503,
      code: 'DB_UNAVAILABLE',
      expose: true,
    });
  }

  const rawStatus = err?.statusCode || (res.statusCode && res.statusCode !== 200 ? res.statusCode : 500);
  const rawMessage = String(err?.message || '');

  if (rawStatus >= 500) {
    return new AppError(rawMessage || 'Internal server error', {
      statusCode: rawStatus,
      code: err?.code && typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR',
      expose: Boolean(err?.expose),
    });
  }

  return new AppError(redactText(rawMessage) || 'Unable to complete the request.', {
    statusCode: rawStatus,
    code: err?.code && typeof err.code === 'string' ? err.code : inferCodeFromStatus(rawStatus),
    fieldErrors: err?.fieldErrors || null,
    expose: true,
  });
};

const inferCodeFromStatus = (statusCode) => {
  switch (statusCode) {
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'BAD_REQUEST';
  }
};

const errorHandler = (err, req, res, _next) => {
  const requestId = req.requestId || 'kf-unknown';
  const normalized = normalizeError(err, res);
  const statusCode = normalized.statusCode || 500;

  if (statusCode >= 500 || process.env.NODE_ENV !== 'test') {
    const logPayload = {
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode,
      code: normalized.code,
      message: redactText(err?.message || normalized.message),
      body: redactSensitive(req.body),
    };
    if (statusCode >= 500) {
      console.error(`[ERROR ${requestId}]`, JSON.stringify(logPayload), redactText(err?.stack || ''));
    }
  }

  let clientMessage = normalized.message;
  if (statusCode >= 500 && !normalized.expose) {
    if (normalized.code === 'SERVER_CONFIG_ERROR') {
      clientMessage = `Server security configuration is incomplete. Please contact your administrator. (Ref: ${requestId})`;
    } else {
      clientMessage = `Something went wrong on our side. Please try again later. (Ref: ${requestId})`;
    }
  }

  res.status(statusCode).json({
    ...(statusCode === 429 ? { success: false } : {}),
    code: normalized.code,
    message: clientMessage,
    ...(normalized.retryAfter !== null && normalized.retryAfter !== undefined
      ? { retryAfter: normalized.retryAfter }
      : {}),
    ...(normalized.fieldErrors && Object.keys(normalized.fieldErrors).length > 0
      ? { fieldErrors: normalized.fieldErrors }
      : {}),
    requestId,
  });
};

module.exports = { notFound, errorHandler };
