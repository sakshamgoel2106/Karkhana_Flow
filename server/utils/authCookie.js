const AUTH_COOKIE_NAME = 'kf_auth';
const JWT_EXPIRES_IN = '7d';
const AUTH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Parses an HTTP Cookie header cleanly without requiring external dependencies.
 */
function parseCookies(cookieHeader) {
  const result = Object.create(null);
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return result;
  }
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    let val = pair.slice(idx + 1).trim();
    if (!key) continue;
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

/**
 * Extracts the HttpOnly auth cookie token from an HTTP or Socket.IO request.
 */
function extractAuthCookieToken(reqOrSocketReq) {
  const cookieHeader = reqOrSocketReq?.headers?.cookie;
  const cookies = parseCookies(cookieHeader);
  const raw = cookies[AUTH_COOKIE_NAME];
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return '';
  return trimmed;
}

/**
 * Detects whether the current request runs over HTTPS or production/Vercel edge.
 */
function isSecureTransport(req) {
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(
    req?.secure ||
    forwardedProto === 'https' ||
    process.env.VERCEL === '1' ||
    process.env.NODE_ENV === 'production'
  );
}

/**
 * Builds cookie attributes compatible with both localhost HTTP and cross-origin HTTPS Vercel deployments.
 */
function buildAuthCookieOptions(req, { includeMaxAge = true } = {}) {
  const secure = isSecureTransport(req);
  const opts = {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
  };
  if (includeMaxAge) {
    opts.maxAge = AUTH_COOKIE_MAX_AGE_MS;
  }
  return opts;
}

function setAuthCookie(res, req, token) {
  if (res && typeof res.cookie === 'function' && token) {
    res.cookie(AUTH_COOKIE_NAME, token, buildAuthCookieOptions(req, { includeMaxAge: true }));
  }
}

function clearAuthCookie(res, req) {
  if (res && typeof res.clearCookie === 'function') {
    res.clearCookie(AUTH_COOKIE_NAME, buildAuthCookieOptions(req, { includeMaxAge: false }));
  }
}

/**
 * Browser XHR clients using cookie transport opt out of receiving raw JWT strings in JSON bodies.
 */
function shouldOmitJsonToken(req) {
  return String(req?.headers?.['x-auth-transport'] || '').trim().toLowerCase() === 'cookie';
}

function buildAuthResponsePayload(req, basePayload, token) {
  if (shouldOmitJsonToken(req)) {
    return basePayload;
  }
  return { ...basePayload, token };
}

module.exports = {
  AUTH_COOKIE_NAME,
  JWT_EXPIRES_IN,
  AUTH_COOKIE_MAX_AGE_MS,
  parseCookies,
  extractAuthCookieToken,
  buildAuthCookieOptions,
  setAuthCookie,
  clearAuthCookie,
  shouldOmitJsonToken,
  buildAuthResponsePayload,
};
