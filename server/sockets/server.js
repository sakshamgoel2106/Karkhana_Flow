const crypto = require('crypto');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const connectDB = require('../config/db');
const { protect, getWarehouseScope } = require('../middleware/auth.middleware');
const { hasPermission, resolveOperationPermission } = require('../utils/permissionService');
const { resolveCacheEnvironment, getRedisConfig } = require('../config/redis.config');
const { RATE_LIMIT_POLICIES, SOCKET_CONCURRENT_LIMIT_PER_USER } = require('../config/rateLimit.config');
const { evaluateRateLimit, extractClientIp } = require('../middleware/rateLimit.middleware');
const { getRedisClient, connectRedis } = require('../services/redis.service');
const { extractAuthCookieToken } = require('../utils/authCookie');
const Membership = require('../models/Membership');
const User = require('../models/User');

const companyRoom = (id) => `company:${id}`;
const userRoom = (company, user) => `${companyRoom(company)}:user:${user}`;
const scopeKey = (m) =>
  JSON.stringify([
    String(m._id),
    m.role,
    m.warehouseAccessMode,
    (m.warehouseIds || []).map(String).sort(),
  ]);

function shouldEnforceSocketRateLimits(enforceInTest = false) {
  if (process.env.NODE_ENV !== 'test') return true;
  return Boolean(enforceInTest || process.env.ENABLE_RATE_LIMIT_IN_TEST === '1');
}

function buildSocketConnKey(userId) {
  const cfg = getRedisConfig();
  const userHash = crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 24);
  return `${cfg.cache.keyPrefix}:${cfg.nodeEnv}:socketconn:u:${userHash}`;
}

async function claimUserConnectionSlot(io, userId, socketId, expiresMs, maxConcurrent) {
  const cfg = getRedisConfig();
  const client = cfg.rateLimitEnabled ? (getRedisClient() || (await connectRedis())) : null;

  if (client && typeof client.zremrangebyscore === 'function' && typeof client.zcard === 'function') {
    const connKey = buildSocketConnKey(userId);
    const now = Date.now();
    try {
      await client.zremrangebyscore(connKey, '-inf', now);
      const activeCount = await client.zcard(connKey);
      if (activeCount >= maxConcurrent) {
        return { allowed: false, count: activeCount, viaRedis: true };
      }
      const memberExpiry = Math.max(now + 60000, Math.min(expiresMs || now + 3600000, now + 86400000));
      await client.zadd(connKey, memberExpiry, socketId);
      await client.pexpire(connKey, 86400000);
      return { allowed: true, count: activeCount + 1, viaRedis: true, connKey };
    } catch {
      // Fallback cleanly to local socket tracking on transient Redis failure
    }
  }

  let localCount = 0;
  for (const s of io.sockets.sockets.values()) {
    if (String(s.data?.user || '') === String(userId) && s.id !== socketId) {
      localCount += 1;
    }
  }
  return {
    allowed: localCount < maxConcurrent,
    count: localCount + 1,
    viaRedis: false,
  };
}

async function releaseUserConnectionSlot(userId, socketId) {
  const cfg = getRedisConfig();
  if (!cfg.rateLimitEnabled) return;
  const client = getRedisClient();
  if (!client || typeof client.zrem !== 'function') return;
  try {
    await client.zrem(buildSocketConnKey(userId), socketId);
  } catch {
    // Non-blocking cleanup
  }
}

function createSocketAuthMiddleware({ enforceRateLimitInTest = false, maxConcurrentPerUser = SOCKET_CONCURRENT_LIMIT_PER_USER, io } = {}) {
  // Reuse the existing JWT, token version, membership and company checks.
  // Accepts HttpOnly cookie from browser handshakes or explicit token for API/test clients.
  return async function authorize(socket, next) {
    const { token: handshakeToken, companyId } = socket.handshake.auth || {};
    const cookieToken = extractAuthCookieToken(socket.request);
    const token =
      typeof handshakeToken === 'string' && handshakeToken.trim()
        ? handshakeToken.trim()
        : cookieToken;
    socket.handshake.auth = {};
    const denied = (code, extra = {}) =>
      next(Object.assign(new Error(extra.message || 'Connection unavailable'), { data: { code, ...extra } }));

    if (shouldEnforceSocketRateLimits(enforceRateLimitInTest)) {
      const ip = extractClientIp(socket.request);
      const authPolicy = RATE_LIMIT_POLICIES.SOCKET_AUTH;
      const safeCo = typeof companyId === 'string' && /^[a-f0-9]{24}$/i.test(companyId) ? companyId : 'invalid';
      const outcome = await evaluateRateLimit({
        key: `policy:${authPolicy.name}:ip:${ip}:co:${safeCo}`,
        policy: authPolicy.name,
        windowMs: authPolicy.windowMs,
        max: authPolicy.max,
      });
      if (!outcome.allowed) {
        return denied('RATE_LIMITED', {
          message: authPolicy.message,
          retryAfter: outcome.retryAfterSec,
        });
      }
    }

    if (
      typeof token !== 'string' ||
      token.length > 8192 ||
      typeof companyId !== 'string' ||
      !/^[a-f0-9]{24}$/i.test(companyId)
    ) {
      return denied('ACCESS');
    }

    try {
      await connectDB();
      const req = {
        headers: {
          authorization: `Bearer ${token}`,
          'x-company-id': companyId,
        },
      };
      await new Promise((resolve, reject) =>
        protect(req, {}, (error) => (error ? reject(error) : resolve()))
      );
      const claims = jwt.decode(token); // signature and expiration verified by protect()
      if (
        !Number.isFinite(claims?.exp) ||
        req.membership?.status !== 'ACTIVE' ||
        !req.company ||
        (claims.tv ?? 0) !== (req.user.tokenVersion ?? 0)
      ) {
        return denied('ACCESS');
      }

      if (shouldEnforceSocketRateLimits(enforceRateLimitInTest) && io) {
        const slot = await claimUserConnectionSlot(
          io,
          req.user._id,
          socket.id,
          claims.exp * 1000,
          maxConcurrentPerUser
        );
        if (!slot.allowed) {
          return denied('RATE_LIMITED', {
            message: 'Too many open real-time connections for your account. Close unused tabs and try again.',
            retryAfter: 15,
          });
        }
      }

      socket.data = {
        company: String(req.company._id),
        user: String(req.user._id),
        version: req.user.tokenVersion ?? 0,
        expires: claims.exp * 1000,
        scope: scopeKey(req.membership),
      };
      return next();
    } catch (err) {
      return denied([401, 403].includes(err.statusCode) ? 'ACCESS' : 'TEMPORARY');
    }
  };
}

function revoke(socket) {
  socket.emit('workspace.revalidate');
  socket.disconnect(true);
}

// Recheck active membership and session in two batched reads per receiving instance.
// Never trust a previous room assignment as current authorization.
async function deliver(io, change) {
  const { company, type, warehouses = [], stock, user } = change;
  const room = type === 'ACCESS' ? userRoom(company, user) : companyRoom(company);
  const sockets = await io.local.in(room).fetchSockets();
  if (!sockets.length) return;
  if (type === 'ACCESS') return sockets.forEach(revoke);

  const permission = resolveOperationPermission(type, 'view');
  const ids = [...new Set(sockets.map((s) => s.data.user))];
  const [members, users] = await Promise.all([
    Membership.find({ companyId: company, userId: { $in: ids }, status: 'ACTIVE' })
      .select('userId status role warehouseIds warehouseAccessMode')
      .lean(),
    User.find({ _id: { $in: ids } }).select('tokenVersion').lean(),
  ]);

  const byUser = new Map(members.map((m) => [String(m.userId), m]));
  const versions = new Map(users.map((u) => [String(u._id), u.tokenVersion ?? 0]));

  for (const socket of sockets) {
    const session = socket.data;
    const member = byUser.get(session.user);
    if (
      !member ||
      session.expires <= Date.now() ||
      session.version !== versions.get(session.user) ||
      scopeKey(member) !== session.scope
    ) {
      revoke(socket);
      continue;
    }

    const subject = { membership: member };
    const scope = getWarehouseScope(subject);
    if (scope.isRestricted && !warehouses.some((wid) => scope.allowedSet.has(wid))) {
      continue;
    }

    // Outbound server notifications do not pass through incoming client socket.use limits.
    if (permission && hasPermission(subject, permission)) {
      socket.emit('operations.updated');
    }
    if (stock && hasPermission(subject, 'inventory.view')) {
      socket.emit('inventory.updated');
    }
  }
}

function attachRealtime(server, app, { redis, namespace, enforceRateLimitInTest = false, maxConcurrentPerUser = SOCKET_CONCURRENT_LIMIT_PER_USER } = {}) {
  const io = new Server(server, {
    transports: ['websocket'],
    serveClient: false,
    maxHttpBufferSize: 16384,
    allowRequest(req, done) {
      const rawOrigin = req.headers.origin;
      const origin = typeof rawOrigin === 'string' ? rawOrigin.trim().replace(/\/+$/, '') : '';
      const allowed = typeof app.locals.allowedOrigins === 'function' ? app.locals.allowedOrigins() : [];
      if (!origin || !allowed.includes(origin)) {
        return done(null, false);
      }
      if (!shouldEnforceSocketRateLimits(enforceRateLimitInTest)) {
        return done(null, true);
      }

      const ip = extractClientIp(req);
      const connectPolicy = RATE_LIMIT_POLICIES.SOCKET_CONNECT;
      evaluateRateLimit({
        key: `policy:${connectPolicy.name}:ip:${ip}`,
        policy: connectPolicy.name,
        windowMs: connectPolicy.windowMs,
        max: connectPolicy.max,
      })
        .then((outcome) => {
          if (!outcome.allowed) {
            return done('Rate limit exceeded', false);
          }
          return done(null, true);
        })
        .catch(() => done(null, true));
    },
  });

  io.use(
    createSocketAuthMiddleware({
      enforceRateLimitInTest,
      maxConcurrentPerUser,
      io,
    })
  );

  io.on('connection', (socket) => {
    const { company, user, expires } = socket.data;
    socket.join([companyRoom(company), userRoom(company, user)]);
    let timer;
    const expire = () => {
      if (Date.now() >= expires) return revoke(socket);
      timer = setTimeout(expire, Math.min(2147483647, expires - Date.now()));
      timer.unref?.();
    };

    // Enforce per-user incoming client event limits (never affects outbound server emits)
    socket.use(async ([eventName], next) => {
      if (!shouldEnforceSocketRateLimits(enforceRateLimitInTest)) {
        return next();
      }
      const evPolicy = RATE_LIMIT_POLICIES.SOCKET_EVENT;
      const outcome = await evaluateRateLimit({
        key: `policy:${evPolicy.name}:co:${company}:u:${user}`,
        policy: evPolicy.name,
        windowMs: evPolicy.windowMs,
        max: evPolicy.max,
      });
      if (!outcome.allowed) {
        socket.emit('rate_limited', {
          code: 'RATE_LIMITED',
          retryAfter: outcome.retryAfterSec,
          event: String(eventName || '').slice(0, 32),
        });
        return next(new Error(evPolicy.message));
      }
      return next();
    });

    socket.once('disconnect', () => {
      clearTimeout(timer);
      releaseUserConnectionSlot(user, socket.id).catch(() => {});
    });
    expire();
  });

  let pub;
  let sub;
  if (redis) {
    const { createAdapter } = require('@socket.io/redis-adapter');
    const { relayConnections } = require('./redis');
    ({ pub, sub } = relayConnections(redis));
    const environment = resolveCacheEnvironment(process.env);
    io.adapter(
      createAdapter(pub, sub, {
        key: namespace || `kf-socket-${environment}`,
        requestsTimeout: 900,
      })
    );
    // A node relays only internal change descriptors. Every peer filters its
    // own local recipients using current database permissions.
    io.on('kf-change', async (change, acknowledge) => {
      try {
        await deliver(io, change);
        acknowledge(true);
      } catch {
        acknowledge(false);
      }
    });
  }

  app.locals.publishChange = async (change) => {
    const tasks = [deliver(io, change)];
    if (pub?.status === 'ready' && sub?.status === 'ready') {
      tasks.push(
        io.serverSideEmitWithAck('kf-change', change).then((results) => {
          if (results.includes(false)) throw new Error('Peer declined event');
        })
      );
    }
    let timer;
    try {
      await Promise.race([
        Promise.all(tasks),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Delivery timeout')), 1200);
          timer.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    io,
    pub,
    sub,
    async close() {
      delete app.locals.publishChange;
      await io.close();
      sub?.disconnect();
      pub?.disconnect();
    },
  };
}

module.exports = { attachRealtime };
