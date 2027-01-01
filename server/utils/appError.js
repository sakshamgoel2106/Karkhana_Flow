const SENSITIVE_KEY_PATTERN = /(password|pass|pwd|otp|token|secret|authorization|cookie|apikey|api_key|credential|mongo_uri|redis_url|redis_password|redis_host|connectionstring|jwt)/i;

const FRACTIONAL_UOMS = new Set([
  'kg',
  'kgs',
  'kilogram',
  'kilograms',
  'g',
  'gm',
  'gms',
  'gram',
  'grams',
  'mg',
  'l',
  'lt',
  'ltr',
  'ltrs',
  'litre',
  'litres',
  'liter',
  'liters',
  'ml',
  'm',
  'mtr',
  'meter',
  'meters',
  'cm',
  'mm',
  'km',
  'tonne',
  'tonnes',
  'ton',
  'tons',
  'oz',
  'lb',
  'lbs',
]);

class AppError extends Error {
  constructor(message, { statusCode = 400, code = 'BAD_REQUEST', fieldErrors = null, retryAfter = null, expose = true } = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.retryAfter = retryAfter;
    this.expose = expose;
    Error.captureStackTrace?.(this, AppError);
  }
}

const createError = (message, statusCode = 400, code = null, fieldErrors = null) =>
  new AppError(message, {
    statusCode,
    code: code || (statusCode === 404 ? 'NOT_FOUND' : statusCode === 403 ? 'FORBIDDEN' : statusCode === 401 ? 'UNAUTHORIZED' : statusCode === 409 ? 'CONFLICT' : 'BAD_REQUEST'),
    fieldErrors,
    expose: statusCode < 500,
  });

const redactText = (input) => {
  if (typeof input !== 'string') return input;
  return input
    .replace(/(mongodb(?:\+srv)?:\/\/)([^\s/@]+@)?([^\s"']+)/gi, '$1[REDACTED]')
    .replace(/(rediss?:\/\/)([^\s/@]+@)?([^\s"']+)/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/g, '[REDACTED_JWT]');
};

const redactSensitive = (value, depth = 0) => {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitive(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitive(v, depth + 1);
    }
  }
  return out;
};

const isFractionalUom = (unitOfMeasure) => {
  const norm = String(unitOfMeasure || '').trim().toLowerCase();
  if (!norm) return false;
  return FRACTIONAL_UOMS.has(norm);
};

module.exports = {
  AppError,
  createError,
  redactText,
  redactSensitive,
  isFractionalUom,
  FRACTIONAL_UOMS,
};
