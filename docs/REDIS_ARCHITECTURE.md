# KarkhanaFlow Redis Caching & Security Architecture

## 1. Module Structure

- [redis.config.js](file:///e:/BIG%20PROJECTS/stock_sense/server/config/redis.config.js) — Reads `REDIS_ENABLED` and `REDIS_URL` dynamically, distinguishes `redis://` vs `rediss://`, enforces production TLS (`rejectUnauthorized: true`), separates `development`/`preview`/`test`/`production` namespaces via existing runtime env, and centralizes connection timeouts (`3000ms` connect, `500ms` command), retry limits (`1` per request), key prefix (`karkhana`), version (`v1`), and `distributedRateLimitEnabled: true`.
- [rateLimit.config.js](file:///e:/BIG%20PROJECTS/stock_sense/server/config/rateLimit.config.js) — Centralized HTTP and Socket.IO rate-limit policy table (`COARSE_IP`, `GENERAL_API`, auth/OTP/password policies, inventory/product/warehouse/purchase/invoice/payment/upload/export limits, Socket connect/auth/event limits, and `SOCKET_CONCURRENT_LIMIT_PER_USER = 5`).
- [redis.service.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/redis.service.js) — Singleton lazy `ioredis` URL client manager, shared `connectPromise` deduplication, bounded exponential backoff + jitter, 15s outage cooldown circuit breaker, `connect`/`ready`/`error`/`close`/`reconnecting`/`end` lifecycle handling, graceful shutdown (`server.js` + `testDb.js` teardown).
- [cache.constants.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.constants.js) — Canonical `CACHE_GROUPS`, module TTLs, mutation dependency graph (`MUTATION_INVALIDATION_MAP`), and sensitive parameter exclusions.
- [cache.keys.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.keys.js) — Canonical JSON serializer + SHA-256 hashing and verified RBAC/warehouse scope extractor.
- [cache.ttl.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.ttl.js) — Centralized TTL defaults (`300s` default, `3600s` max, `10%` jitter, `262144` max entry bytes) and bounded TTL jitter resolver.
- [cache.invalidation.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.invalidation.js) — Collision-resistant hex generation tokens per `(companyId, group)`, monotonic local epochs, and post-failure bypass safety windows.
- [cache.metrics.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.metrics.js) — Process-local counters (hits, misses, bypasses, writes, invalidations, invalidationFailures, redisErrors, commandTimeouts, mongoFallbacks, oversizedSkipped, coalescedRequests, rateLimitFallbacks, avgReadMs/avgWriteMs).
- [cache.service.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.service.js) — Cache-aside (`cacheRemember`), `cacheGet`, `cacheSet`, `cacheDelete`, envelope wrapping (preserving `[]`, `0`, `false`, `{}`), max payload byte guard, corrupt entry self-healing, and per-exact-key in-flight request coalescing.
- [cache.middleware.js](file:///e:/BIG%20PROJECTS/stock_sense/server/middleware/cache.middleware.js) — Controller response helper (`respondWithCache`) with `X-Cache` header and sanitized admin diagnostics (`getSanitizedCacheDiagnostics`).
- [rateLimit.middleware.js](file:///e:/BIG%20PROJECTS/stock_sense/server/middleware/rateLimit.middleware.js) — Atomic Lua sliding-window distributed rate limiter using authoritative Redis `TIME` under an isolated namespace (`{prefix}:{env}:ratelimit:{sha256}`), emitting standard `Retry-After` and `RateLimit-*` headers with bounded in-memory fallback (`IN_MEMORY_MAX_BUCKETS = 5000`).

---

## 2. Cache Key & Multi-Tenant Isolation Design

Format:
```text
{CACHE_KEY_PREFIX}:{NODE_ENV}:{CACHE_VERSION}:company:{companyId}:{module}:{resource}:{scopeHash}:{queryHash}:g{generation}
```

Verified `scopeHash` components (`buildVerifiedRequestScope`):
- Verified `req.company._id` (from `protect()` + `Membership` + `requireCompany()`, never untrusted client headers)
- Normalized `role` (`COMPANY_ADMIN` | `MANAGER` | `WORKER`)
- Warehouse access mode explicitly distinguishing `ALL` vs `SELECTED` (`SELECTED` with `[]` warehouses hashes separately from `ALL`)
- Sorted permitted warehouse IDs (`allowedWarehouseIds`)
- Relevant permission flags (e.g., `valuation.view`, `payments.view`, operation view flags)
- Optional `userId` when responses are user-specific

---

## 3. Cache-Aside & Stampede Prevention Flow

1. `protect`, `requireCompany`, `requirePermission` / `requireOperationPermission`, and controller warehouse checks establish authoritative access.
2. `buildVerifiedRequestScope(req)` extracts the isolation scope; if incomplete or non-`ACTIVE`, caching bypasses cleanly (`BYPASS`).
3. `resolveGroupGeneration(companyId, group)` reads the current hex generation token (or atomically initializes a fresh random token via `SET NX EX` on cold miss/eviction so old generation keys never resurrect).
4. `cacheGet(key)` checks Redis; valid envelope hits return with `X-Cache: HIT`.
5. Misses coalesce in `inFlightRequests` strictly keyed by the **exact authorized full cache key** (never shared across different companies, roles, or warehouse scopes).
6. Loader executes MongoDB query **at most once**.
7. Before `cacheSet`, `getLocalEpoch(companyId, group)` is re-checked: if a mutation invalidated that group while MongoDB was executing, stale pre-mutation data refuses to populate the new generation cache.

---

## 4. Failure & Outage Resilience

- **Redis disabled / unreachable / timeout:** Read operations fall back directly to MongoDB without executing loaders twice or throwing 5xx errors; Redis enters bounded 15s cooldown.
- **Invalidation failure after DB commit:** Committed MongoDB writes are never reported as failed; `invalidationFailures` increments, `localEpochs` advances, a safety bypass window activates for `(companyId, group)` until Redis invalidation recovers or group TTL expires, and `pendingRedisBumps` flushes opportunistically on reconnect.
- **Corrupted cache entry / OOM:** Corrupt payloads trigger self-healing `DEL` + clean MongoDB fallback; oversized payloads (> `CACHE_MAX_ENTRY_BYTES`) skip cleanly without crashing.
- **Zero global `KEYS *` / `FLUSHDB` / `FLUSHALL`:** All invalidation runs in $O(1)$ per mutated group via generation token rotation.

---

## 5. Admin Health Diagnostics

`GET /api/v1/companies/system-health` (protected by `protect`, `requireCompany`, `requirePermission('company.viewSettings')` — `COMPANY_ADMIN` only) returns sanitized Redis status and `process-local` cache metrics with zero secrets, URLs, cache keys, or tenant data.
