const DEFAULT_TOAST_DEDUPE_MS = 4000;

/**
 * Parses Retry-After (seconds or HTTP date) or payload retryAfter into bounded integer seconds.
 */
export function parseRetryAfterSeconds(source) {
  if (!source) return null;

  const response = source.response || source;
  const headers = response?.headers;
  const data = response?.data;

  let rawHeader = null;
  if (headers) {
    if (typeof headers.get === 'function') {
      rawHeader = headers.get('retry-after') || headers.get('ratelimit-reset');
    } else {
      rawHeader =
        headers['retry-after'] ??
        headers['Retry-After'] ??
        headers['ratelimit-reset'] ??
        headers['RateLimit-Reset'];
    }
  }

  const candidates = [data?.retryAfter, rawHeader];
  for (const value of candidates) {
    if (value === null || value === undefined || value === '') continue;

    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
      return Math.min(86400, Math.max(1, Math.ceil(numeric)));
    }

    const parsedDate = Date.parse(String(value));
    if (Number.isFinite(parsedDate)) {
      const diffSeconds = Math.ceil((parsedDate - Date.now()) / 1000);
      if (diffSeconds > 0) {
        return Math.min(86400, Math.max(1, diffSeconds));
      }
    }
  }

  return null;
}

/**
 * Formats a user-facing cooldown message from Retry-After seconds.
 */
export function formatRateLimitMessage(retryAfterSeconds, fallbackMessage) {
  const seconds = Number(retryAfterSeconds);
  if (Number.isFinite(seconds) && seconds > 0) {
    const rounded = Math.ceil(seconds);
    return `Too many attempts. Please try again in ${rounded} ${rounded === 1 ? 'second' : 'seconds'}.`;
  }
  if (typeof fallbackMessage === 'string' && fallbackMessage.trim()) {
    return fallbackMessage.trim();
  }
  return 'Too many requests. Please wait a moment and try again.';
}

/**
 * Allows automatic retry ONLY for idempotent safe read requests explicitly opted in.
 * Write requests (POST, PUT, PATCH, DELETE) must never be auto-retried on 429.
 */
export function isSafeIdempotentRead(config) {
  if (!config || config._kfRateLimitRetried) return false;
  const method = String(config.method || 'GET').toUpperCase();
  return (method === 'GET' || method === 'HEAD') && config.allowRateLimitRetry === true;
}

/**
 * Creates a deduplicated notifier gate so concurrent 429 responses only notify once per window.
 */
export function createRateLimitNotifier({ windowMs = DEFAULT_TOAST_DEDUPE_MS, nowFn = Date.now } = {}) {
  let lastShownAt = -Infinity;
  let lastKey = null;

  return {
    shouldNotify(key = 'global') {
      const now = nowFn();
      if (lastKey === key && now - lastShownAt < windowMs) {
        return false;
      }
      if (now - lastShownAt < Math.min(windowMs, 1500)) {
        return false;
      }
      lastShownAt = now;
      lastKey = key;
      return true;
    },
    reset() {
      lastShownAt = -Infinity;
      lastKey = null;
    },
  };
}
