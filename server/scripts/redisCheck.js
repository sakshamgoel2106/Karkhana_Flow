const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { getRedisConfig, buildSanitizedConfigSummary } = require('../config/redis.config');
const { connectRedis, disconnectRedis, getRedisHealth } = require('../services/redis.service');

async function runRedisConnectivityCheck() {
  const cfg = getRedisConfig();
  const summary = buildSanitizedConfigSummary(cfg);

  if (!cfg.enabled) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'DISABLED',
          message: 'REDIS_ENABLED=false; application runs cleanly using MongoDB directly.',
          config: summary,
        },
        null,
        2
      )
    );
    return 0;
  }

  if (!cfg.canUseRedis) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          mode: 'INVALID_CONFIG',
          message: 'Redis configuration validation failed. Check required settings without exposing credentials.',
          config: summary,
        },
        null,
        2
      )
    );
    return 1;
  }

  const probeKey = `${cfg.cache.keyPrefix}:${cfg.nodeEnv}:${cfg.cache.version}:healthprobe:${crypto.randomBytes(6).toString('hex')}`;
  const probeValue = `kf-probe-${crypto.randomBytes(8).toString('hex')}`;

  try {
    const startMs = Date.now();
    const client = await connectRedis();
    if (!client) {
      throw new Error('Could not establish Redis client connection.');
    }

    const pingStarted = Date.now();
    const pong = await client.ping();
    const pingLatencyMs = Date.now() - pingStarted;

    await client.set(probeKey, probeValue, 'EX', 30);
    const readBack = await client.get(probeKey);
    const roundTripOk = pong === 'PONG' && readBack === probeValue;

    await client.del(probeKey);

    const health = getRedisHealth();
    console.log(
      JSON.stringify(
        {
          ok: roundTripOk,
          mode: 'CONNECTED',
          ping: pong,
          pingLatencyMs,
          totalElapsedMs: Date.now() - startMs,
          roundTripOk,
          cleanedUp: true,
          health,
          config: summary,
        },
        null,
        2
      )
    );

    return roundTripOk ? 0 : 1;
  } catch (err) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          mode: 'ERROR',
          health: getRedisHealth(),
          config: summary,
          errorCategory: err?.code || 'REDIS_CHECK_FAILED',
        },
        null,
        2
      )
    );
    return 1;
  } finally {
    await disconnectRedis().catch(() => {});
  }
}

runRedisConnectivityCheck()
  .then((code) => process.exit(code))
  .catch(() => process.exit(1));
