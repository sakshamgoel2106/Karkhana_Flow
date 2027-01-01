const createEmptyMetrics = () => ({
  hits: 0,
  misses: 0,
  bypasses: 0,
  writes: 0,
  invalidations: 0,
  invalidationFailures: 0,
  redisErrors: 0,
  commandTimeouts: 0,
  mongoFallbacks: 0,
  oversizedSkipped: 0,
  coalescedRequests: 0,
  rateLimitFallbacks: 0,
  readDurationTotalMs: 0,
  readDurationCount: 0,
  writeDurationTotalMs: 0,
  writeDurationCount: 0,
  rateLimit: {
    totalChecks: 0,
    allowed: 0,
    blocked: 0,
    redisChecks: 0,
    fallbackChecks: 0,
    redisErrors: 0,
    latencyTotalMs: 0,
    latencyCount: 0,
    violationsByPolicy: {},
  },
});

let metrics = createEmptyMetrics();

function recordMetric(key, delta = 1) {
  if (Object.prototype.hasOwnProperty.call(metrics, key) && typeof metrics[key] === 'number') {
    metrics[key] += delta;
  }
}

function recordReadDuration(ms) {
  if (Number.isFinite(ms) && ms >= 0) {
    metrics.readDurationTotalMs += ms;
    metrics.readDurationCount += 1;
  }
}

function recordWriteDuration(ms) {
  if (Number.isFinite(ms) && ms >= 0) {
    metrics.writeDurationTotalMs += ms;
    metrics.writeDurationCount += 1;
  }
}

function recordRateLimitOutcome({ policy = 'unknown', allowed = true, backend = 'memory', latencyMs = 0, redisFailed = false } = {}) {
  const rl = metrics.rateLimit;
  rl.totalChecks += 1;
  if (allowed) {
    rl.allowed += 1;
  } else {
    rl.blocked += 1;
    const safePolicy = String(policy || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    if (rl.violationsByPolicy[safePolicy] !== undefined || Object.keys(rl.violationsByPolicy).length < 64) {
      rl.violationsByPolicy[safePolicy] = (rl.violationsByPolicy[safePolicy] || 0) + 1;
    }
  }
  if (backend === 'redis') {
    rl.redisChecks += 1;
  } else {
    rl.fallbackChecks += 1;
  }
  if (redisFailed) {
    rl.redisErrors += 1;
  }
  if (Number.isFinite(latencyMs) && latencyMs >= 0) {
    rl.latencyTotalMs += latencyMs;
    rl.latencyCount += 1;
  }
}

function getCacheMetrics() {
  const totalLookups = metrics.hits + metrics.misses;
  const hitRatio = totalLookups > 0
    ? Number((metrics.hits / totalLookups).toFixed(4))
    : 0;
  const avgReadMs = metrics.readDurationCount > 0
    ? Number((metrics.readDurationTotalMs / metrics.readDurationCount).toFixed(2))
    : 0;
  const avgWriteMs = metrics.writeDurationCount > 0
    ? Number((metrics.writeDurationTotalMs / metrics.writeDurationCount).toFixed(2))
    : 0;

  const rl = metrics.rateLimit;
  const avgRateLimitMs = rl.latencyCount > 0
    ? Number((rl.latencyTotalMs / rl.latencyCount).toFixed(2))
    : 0;

  return {
    hits: metrics.hits,
    misses: metrics.misses,
    bypasses: metrics.bypasses,
    writes: metrics.writes,
    invalidations: metrics.invalidations,
    invalidationFailures: metrics.invalidationFailures,
    redisErrors: metrics.redisErrors,
    commandTimeouts: metrics.commandTimeouts,
    mongoFallbacks: metrics.mongoFallbacks,
    oversizedSkipped: metrics.oversizedSkipped,
    coalescedRequests: metrics.coalescedRequests,
    rateLimitFallbacks: metrics.rateLimitFallbacks,
    hitRatio,
    avgReadMs,
    avgWriteMs,
    rateLimit: {
      totalChecks: rl.totalChecks,
      allowed: rl.allowed,
      blocked: rl.blocked,
      redisChecks: rl.redisChecks,
      fallbackChecks: rl.fallbackChecks,
      redisErrors: rl.redisErrors,
      avgLatencyMs: avgRateLimitMs,
      violationsByPolicy: { ...rl.violationsByPolicy },
    },
    scope: 'process-local',
  };
}

function resetCacheMetrics() {
  metrics = createEmptyMetrics();
}

module.exports = {
  recordMetric,
  recordReadDuration,
  recordWriteDuration,
  recordRateLimitOutcome,
  getCacheMetrics,
  resetCacheMetrics,
};
