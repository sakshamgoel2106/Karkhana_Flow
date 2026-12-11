/**
 * High-Speed In-Memory Cache with Single-Flight Deduplication & Per-Tenant Invalidation.
 * Cache keys and in-flight requests are isolated by company ID and permitted warehouse scope.
 */
class IntelligenceCache {
  constructor() {
    this.cache = new Map();
    this.inFlight = new Map();
    this.companyVersions = new Map();
  }

  buildScopePrefix(companyId, allowedWarehouseIds = null) {
    const companyKey = companyId ? companyId.toString() : 'global';
    if (Array.isArray(allowedWarehouseIds) && allowedWarehouseIds.length > 0) {
      const whKey = allowedWarehouseIds.map(id => id.toString()).sort().join(',');
      return `company:${companyKey}:wh:${whKey}`;
    }
    return `company:${companyKey}:wh:all`;
  }

  _getCompanyVersion(companyKey) {
    return this.companyVersions.get(companyKey) || 0;
  }

  _bumpCompanyVersion(companyKey) {
    this.companyVersions.set(companyKey, this._getCompanyVersion(companyKey) + 1);
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiry) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlSeconds = 120) {
    this.cache.set(key, {
      value,
      expiry: Date.now() + (ttlSeconds * 1000),
      timestamp: Date.now()
    });
  }

  invalidateCompany(companyId) {
    if (!companyId) return;
    const companyKey = companyId.toString();
    this._bumpCompanyVersion(companyKey);
    const prefix = `company:${companyKey}:`;
    this.invalidate(prefix);
  }

  invalidate(prefix = '') {
    if (!prefix) {
      this.cache.clear();
      this.inFlight.clear();
      for (const key of this.companyVersions.keys()) {
        this._bumpCompanyVersion(key);
      }
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
    for (const key of this.inFlight.keys()) {
      if (key.startsWith(prefix)) {
        this.inFlight.delete(key);
      }
    }
  }

  /**
   * Fetches cached result or executes computeFn with scoped in-flight deduplication.
   * Both cache hits and in-flight promises are isolated by the full scoped key.
   */
  async fetchOrCompute(key, computeFn, ttlSeconds = 120, forceRefresh = false, companyId = null) {
    const companyKey = companyId ? companyId.toString() : null;

    if (!forceRefresh) {
      const cached = this.get(key);
      if (cached !== null) {
        return {
          data: cached,
          fromCache: true,
          cachedAt: this.cache.get(key)?.timestamp || Date.now()
        };
      }

      if (this.inFlight.has(key)) {
        const result = await this.inFlight.get(key);
        return {
          data: result,
          fromCache: true,
          cachedAt: this.cache.get(key)?.timestamp || Date.now()
        };
      }
    }

    const startVersion = companyKey ? this._getCompanyVersion(companyKey) : null;

    const promise = (async () => {
      try {
        const result = await computeFn();
        // Only write to cache if this company's cache was not invalidated while in-flight
        if (!companyKey || this._getCompanyVersion(companyKey) === startVersion) {
          this.set(key, result, ttlSeconds);
        }
        return result;
      } finally {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      }
    })();

    this.inFlight.set(key, promise);
    const data = await promise;
    return { data, fromCache: false, cachedAt: Date.now() };
  }
}

const intelligenceCache = new IntelligenceCache();
module.exports = intelligenceCache;
