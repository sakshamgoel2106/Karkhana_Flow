const {
  getRedisConfig,
  REDIS_INTERNAL_DEFAULTS,
} = require('../config/redis.config');

/**
 * Derives independent Pub/Sub ioredis options strictly from validated backend config
 * (REDIS_ENABLED & REDIS_URL) without borrowing the singleton cache command connection.
 */
function redisOptions(env = process.env) {
  const cfg = getRedisConfig(env);
  if (!cfg.enabled) return undefined;

  if (!cfg.isConfigValid) {
    throw new Error(cfg.issues.join(' ') || 'Invalid Redis configuration.');
  }

  return {
    url: cfg.connection.url,
    tls: cfg.connection.tls,
    tlsEnabled: cfg.connection.tlsEnabled,
    connectTimeout: cfg.connection.connectTimeout || REDIS_INTERNAL_DEFAULTS.connectTimeoutMs,
    maxRetriesPerRequest: cfg.connection.maxRetriesPerRequest ?? REDIS_INTERNAL_DEFAULTS.maxRetriesPerRequest,
    retryStrategy: (attempt) => Math.min(1000 * attempt, 30000),
  };
}

function relayConnections(options) {
  const Redis = require('ioredis');
  let lastWarning = 0;
  const warn = () => {
    if (process.env.NODE_ENV === 'test') return;
    if (Date.now() - lastWarning > 30000) {
      lastWarning = Date.now();
      console.warn('[realtime] Redis relay unavailable. Updates may be local only.');
    }
  };

  const { url, tlsEnabled: _ignoredTlsFlag, ...restOptions } = options || {};
  const pubOpts = {
    ...restOptions,
    enableOfflineQueue: false,
    commandTimeout: 700,
  };

  const pub = url ? new Redis(url, pubOpts) : new Redis(pubOpts);
  const sub = pub.duplicate({ enableOfflineQueue: true, commandTimeout: 5000 });

  // Observe pub/sub errors silently/rate-limited even when Redis drops between ready check and emit
  for (const [client, methods] of [
    [pub, ['publish']],
    [sub, ['subscribe', 'psubscribe', 'unsubscribe', 'punsubscribe']],
  ]) {
    client.on('error', warn);
    for (const method of methods) {
      const command = client[method].bind(client);
      client[method] = (...args) => {
        const result = command(...args);
        if (result && typeof result.catch === 'function') {
          result.catch(warn);
        }
        return result;
      };
    }
  }

  return { pub, sub };
}

module.exports = { redisOptions, relayConnections };
