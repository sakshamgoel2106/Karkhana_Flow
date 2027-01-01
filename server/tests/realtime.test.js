require('./setupEnv');
const http = require('node:http');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');
const request = require('supertest');
const app = require('../app');
const { attachRealtime } = require('../sockets/server');
const { redisOptions, relayConnections } = require('../sockets/redis');
const { operationChanged } = require('../sockets/events');
const { connectTestDB, disconnectTestDB } = require('./testDb');
const {
  __setCacheClientOverrideForTests,
  __resetCacheStateForTests,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests, getRedisClient } = require('../services/redis.service');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Stock = require('../models/Stock');

jest.setTimeout(90000);
const connections = [];
const servers = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const origin = 'http://localhost:5173';
const token = (user) =>
  jwt.sign({ id: user._id, tv: 0 }, process.env.JWT_SECRET, { expiresIn: '10m' });

let admin, worker, a, b, wh1, wh2, product, address, membership;

function createInMemoryRedisAdapter() {
  const store = new Map();
  return {
    status: 'ready',
    store,
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ...args) {
      const nx = args.some((arg) => String(arg).toUpperCase() === 'NX');
      if (nx && store.has(key)) return null;
      store.set(key, { value, expiresAt: null });
      return 'OK';
    },
    async del(key) {
      store.delete(key);
      return 1;
    },
  };
}

async function start(target, options) {
  const httpServer = http.createServer(target);
  const live = attachRealtime(httpServer, target, options);
  servers.push(live);
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  return { address: `http://127.0.0.1:${httpServer.address().port}`, live };
}

function client(user, company, url = address, clientOrigin = origin) {
  const socket = io(url, {
    auth: { token: token(user), companyId: String(company._id) },
    extraHeaders: { Origin: clientOrigin },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    autoConnect: false,
  });
  connections.push(socket);
  return socket;
}

async function waitFor(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ${event}`)),
      5000
    );
    socket.once(event, (...args) => {
      clearTimeout(timer);
      resolve(args);
    });
  });
}

async function connect(socket) {
  const ready = waitFor(socket, 'connect');
  socket.connect();
  await ready;
  return socket;
}

const headers = () => ({
  Authorization: `Bearer ${token(admin)}`,
  'x-company-id': String(a._id),
});

beforeAll(async () => {
  await connectTestDB();
  admin = await User.create({
    name: 'Admin',
    email: 'admin@live.test',
    password: 'TestPass1!',
  });
  worker = await User.create({
    name: 'Worker',
    email: 'worker@live.test',
    password: 'TestPass1!',
  });
  a = await Company.create({ name: 'First', code: 'LIVEA', createdBy: admin._id });
  b = await Company.create({ name: 'Second', code: 'LIVEB', createdBy: admin._id });
  const base = { company: a._id, owner: admin._id };
  wh1 = await Warehouse.create({ ...base, name: 'North', code: 'NORTH' });
  wh2 = await Warehouse.create({ ...base, name: 'South', code: 'SOUTH' });
  product = await Product.create({ ...base, name: 'Cups', sku: 'CUPS-1' });
  for (const company of [a, b]) {
    await Membership.create({
      userId: admin._id,
      companyId: company._id,
      role: 'COMPANY_ADMIN',
      status: 'ACTIVE',
    });
  }
  membership = await Membership.create({
    userId: worker._id,
    companyId: a._id,
    role: 'WORKER',
    status: 'ACTIVE',
    warehouseAccessMode: 'SELECTED',
    warehouseIds: [wh1._id],
  });
  address = (await start(app)).address;
});

afterEach(async () => {
  connections.splice(0).forEach((s) => s.disconnect());
  __resetCacheStateForTests();
  await __resetRedisStateForTests();
});

afterAll(async () => {
  for (const live of servers) await live.close();
  await disconnectTestDB();
});

test('handshake requires an allowed origin, valid session and active explicit workspace', async () => {
  const invalid = client(worker, a);
  invalid.auth.token = 'invalid';
  const missing = client(worker, a);
  delete missing.auth.companyId;
  for (const socket of [
    invalid,
    missing,
    client(worker, b),
    client(worker, a, address, 'https://other.invalid'),
  ]) {
    const denied = waitFor(socket, 'connect_error');
    socket.connect();
    await denied;
    expect(socket.connected).toBe(false);
  }
});

test('committed receipt invalidates warm Redis cache BEFORE notifying authorized screens only', async () => {
  __setCacheClientOverrideForTests(createInMemoryRedisAdapter());

  // Warm stock cache cleanly for WH1 (empty initially -> 0 records)
  const coldStock = await request(app).get(`/api/v1/inventory/stock?warehouse=${wh1._id}`).set(headers());
  expect(coldStock.status).toBe(200);
  expect(coldStock.headers['x-cache']).toBe('MISS');
  expect(coldStock.body).toEqual([]);

  const warmStock = await request(app).get(`/api/v1/inventory/stock?warehouse=${wh1._id}`).set(headers());
  expect(warmStock.headers['x-cache']).toBe('HIT');
  expect(warmStock.body).toEqual([]);

  const [owner, restricted, other] = await Promise.all([
    connect(client(admin, a)),
    connect(client(worker, a)),
    connect(client(admin, b)),
  ]);
  const stockEvent = jest.fn();
  const wrong = jest.fn();
  other.onAny(wrong);
  owner.on('inventory.updated', stockEvent);

  const receive = (wh) =>
    request(app)
      .post('/api/v1/inventory/operations')
      .set(headers())
      .send({
        type: 'RECEIPT',
        destinationWarehouse: wh._id,
        items: [{ product: product._id, quantity: 50 }],
      });
  const validate = (id) =>
    request(app).post(`/api/v1/inventory/operations/${id}/validate`).set(headers());

  const changed = waitFor(owner, 'operations.updated');
  const draft = await receive(wh1);
  expect(draft.status).toBe(201);
  await changed;
  expect(stockEvent).not.toHaveBeenCalled();

  const updated = waitFor(restricted, 'inventory.updated');
  const ownerUpdated = waitFor(owner, 'inventory.updated');
  expect((await validate(draft.body._id)).status).toBe(200);
  expect(await updated).toEqual([]);
  await ownerUpdated;

  // Immediately upon receiving inventory.updated, Redis cache MUST NOT return stale empty balance!
  const refreshedStock = await request(app)
    .get(`/api/v1/inventory/stock?warehouse=${wh1._id}`)
    .set(headers());
  expect(refreshedStock.status).toBe(200);
  expect(refreshedStock.headers['x-cache']).toBe('MISS');
  expect(refreshedStock.body).toHaveLength(1);
  expect(refreshedStock.body[0].quantity).toBe(50);

  expect((await Stock.findOne({ warehouse: wh1._id, company: a._id })).quantity).toBe(50);
  expect((await validate(draft.body._id)).status).toBeGreaterThanOrEqual(400);

  const hidden = jest.fn();
  restricted.onAny(hidden);
  const second = await receive(wh2);
  const ownerAgain = waitFor(owner, 'inventory.updated');
  expect((await validate(second.body._id)).status).toBe(200);
  await ownerAgain;
  await pause(80);
  expect(stockEvent).toHaveBeenCalledTimes(2);
  expect(hidden).not.toHaveBeenCalled();
  expect(wrong).not.toHaveBeenCalled();
});

test('a suspended member is disconnected and cannot resume the workspace', async () => {
  const employee = await connect(client(worker, a));
  const changed = waitFor(employee, 'workspace.revalidate');
  const disconnected = waitFor(employee, 'disconnect');
  const res = await request(app)
    .put(`/api/v1/companies/members/${membership._id}/status`)
    .set(headers())
    .send({ status: 'SUSPENDED' });
  expect(res.status).toBe(200);
  await changed;
  await disconnected;
  const denied = waitFor(employee, 'connect_error');
  employee.connect();
  await denied;
  expect(employee.connected).toBe(false);
});

test('a delivery failure does not reject an already committed operation', async () => {
  const req = {
    app: {
      locals: {
        publishChange: async () => {
          throw Error('offline');
        },
      },
    },
    company: a,
  };
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await expect(
      operationChanged(req, { type: 'RECEIPT', destinationWarehouse: wh1._id }, true)
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

test('relay validates REDIS_ENABLED/REDIS_URL, enforces production TLS, and separates pub/sub from cache client', () => {
  const disabled = {
    REDIS_ENABLED: 'false',
    REDIS_URL: 'rediss://default:secret@cache.example.test:1234',
  };
  expect(redisOptions(disabled)).toBeUndefined();

  const insecureProd = {
    NODE_ENV: 'production',
    REDIS_ENABLED: 'true',
    REDIS_URL: 'redis://default:secret@cache.example.test:1234',
  };
  expect(() => redisOptions(insecureProd)).toThrow(/rediss:\/\//);

  const secureProd = {
    NODE_ENV: 'production',
    REDIS_ENABLED: 'true',
    REDIS_URL: 'rediss://default:secret@cache.example.test:1234',
  };
  expect(redisOptions(secureProd)).toMatchObject({
    url: secureProd.REDIS_URL,
    tlsEnabled: true,
    tls: { servername: 'cache.example.test', rejectUnauthorized: true },
  });

  // Verify relayConnections creates two dedicated pub/sub clients independent of singleton cache client
  const { pub, sub } = relayConnections({
    host: '127.0.0.1',
    port: 1,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  expect(pub).not.toBe(sub);
  expect(pub).not.toBe(getRedisClient());
  sub.disconnect();
  pub.disconnect();
});

test('a Redis outage still permits local live delivery', async () => {
  const host = require('express')();
  host.locals.allowedOrigins = () => [origin];
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const node = await start(host, {
      redis: { host: '127.0.0.1', port: 1, retryStrategy: () => null },
    });
    const socket = await connect(client(admin, a, node.address));
    const received = waitFor(socket, 'inventory.updated');
    await host.locals.publishChange({
      company: String(a._id),
      warehouses: [String(wh1._id)],
      type: 'RECEIPT',
      stock: true,
    });
    expect(await received).toEqual([]);
  } finally {
    warn.mockRestore();
  }
});

// Only an explicitly selected, isolated loopback Redis is eligible for this test.
const url = process.env.SOCKET_TEST_REDIS_URL;
const crossNode = /^redis:\/\/127\.0\.0\.1:\d+$/.test(url || '') ? test : test.skip;
crossNode('two servers relay a stock change via Redis and recheck company scope locally', async () => {
  const options = {
    redis: redisOptions({ REDIS_ENABLED: 'true', REDIS_URL: url }),
    namespace: `kf-test-${randomUUID()}`,
  };
  const express = require('express');
  const make = () => {
    const host = express();
    host.locals.allowedOrigins = () => [origin];
    return host;
  };
  const source = make();
  const first = await start(source, options);
  const peer = await start(make(), options);
  for (const live of [first.live, peer.live]) {
    for (const connection of [live.pub, live.sub]) {
      if (connection.status !== 'ready') await once(connection, 'ready');
    }
  }
  const socket = await connect(client(admin, a, peer.address));
  const other = await connect(client(admin, b, peer.address));
  const wrong = jest.fn();
  other.onAny(wrong);
  const received = waitFor(socket, 'inventory.updated');
  await source.locals.publishChange({
    company: String(a._id),
    warehouses: [String(wh1._id)],
    type: 'RECEIPT',
    stock: true,
  });
  expect(await received).toEqual([]);
  expect(wrong).not.toHaveBeenCalled();
});
