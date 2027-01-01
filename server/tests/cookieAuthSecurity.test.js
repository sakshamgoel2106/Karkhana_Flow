const http = require('http');
const express = require('express');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const { AUTH_COOKIE_NAME } = require('../utils/authCookie');
const { attachRealtime } = require('../sockets/server');
const { connectTestDB, clearTestDB, disconnectTestDB } = require('./testDb');

jest.setTimeout(120000);

function extractCookiePair(setCookieHeaders, cookieName = AUTH_COOKIE_NAME) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
  for (const header of list) {
    if (header.startsWith(`${cookieName}=`)) {
      return header.split(';')[0];
    }
  }
  return null;
}

describe('HttpOnly Cookie Authentication, CSRF & Socket Cookie Handshake', () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await disconnectTestDB();
  });

  async function seedAdminWorkspace() {
    const user = await User.create({
      name: 'Cookie Admin',
      email: 'cookie-admin@example.com',
      password: 'Password123!',
      role: 'COMPANY_ADMIN',
      tokenVersion: 0,
    });
    const company = await Company.create({
      name: 'Cookie Corp',
      code: 'COOK1',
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
    await Warehouse.create({
      company: company._id,
      owner: user._id,
      name: 'Cookie WH',
      code: 'CKWH1',
      location: 'Delhi',
    });
    return { user, company };
  }

  test('login with cookie transport sets HttpOnly cookie, omits JSON token, enforces CSRF on mutations, and clears on logout', async () => {
    const { company } = await seedAdminWorkspace();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'KarkhanaFlow')
      .set('X-Auth-Transport', 'cookie')
      .send({ email: 'cookie-admin@example.com', password: 'Password123!' })
      .expect(200);

    // Raw JWT must NOT be leaked in response JSON when browser cookie transport is requested
    expect(loginRes.body.token).toBeUndefined();

    const setCookies = loginRes.headers['set-cookie'] || [];
    const authSetCookie = setCookies.find((c) => c.startsWith(`${AUTH_COOKIE_NAME}=`));
    expect(authSetCookie).toBeTruthy();
    expect(authSetCookie).toMatch(/HttpOnly/i);

    const cookiePair = extractCookiePair(setCookies);
    expect(cookiePair).toBeTruthy();

    // GET /auth/me authenticates cleanly via HttpOnly cookie alone
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookiePair)
      .set('x-company-id', String(company._id))
      .expect(200);
    expect(meRes.body.email).toBe('cookie-admin@example.com');

    // Mutation with cookie but WITHOUT X-Requested-With is rejected (CSRF protection)
    const csrfBlocked = await request(app)
      .post('/api/v1/products')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookiePair)
      .set('x-company-id', String(company._id))
      .send({ name: 'Pipe', sku: 'PIP-01', category: 'Hardware', unitOfMeasure: 'pcs' })
      .expect(403);
    expect(csrfBlocked.body.code).toBe('CSRF_VALIDATION_FAILED');

    // Mutation with cookie + X-Requested-With + allowlisted Origin succeeds
    await request(app)
      .post('/api/v1/products')
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'KarkhanaFlow')
      .set('Cookie', cookiePair)
      .set('x-company-id', String(company._id))
      .send({ name: 'Pipe', sku: 'PIP-01', category: 'Hardware', unitOfMeasure: 'pcs' })
      .expect(201);

    // Password change rotates cookie cleanly
    const pwRes = await request(app)
      .put('/api/v1/auth/password')
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'KarkhanaFlow')
      .set('X-Auth-Transport', 'cookie')
      .set('Cookie', cookiePair)
      .send({ currentPassword: 'Password123!', newPassword: 'NewPassword456!' })
      .expect(200);
    expect(pwRes.body.token).toBeUndefined();
    const rotatedCookie = extractCookiePair(pwRes.headers['set-cookie']);
    expect(rotatedCookie).toBeTruthy();

    // Old pre-rotation cookie is rejected as invalidated
    await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', cookiePair)
      .expect(401);

    // Rotated cookie works and logout clears it
    await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', rotatedCookie)
      .expect(200);

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'KarkhanaFlow')
      .set('Cookie', rotatedCookie)
      .expect(200);
    const clearedHeader = (logoutRes.headers['set-cookie'] || []).find((c) => c.startsWith(`${AUTH_COOKIE_NAME}=`));
    expect(clearedHeader).toMatch(/kf_auth=;/);
  });

  test('Socket.IO handshake authenticates via HttpOnly cookie without auth.token', async () => {
    const { company } = await seedAdminWorkspace();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Auth-Transport', 'cookie')
      .send({ email: 'cookie-admin@example.com', password: 'Password123!' })
      .expect(200);
    const cookiePair = extractCookiePair(loginRes.headers['set-cookie']);

    const sockApp = express();
    sockApp.locals.allowedOrigins = () => ['http://localhost:5173'];
    const httpServer = http.createServer(sockApp);
    const realtime = attachRealtime(httpServer, sockApp, { redis: null });

    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = httpServer.address().port;

    const sock = ioClient(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        origin: 'http://localhost:5173',
        cookie: cookiePair,
      },
      auth: { companyId: String(company._id) },
    });

    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket timeout')), 5000);
      sock.once('connect', () => {
        clearTimeout(t);
        resolve();
      });
      sock.once('connect_error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });

    expect(sock.connected).toBe(true);
    sock.disconnect();
    await realtime.close();
    await new Promise((resolve) => httpServer.close(resolve));
  });
});
