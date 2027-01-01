# KarkhanaFlow Redis Cloud Setup Guide

## 1. Overview

Redis Cloud (`ioredis`) serves as an **optional, fault-tolerant performance layer** in KarkhanaFlow. MongoDB remains the authoritative source of truth for all inventory balances, ledger entries, invoices, payments, memberships, and RBAC checks. If Redis is disabled, misconfigured, unreachable, or degraded, KarkhanaFlow automatically falls back to MongoDB without blocking normal application workflows.

---

## 2. Backend Dependency

Installed in `server/package.json`:
- `ioredis` (`^6.2.0`) — using native connection URL initialization (`new Redis(REDIS_URL, options)`).

---

## 3. Environment Variables (Strictly Two Variables)

Configure only in backend runtime environment (`server/.env` locally or Vercel Backend Environment Variables). **Never expose Redis credentials via `VITE_*` frontend variables or commit them to GitHub.**

| Variable | Default | Description |
| :--- | :--- | :--- |
| `REDIS_ENABLED` | `false` | Master switch enabling Redis Cloud caching when set to `true` |
| `REDIS_URL` | `""` | Native `ioredis` connection URL (`redis://...` or `rediss://...` for TLS) |

All internal connection timeouts, retries, namespace prefixes (`karkhana`), cache schema version (`v1`), TTL caps, jitter percentage, max payload byte limits, and automatic distributed rate-limit enablement (`distributedRateLimitEnabled: true`) are maintained centrally in backend configuration ([redis.config.js](file:///e:/BIG%20PROJECTS/stock_sense/server/config/redis.config.js), [rateLimit.config.js](file:///e:/BIG%20PROJECTS/stock_sense/server/config/rateLimit.config.js), and [cache.ttl.js](file:///e:/BIG%20PROJECTS/stock_sense/server/services/cache/cache.ttl.js)).

---

## 4. Protocol Detection, TLS & Environment Separation

1. `redis://` vs `rediss://` is detected automatically from `REDIS_URL`.
2. When `rediss://` is used, strict TLS verification (`rejectUnauthorized: true`, SNI `servername`) is always enforced and never downgraded.
3. In production (`NODE_ENV=production` or `VERCEL_ENV=production`), non-loopback public hosts require `rediss://`; insecure `redis://` URLs are rejected safely by [redis.config.js](file:///e:/BIG%20PROJECTS/stock_sense/server/config/redis.config.js) and optional caching disables gracefully without failing MongoDB operations.
4. Cache namespaces are separated automatically using `NODE_ENV` and `VERCEL_ENV` (`development`, `preview`, `test`, `production`).

---

## 5. Local Development & Connectivity Verification

1. Add values to `server/.env` (never commit `server/.env`):
   ```env
   REDIS_ENABLED=true
   REDIS_URL=rediss://default:<password>@<redis-cloud-host>:<port>
   ```
2. Run the non-destructive connectivity check:
   ```bash
   cd server
   npm run redis:check
   ```
   This performs `PING`, isolated `SET` (with 30s expiration), `GET`, value verification, removes only its temporary probe key, and prints a sanitized summary without exposing `REDIS_URL` or passwords.

---

## 6. Vercel Deployment & Serverless Compatibility

- Configure `REDIS_ENABLED=true` and `REDIS_URL` cleanly per environment (`Development`, `Preview`, `Production`) in Vercel Project Settings.
- `server/app.js` triggers non-blocking warm initialization (`connectRedis().catch(() => {})`) after `dotenv` loading and configuration checks, reusing the singleton `ioredis` connection on warm serverless instances.
- Offline command queuing is disabled (`enableOfflineQueue: false`) so requests never hang during transient disconnects.
- Cache invalidations (`invalidateByMutation`) are awaited after MongoDB commits within the request lifecycle, avoiding background worker dependencies.
- Distributed Redis rate limiting (`distributedRateLimitEnabled: true` in `redis.config.js`) activates automatically whenever `REDIS_ENABLED=true` and `REDIS_URL` is configured, falling back to a bounded in-memory sliding-window store on transient Redis unavailability.

---

## 7. Instant Disable & Rollback Procedure

To disable Redis caching immediately without code changes or data loss:
1. Set `REDIS_ENABLED=false` in `server/.env` or Vercel Environment Variables.
2. Restart / redeploy the backend. All reads route directly to MongoDB automatically.
