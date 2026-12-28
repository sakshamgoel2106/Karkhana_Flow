const { CACHE_TTL_DEFAULTS } = require('../services/cache/cache.ttl');

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'off']);

/**
 * Centralized internal Redis connection, namespace, and rate-limit policy defaults.
 * External configuration is intentionally limited to REDIS_ENABLED and REDIS_URL.
 */
const REDIS_INTERNAL_DEFAULTS = Object.freeze({
  connectTimeoutMs: 3000,
  commandTimeoutMs: 500,
  maxRetriesPerRequest: 1,
  maxRetryAttemptsPerBurst: 5,
  outageCooldownMs: 15000,
  keyPrefix: 'karkhana',
  cacheVersion: 'v1',
  distributedRateLimitEnabled: false,
});

function parseBooleanEnv(rawValue, defaultValue = false) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return defaultValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  return defaultValue;
}

function isLoopbackHost(host) {
  const lower = String(host || '').trim().toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
}

function sanitizeNamespaceToken(raw, fallback) {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || fallback;
}

/**
 * Resolves cache environment namespace automatically from existing runtime environment:
 * separates test, development, preview (VERCEL_ENV=preview), and production cleanly.
 */
function resolveCacheEnvironment(env = process.env) {
  const nodeEnv = sanitizeNamespaceToken(env.NODE_ENV || 'development', 'development').toLowerCase();
  if (nodeEnv === 'test') return 'test';
  const vercelEnv = env.VERCEL_ENV ? sanitizeNamespaceToken(env.VERCEL_ENV, '').toLowerCase() : '';
  if (vercelEnv === 'preview' || vercelEnv === 'development' || vercelEnv === 'production') {
    return vercelEnv;
  }
  return nodeEnv;
}

function parseRedisUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return { valid: false, error: 'REDIS_URL is required when REDIS_ENABLED=true.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'REDIS_URL must be a valid redis:// or rediss:// connection URL.' };
  }

  const protocol = String(parsed.protocol || '').toLowerCase();
  if (protocol !== 'redis:' && protocol !== 'rediss:') {
    return { valid: false, error: 'REDIS_URL protocol must be redis:// or rediss://.' };
  }

  const hostname = parsed.hostname ? parsed.hostname.trim() : '';
  if (!hostname) {
    return { valid: false, error: 'REDIS_URL must contain a valid hostname.' };
  }

  const portNum = parsed.port ? Number(parsed.port) : 6379;
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return { valid: false, error: 'REDIS_URL contains an invalid port number.' };
  }

  return {
    valid: true,
    url: trimmed,
    protocol,
    hostname,
    port: portNum,
    tlsEnabled: protocol === 'rediss:',
  };
}

/**
 * Reads only REDIS_ENABLED and REDIS_URL from process.env and merges with internal backend defaults.
 * Never logs or exposes credentials or connection URLs.
 */
function getRedisConfig(env = process.env) {
  const cacheEnvironment = resolveCacheEnvironment(env);
  const rawNodeEnv = sanitizeNamespaceToken(env.NODE_ENV || 'development', 'development').toLowerCase();
  const enabled = parseBooleanEnv(env.REDIS_ENABLED, false);
  const urlInfo = enabled ? parseRedisUrl(env.REDIS_URL) : { valid: true, url: '', tlsEnabled: true, hostname: '', protocol: '' };

  const issues = [];
  if (enabled && !urlInfo.valid) {
    issues.push(urlInfo.error);
  }

  if (enabled && urlInfo.valid) {
    const isProductionRuntime = cacheEnvironment === 'production' || rawNodeEnv === 'production';
    if (isProductionRuntime && !urlInfo.tlsEnabled && !isLoopbackHost(urlInfo.hostname)) {
      issues.push('Public production Redis connections require rediss:// TLS encryption.');
    }
  }

  const isConfigValid = !enabled || issues.length === 0;
  const canUseRedis = enabled && isConfigValid;

  return {
    nodeEnv: cacheEnvironment,
    enabled,
    canUseRedis,
    isConfigValid,
    issues,
    // REDIS_ENABLED acts as the master caching switch when valid
    cacheEnabled: canUseRedis,
    // Keep distributed rate limiting disabled initially via internal configuration
    rateLimitEnabled: canUseRedis && REDIS_INTERNAL_DEFAULTS.distributedRateLimitEnabled,
    connection: {
      url: urlInfo.url || '',
      tlsEnabled: Boolean(urlInfo.tlsEnabled),
      tls: urlInfo.tlsEnabled
        ? {
          rejectUnauthorized: true,
          ...(urlInfo.hostname ? { servername: urlInfo.hostname } : {}),
        }
        : undefined,
      connectTimeout: REDIS_INTERNAL_DEFAULTS.connectTimeoutMs,
      commandTimeout: REDIS_INTERNAL_DEFAULTS.commandTimeoutMs,
      maxRetriesPerRequest: REDIS_INTERNAL_DEFAULTS.maxRetriesPerRequest,
      maxRetryAttemptsPerBurst: REDIS_INTERNAL_DEFAULTS.maxRetryAttemptsPerBurst,
      outageCooldownMs: REDIS_INTERNAL_DEFAULTS.outageCooldownMs,
    },
    cache: {
      keyPrefix: REDIS_INTERNAL_DEFAULTS.keyPrefix,
      version: REDIS_INTERNAL_DEFAULTS.cacheVersion,
      defaultTtl: CACHE_TTL_DEFAULTS.defaultTtlSeconds,
      maxTtl: CACHE_TTL_DEFAULTS.maxTtlSeconds,
      ttlJitterPercent: CACHE_TTL_DEFAULTS.ttlJitterPercent,
      maxEntryBytes: CACHE_TTL_DEFAULTS.maxEntryBytes,
    },
  };
}

function buildSanitizedConfigSummary(cfg = getRedisConfig()) {
  return {
    enabled: cfg.enabled,
    canUseRedis: cfg.canUseRedis,
    cacheEnabled: cfg.cacheEnabled,
    rateLimitEnabled: cfg.rateLimitEnabled,
    environment: cfg.nodeEnv,
    tlsEnabled: cfg.connection.tlsEnabled,
    keyPrefix: cfg.cache.keyPrefix,
    version: cfg.cache.version,
    defaultTtl: cfg.cache.defaultTtl,
    maxTtl: cfg.cache.maxTtl,
    maxEntryBytes: cfg.cache.maxEntryBytes,
    issues: cfg.issues,
  };
}

module.exports = {
  REDIS_INTERNAL_DEFAULTS,
  parseBooleanEnv,
  isLoopbackHost,
  resolveCacheEnvironment,
  parseRedisUrl,
  getRedisConfig,
  buildSanitizedConfigSummary,
};
