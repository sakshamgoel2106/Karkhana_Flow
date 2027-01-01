import { parseRetryAfterSeconds, formatRateLimitMessage } from './rateLimitHelper.js';

const FRACTIONAL_UOMS = new Set([
  'kg', 'kgs', 'kilogram', 'kilograms',
  'g', 'gm', 'gms', 'gram', 'grams', 'mg',
  'l', 'lt', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'ml',
  'm', 'mtr', 'meter', 'meters', 'cm', 'mm', 'km',
  'tonne', 'tonnes', 'ton', 'tons', 'oz', 'lb', 'lbs',
]);

export const isFractionalUnit = (unitOfMeasure) => {
  const norm = String(unitOfMeasure || '').trim().toLowerCase();
  return norm ? FRACTIONAL_UOMS.has(norm) : false;
};

/**
 * Normalizes Axios / network / non-JSON HTML / timeout / server errors into a
 * predictable user-safe shape:
 * { status, code, message, fieldErrors, requestId, retryAfter, isRateLimited, isOutage, isTimeout, isOffline, isNonJson, isAuthInvalid }
 */
export function parseApiError(err, options = {}) {
  const { context = 'general', fallback = 'Something went wrong. Please try again.' } = options;
  const isAuth = context === 'auth';

  if (err?.parsedError && !context) {
    return err.parsedError;
  }

  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    (!err?.response && /network error|failed to fetch|err_internet_disconnected/i.test(err?.message || ''));

  const isTimeout =
    err?.code === 'ECONNABORTED' ||
    err?.code === 'ETIMEDOUT' ||
    /timeout/i.test(err?.message || '');

  if (isOffline) {
    return {
      status: 0,
      code: 'NETWORK_OFFLINE',
      message: isAuth
        ? 'Sign-in is temporarily unavailable. Check your internet connection and try again.'
        : 'You appear to be offline. Check your internet connection and try again.',
      fieldErrors: {},
      requestId: null,
      retryAfter: null,
      isRateLimited: false,
      isOutage: true,
      isTimeout: false,
      isOffline: true,
      isNonJson: false,
      isAuthInvalid: false,
    };
  }

  if (isTimeout) {
    return {
      status: 0,
      code: 'REQUEST_TIMEOUT',
      message: isAuth
        ? 'Sign-in is temporarily unavailable. Please try again later.'
        : 'The request timed out. Please check its status before submitting again.',
      fieldErrors: {},
      requestId: null,
      retryAfter: null,
      isRateLimited: false,
      isOutage: true,
      isTimeout: true,
      isOffline: false,
      isNonJson: false,
      isAuthInvalid: false,
    };
  }

  const response = err?.response;
  if (!response) {
    return {
      status: 0,
      code: 'NETWORK_ERROR',
      message: isAuth
        ? 'Sign-in is temporarily unavailable. Please try again later.'
        : 'Unable to reach the server right now. Please try again shortly.',
      fieldErrors: {},
      requestId: null,
      retryAfter: null,
      isRateLimited: false,
      isOutage: true,
      isTimeout: false,
      isOffline: false,
      isNonJson: false,
      isAuthInvalid: false,
    };
  }

  const status = response.status || 500;
  const data = response.data;
  const isHtmlOrEmpty =
    data === null ||
    data === undefined ||
    typeof data === 'string' ||
    typeof data !== 'object';

  const isRateLimited = status === 429;
  const parsedRetryAfter = isRateLimited ? (parseRetryAfterSeconds(response) || 1) : null;

  if (isHtmlOrEmpty) {
    const isAuthOutage = isAuth && status >= 500;
    return {
      status,
      code: isRateLimited ? 'RATE_LIMIT_EXCEEDED' : (status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE'),
      message: isRateLimited
        ? formatRateLimitMessage(parsedRetryAfter)
        : isAuthOutage || (isAuth && status !== 401 && !isRateLimited)
        ? 'Sign-in is temporarily unavailable. Please try again later.'
        : status >= 500
        ? 'The server returned an unexpected response and may be restarting. Please try again shortly.'
        : fallback,
      fieldErrors: {},
      requestId: response.headers?.['x-request-id'] || null,
      retryAfter: parsedRetryAfter,
      isRateLimited,
      isOutage: status >= 500,
      isTimeout: false,
      isOffline: false,
      isNonJson: true,
      isAuthInvalid: status === 401,
    };
  }

  const code = data.code || (isRateLimited ? 'RATE_LIMIT_EXCEEDED' : (status >= 500 ? 'INTERNAL_ERROR' : 'API_ERROR'));
  const requestId = data.requestId || response.headers?.['x-request-id'] || null;
  const fieldErrors = data.fieldErrors && typeof data.fieldErrors === 'object' ? data.fieldErrors : {};
  const isServerOutage = status >= 500 || code === 'DB_UNAVAILABLE' || code === 'SERVER_CONFIG_ERROR';

  let message = typeof data.message === 'string' && data.message.trim() ? data.message.trim() : fallback;
  if (isRateLimited) {
    message = formatRateLimitMessage(parsedRetryAfter, data.message);
  } else if (isAuth && isServerOutage) {
    message = 'Sign-in is temporarily unavailable. Please try again later.';
  } else if (status === 401 && code === 'SESSION_EXPIRED') {
    message = 'Your session has expired. Please sign in again.';
  }

  return {
    status,
    code,
    message,
    fieldErrors,
    requestId,
    retryAfter: parsedRetryAfter,
    isRateLimited,
    isOutage: isServerOutage,
    isTimeout: false,
    isOffline: false,
    isNonJson: false,
    isAuthInvalid: status === 401 && code !== 'SERVER_CONFIG_ERROR',
  };
}

/**
 * Focuses the first form field present in fieldErrors.
 */
export function focusFirstError(fieldErrors, container = null) {
  if (!fieldErrors || typeof fieldErrors !== 'object') return;
  const firstKey = Object.keys(fieldErrors)[0];
  if (!firstKey || typeof document === 'undefined') return;
  const root = container && container.current ? container.current : document;
  const candidates = [
    `[name="${firstKey}"]`,
    `[data-field="${firstKey}"]`,
    `#${CSS.escape ? CSS.escape(firstKey) : firstKey}`,
  ];
  for (const selector of candidates) {
    try {
      const el = root.querySelector(selector);
      if (el && typeof el.focus === 'function') {
        el.focus();
        el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        return;
      }
    } catch {
      // Ignore selector edge cases
    }
  }
}
