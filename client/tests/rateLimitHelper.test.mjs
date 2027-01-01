import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRetryAfterSeconds,
  formatRateLimitMessage,
  isSafeIdempotentRead,
  createRateLimitNotifier,
} from '../src/lib/rateLimitHelper.js';
import { parseApiError } from '../src/lib/errorHelper.js';

test('parseRetryAfterSeconds parses numeric Retry-After headers and body retryAfter safely', () => {
  assert.equal(
    parseRetryAfterSeconds({ status: 429, headers: { 'retry-after': '17' }, data: {} }),
    17
  );
  assert.equal(
    parseRetryAfterSeconds({ status: 429, headers: {}, data: { retryAfter: 42 } }),
    42
  );
  const futureDate = new Date(Date.now() + 9500).toUTCString();
  const parsedDateSec = parseRetryAfterSeconds({ status: 429, headers: { 'retry-after': futureDate }, data: {} });
  assert.ok(parsedDateSec >= 8 && parsedDateSec <= 11);
});

test('formatRateLimitMessage builds clear retry countdown wording', () => {
  assert.equal(
    formatRateLimitMessage(1),
    'Too many attempts. Please try again in 1 second.'
  );
  assert.equal(
    formatRateLimitMessage(45),
    'Too many attempts. Please try again in 45 seconds.'
  );
});

test('parseApiError treats HTTP 429 as rate limited without clearing session or claiming outage', () => {
  const err = {
    response: {
      status: 429,
      headers: { 'retry-after': '19', 'x-request-id': 'req-429-1' },
      data: {
        success: false,
        code: 'AUTH_RATE_LIMITED',
        message: 'Too many sign-in attempts.',
        retryAfter: 19,
      },
    },
  };

  const parsed = parseApiError(err, { context: 'auth' });
  assert.equal(parsed.status, 429);
  assert.equal(parsed.code, 'AUTH_RATE_LIMITED');
  assert.equal(parsed.retryAfter, 19);
  assert.equal(parsed.isRateLimited, true);
  assert.equal(parsed.isAuthInvalid, false);
  assert.equal(parsed.isOutage, false);
  assert.match(parsed.message, /19 seconds/);
});

test('isSafeIdempotentRead only permits explicitly opted-in single GET/HEAD retries and never retries writes', () => {
  assert.equal(isSafeIdempotentRead({ method: 'POST', allowRateLimitRetry: true }), false);
  assert.equal(isSafeIdempotentRead({ method: 'PUT', allowRateLimitRetry: true }), false);
  assert.equal(isSafeIdempotentRead({ method: 'DELETE', allowRateLimitRetry: true }), false);
  assert.equal(isSafeIdempotentRead({ method: 'GET', allowRateLimitRetry: false }), false);
  assert.equal(isSafeIdempotentRead({ method: 'GET', allowRateLimitRetry: true }), true);
  assert.equal(
    isSafeIdempotentRead({ method: 'GET', allowRateLimitRetry: true, _kfRateLimitRetried: true }),
    false
  );
});

test('createRateLimitNotifier deduplicates burst 429 notifications within cooldown window', () => {
  let fakeNow = 10000;
  const notifier = createRateLimitNotifier({ windowMs: 4000, nowFn: () => fakeNow });

  assert.equal(notifier.shouldNotify('RATE_LIMIT_EXCEEDED'), true);
  fakeNow += 500;
  assert.equal(notifier.shouldNotify('RATE_LIMIT_EXCEEDED'), false);
  fakeNow += 4000;
  assert.equal(notifier.shouldNotify('RATE_LIMIT_EXCEEDED'), true);
});
