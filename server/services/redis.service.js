const crypto = require('crypto');
const Redis = require('ioredis');
const { getRedisConfig, REDIS_INTERNAL_DEFAULTS } = require('../config/redis.config');
const { redactText } = require('../utils/appError');

const DEFAULT_OUTAGE_COOLDOWN_MS = REDIS_INTERNAL_DEFAULTS.outageCooldownMs;
const MAX_RETRY_ATTEMPTS_PER_BURST = REDIS_INTERNAL_DEFAULTS.maxRetryAttemptsPerBurst;

const state = {
  client: null,
  connectPromise: null,
  status: 'disabled', // 'disabled' | 'disconnected' | 'connecting' | 'ready' | 'reconnecting' | 'degraded'
  cooldownUntil: 0,
  consecutiveFailures: 0,
  lastCheckedAt: null,
  lastErrorCategory: null,
  lastConfigSignature: null,
  clientFactory: null,
  lastLogAt: 0,
};

function sanitizeRedisErrorCategory(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();

  if (code === 'ETIMEDOUT' || msg.includes('timed out') || msg.includes('timeout')) {
    return 'TIMEOUT';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return 'DNS_ERROR';
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EPIPE') {
    return 'NETWORK_UNREACHABLE';
  }
  if (msg.includes('wrongpass') || msg.includes('noauth') || msg.includes('auth') || msg.includes('acl')) {
    return 'AUTH_FAILED';
  }
  if (msg.includes('certificate') || msg.includes('tls') || msg.includes('ssl')) {
    return 'TLS_ERROR';
  }
  if (msg.includes('oom') || msg.includes('maxmemory')) {
    return 'MEMORY_LIMIT';
  }
  return 'CONNECTION_ERROR';
}

function logSanitizedWarning(tag, message) {
  if (process.env.NODE_ENV === 'test') return;
  const now = Date.now();
  // Rate-limit console warnings so outage spikes never spam logs
  if (now - state.lastLogAt < 10000) return;
  state.lastLogAt = now;
  console.warn(`[${tag}] ${redactText(String(message || 'Redis unavailable'))}`);
}

function buildConfigSignature(cfg) {
  const urlHash = cfg.connection.url
    ? crypto.createHash('sha256').update(cfg.connection.url).digest('hex').slice(0, 16)
    : 'none';
  return [
    cfg.enabled,
    cfg.canUseRedis,
    urlHash,
    cfg.connection.tlsEnabled,
    cfg.connection.connectTimeout,
    cfg.connection.commandTimeout,
  ].join('|');
}

function defaultClientFactory(cfg) {
  const options = {
    ...(cfg.connection.tls ? { tls: cfg.connection.tls } : {}),
    connectTimeout: cfg.connection.connectTimeout,
    commandTimeout: cfg.connection.commandTimeout,
    maxRetriesPerRequest: cfg.connection.maxRetriesPerRequest,
    enableReadyCheck: true,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > (cfg.connection.maxRetryAttemptsPerBurst || MAX_RETRY_ATTEMPTS_PER_BURST)) {
        return null; // Stop retry loop; enter circuit-breaker cooldown cleanly
      }
      const baseMs = Math.min(200 * 2 ** (times - 1), 3000);
      const jitterMs = Math.floor(Math.random() * 150);
      return baseMs + jitterMs;
    },
  };

  // Native ioredis connection URL constructor (supports redis:// and rediss:// seamlessly)
  return new Redis(cfg.connection.url, options);
}

function attachClientListeners(client) {
  if (!client || typeof client.on !== 'function' || client.__kfListenersAttached) return;
  client.__kfListenersAttached = true;

  client.on('connect', () => {
    if (state.status !== 'ready') {
      state.status = 'connecting';
    }
  });

  client.on('ready', () => {
    state.status = 'ready';
    state.cooldownUntil = 0;
    state.consecutiveFailures = 0;
    state.lastCheckedAt = new Date().toISOString();
    state.lastErrorCategory = null;
  });

  client.on('reconnecting', () => {
    state.status = 'reconnecting';
  });

  client.on('error', (err) => {
    state.consecutiveFailures += 1;
    state.lastErrorCategory = sanitizeRedisErrorCategory(err);
    state.lastCheckedAt = new Date().toISOString();
    if (state.consecutiveFailures >= 2 || state.status !== 'ready') {
      state.status = 'degraded';
      state.cooldownUntil = Date.now() + DEFAULT_OUTAGE_COOLDOWN_MS;
    }
    logSanitizedWarning('REDIS_ERROR', `Connection issue category=${state.lastErrorCategory}`);
  });

  client.on('close', () => {
    if (state.status !== 'disabled') {
      state.status = state.cooldownUntil > Date.now() ? 'degraded' : 'disconnected';
    }
  });

  client.on('end', () => {
    if (state.status !== 'disabled') {
      state.status = 'disconnected';
    }
    state.connectPromise = null;
  });
}

function markRedisSuccess() {
  state.status = 'ready';
  state.cooldownUntil = 0;
  state.consecutiveFailures = 0;
  state.lastCheckedAt = new Date().toISOString();
  state.lastErrorCategory = null;
}

function markRedisFailure(err, cooldownMs = DEFAULT_OUTAGE_COOLDOWN_MS) {
  state.consecutiveFailures += 1;
  state.lastErrorCategory = sanitizeRedisErrorCategory(err);
  state.lastCheckedAt = new Date().toISOString();
  state.status = 'degraded';
  state.cooldownUntil = Date.now() + cooldownMs;
  logSanitizedWarning('REDIS_DEGRADED', `Bypassing Redis (${state.lastErrorCategory})`);
}

function isInCooldown() {
  return state.cooldownUntil > Date.now();
}

function ensureClientInstance(cfg) {
  if (!cfg.canUseRedis) {
    return null;
  }

  const nextSig = buildConfigSignature(cfg);
  if (state.client && state.lastConfigSignature && state.lastConfigSignature !== nextSig) {
    const old = state.client;
    state.client = null;
    state.connectPromise = null;
    try {
      old.disconnect?.();
    } catch {
      // ignore teardown errors
    }
  }

  if (!state.client) {
    const factory = state.clientFactory || defaultClientFactory;
    state.client = factory(cfg);
    state.lastConfigSignature = nextSig;
    attachClientListeners(state.client);
    if (state.client?.status === 'ready') {
      markRedisSuccess();
    } else if (state.status === 'disabled') {
      state.status = 'disconnected';
    }
  }

  return state.client;
}

/**
 * Connects cleanly using singleton shared promise so concurrent callers never spawn duplicate sockets.
 * Returns null safely when disabled, misconfigured, or in outage cooldown.
 */
async function connectRedis() {
  const cfg = getRedisConfig();
  if (!cfg.enabled) {
    state.status = 'disabled';
    return null;
  }
  if (!cfg.canUseRedis) {
    state.status = 'degraded';
    state.lastErrorCategory = 'INVALID_CONFIG';
    return null;
  }
  if (isInCooldown()) {
    return null;
  }

  const client = ensureClientInstance(cfg);
  if (!client) return null;

  if (client.status === 'ready') {
    markRedisSuccess();
    return client;
  }

  if (state.connectPromise) {
    return state.connectPromise;
  }

  state.status = 'connecting';
  state.connectPromise = (async () => {
    let connectTimer = null;
    try {
      if (typeof client.connect === 'function' && client.status === 'wait') {
        await Promise.race([
          client.connect(),
          new Promise((_, reject) => {
            connectTimer = setTimeout(
              () => reject(Object.assign(new Error('Redis connect timeout'), { code: 'ETIMEDOUT' })),
              cfg.connection.connectTimeout + 200
            );
            connectTimer.unref?.();
          }),
        ]);
      } else if (client.status === 'reconnecting' || client.status === 'connecting') {
        // Wait briefly for existing connection attempt without triggering parallel reconnects
        await new Promise((resolve) => {
          connectTimer = setTimeout(resolve, Math.min(cfg.connection.connectTimeout, 250));
          connectTimer.unref?.();
        });
      }
      if (client.status === 'ready' || typeof client.connect !== 'function') {
        markRedisSuccess();
        return client;
      }
      return null;
    } catch (err) {
      markRedisFailure(err);
      return null;
    } finally {
      if (connectTimer) {
        clearTimeout(connectTimer);
      }
      state.connectPromise = null;
    }
  })();

  return state.connectPromise;
}

function getRedisClient() {
  const cfg = getRedisConfig();
  if (!cfg.canUseRedis) return null;
  return ensureClientInstance(cfg);
}

function isRedisReady() {
  const cfg = getRedisConfig();
  if (!cfg.canUseRedis) return false;
  if (isInCooldown()) return false;
  if (!state.client) return false;
  return state.client.status === 'ready';
}

async function disconnectRedis() {
  const client = state.client;
  state.connectPromise = null;
  state.client = null;
  state.cooldownUntil = 0;
  state.consecutiveFailures = 0;
  state.lastConfigSignature = null;

  const cfg = getRedisConfig();
  state.status = cfg.enabled ? 'disconnected' : 'disabled';

  if (!client) return;
  let quitTimer = null;
  try {
    if (typeof client.quit === 'function' && client.status === 'ready') {
      await Promise.race([
        client.quit(),
        new Promise((resolve) => {
          quitTimer = setTimeout(resolve, 1000);
          quitTimer.unref?.();
        }),
      ]);
    }
  } catch {
    // Fall back to hard disconnect below
  } finally {
    if (quitTimer) {
      clearTimeout(quitTimer);
    }
  }
  try {
    if (typeof client.disconnect === 'function') {
      client.disconnect(false);
    }
  } catch {
    // ignore cleanup error
  }
}

function getRedisHealth() {
  const cfg = getRedisConfig();
  const ready = isRedisReady();
  const connected = Boolean(
    state.client && ['connect', 'connecting', 'ready'].includes(state.client.status)
  );

  let derivedStatus = state.status;
  if (!cfg.enabled) {
    derivedStatus = 'disabled';
  } else if (!cfg.isConfigValid) {
    derivedStatus = 'degraded';
  } else if (ready) {
    derivedStatus = 'ready';
  } else if (isInCooldown()) {
    derivedStatus = 'degraded';
  }

  return {
    enabled: cfg.enabled,
    cacheEnabled: cfg.cacheEnabled,
    rateLimitEnabled: cfg.rateLimitEnabled,
    status: derivedStatus,
    connected,
    ready,
    degraded: derivedStatus === 'degraded',
    disabled: !cfg.enabled,
    tlsEnabled: cfg.connection.tlsEnabled,
    lastCheckedAt: state.lastCheckedAt,
    lastErrorCategory: state.lastErrorCategory,
  };
}

function __setRedisClientFactoryForTests(factoryFn) {
  state.clientFactory = typeof factoryFn === 'function' ? factoryFn : null;
}

async function __resetRedisStateForTests() {
  await disconnectRedis();
  state.clientFactory = null;
  state.lastCheckedAt = null;
  state.lastErrorCategory = null;
  state.lastLogAt = 0;
  state.status = 'disabled';
}

module.exports = {
  getRedisClient,
  isRedisReady,
  connectRedis,
  disconnectRedis,
  getRedisHealth,
  markRedisSuccess,
  markRedisFailure,
  sanitizeRedisErrorCategory,
  __setRedisClientFactoryForTests,
  __resetRedisStateForTests,
};
