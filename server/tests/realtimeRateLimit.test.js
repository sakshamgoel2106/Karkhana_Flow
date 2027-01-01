const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const { io: ioClient } = require('socket.io-client');
const { getJwtSecret } = require('../config/env');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const { attachRealtime } = require('../sockets/server');
const { clearRateLimitsForTest } = require('../middleware/rateLimit.middleware');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');

jest.setTimeout(120000);

describe('Socket.IO Realtime Rate Limiting & Connection Caps', () => {
  let httpServer;
  let realtime;
  let baseUrl;
  let app;

  beforeAll(async () => {
    await connectTestDB();
  });

  beforeEach(async () => {
    clearRateLimitsForTest();
    app = express();
    app.locals.allowedOrigins = () => ['http://localhost:5173'];
    httpServer = http.createServer(app);
    realtime = attachRealtime(httpServer, app, {
      redis: null,
      enforceRateLimitInTest: true,
      maxConcurrentPerUser: 2,
    });
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (realtime) {
      await realtime.close();
      realtime = null;
    }
    if (httpServer?.listening) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    clearRateLimitsForTest();
    await clearTestDB();
  });

  afterAll(async () => {
    await disconnectTestDB();
  });

  function connectSocket(token, companyId) {
    return new Promise((resolve, reject) => {
      const sock = ioClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { origin: 'http://localhost:5173' },
        auth: { token, companyId: String(companyId) },
      });
      const timer = setTimeout(() => {
        sock.disconnect();
        reject(new Error('Socket connect timeout'));
      }, 5000);

      sock.once('connect', () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('connect_error', (err) => {
        clearTimeout(timer);
        sock.disconnect();
        reject(err);
      });
    });
  }

  test('enforces per-user concurrent socket cap, frees slot on disconnect, limits incoming client events, and never blocks outbound server notifications', async () => {
    const user = await User.create({
      name: 'Socket User',
      email: 'sockuser@example.com',
      password: 'Password123!',
      role: 'COMPANY_ADMIN',
      tokenVersion: 1,
    });
    const company = await Company.create({
      name: 'Socket Co',
      code: 'SOCK1',
      owner: user._id,
      createdBy: user._id,
    });
    await Membership.create({
      userId: user._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
      warehouseAccessMode: 'ALL',
    });

    const token = jwt.sign({ id: user._id, tv: 1 }, getJwtSecret(), { expiresIn: '1h' });

    const s1 = await connectSocket(token, company._id);
    const s2 = await connectSocket(token, company._id);

    // 3rd simultaneous socket for same user exceeds maxConcurrentPerUser=2
    let rejectedErr = null;
    try {
      await connectSocket(token, company._id);
    } catch (err) {
      rejectedErr = err;
    }
    expect(rejectedErr).not.toBeNull();
    expect(rejectedErr.data?.code).toBe('RATE_LIMITED');
    expect(Number(rejectedErr.data?.retryAfter)).toBeGreaterThanOrEqual(1);

    // Disconnecting s2 frees its slot so a new socket succeeds
    s2.disconnect();
    await new Promise((r) => setTimeout(r, 150));
    const s3 = await connectSocket(token, company._id);
    expect(s3.connected).toBe(true);

    // Flooding incoming client events triggers rate_limited without breaking outbound server push
    const rateLimitedEvents = [];
    const serverPushes = [];
    s1.on('rate_limited', (payload) => rateLimitedEvents.push(payload));
    s1.on('inventory.updated', (payload) => serverPushes.push(payload));

    for (let i = 0; i < 65; i += 1) {
      s1.emit('ping-custom', { i });
    }
    await new Promise((r) => setTimeout(r, 250));
    expect(rateLimitedEvents.length).toBeGreaterThanOrEqual(1);
    expect(rateLimitedEvents[0].code).toBe('RATE_LIMITED');

    // Outbound server notifications to the same company room are NEVER blocked by client socket limits
    await app.locals.publishChange({
      type: 'RECEIPT',
      company: String(company._id),
      stock: true,
      warehouses: [],
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(serverPushes.length).toBe(1);

    s1.disconnect();
    s3.disconnect();
  });
});
