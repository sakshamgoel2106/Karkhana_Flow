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
});

let metrics = createEmptyMetrics();

function recordMetric(key, delta = 1) {
  if (Object.prototype.hasOwnProperty.call(metrics, key)) {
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
  getCacheMetrics,
  resetCacheMetrics,
};
