/**
 * Reproducible isolated endpoint cache benchmark.
 * Uses MongoMemoryReplSet + Express Supertest against isolated fixtures.
 * Never touches production MongoDB or production Redis.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'karkhana-flow-benchmark-jwt-2026';

const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../app');
const User = require('../models/User');
const Company = require('../models/Company');
const Membership = require('../models/Membership');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const Stock = require('../models/Stock');
const StockLayer = require('../models/StockLayer');
const Invoice = require('../models/Invoice');
const { connectTestDB, disconnectTestDB } = require('../tests/testDb');
const {
  __setCacheClientOverrideForTests,
  __resetCacheStateForTests,
  getCacheMetrics,
  resetCacheMetrics,
} = require('../services/cache/cache.service');
const { __resetRedisStateForTests } = require('../services/redis.service');

function createInMemoryRedisAdapter({ failAll = false } = {}) {
  const store = new Map();
  return {
    status: 'ready',
    async get(key) {
      if (failAll) throw Object.assign(new Error('Simulated Redis outage'), { code: 'ECONNREFUSED' });
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ...args) {
      if (failAll) throw Object.assign(new Error('Simulated Redis outage'), { code: 'ECONNREFUSED' });
      let ttlSec = null;
      let nx = false;
      for (let i = 0; i < args.length; i += 1) {
        if (String(args[i]).toUpperCase() === 'EX') ttlSec = Number(args[i + 1]);
        if (String(args[i]).toUpperCase() === 'NX') nx = true;
      }
      if (nx && store.has(key)) return null;
      store.set(key, {
        value,
        expiresAt: ttlSec ? Date.now() + ttlSec * 1000 : null,
      });
      return 'OK';
    },
    async del(key) {
      store.delete(key);
      return 1;
    },
  };
}

function summarizeDurations(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = Number((sum / sorted.length).toFixed(2));
  const mid = Math.floor(sorted.length / 2);
  const median = Number(
    (sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]).toFixed(2)
  );
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  const p95 = Number(sorted[p95Idx].toFixed(2));
  return { avgMs: avg, medianMs: median, p95Ms: p95 };
}

async function seedIsolatedBenchmarkFixtures() {
  const user = await User.create({
    name: 'Bench Admin',
    email: 'bench-admin@karkhana.local',
    password: 'Password123!',
    role: 'ADMIN',
  });
  const company = await Company.create({
    name: 'Bench Industries',
    code: 'BENCH01',
    createdBy: user._id,
  });
  await Membership.create({
    userId: user._id,
    companyId: company._id,
    role: 'COMPANY_ADMIN',
    status: 'ACTIVE',
    warehouseAccessMode: 'ALL',
    warehouseIds: [],
  });
  const warehouse = await Warehouse.create({
    company: company._id,
    owner: user._id,
    name: 'Bench Hub',
    code: 'WH-BENCH-01',
    isActive: true,
  });
  const supplier = await Supplier.create({
    company: company._id,
    owner: user._id,
    name: 'Bench Supplier Co',
    code: 'SUP-BENCH-01',
    status: 'ACTIVE',
  });

  const products = [];
  for (let i = 0; i < 40; i += 1) {
    const p = await Product.create({
      company: company._id,
      owner: user._id,
      name: `Bench Product ${i + 1}`,
      sku: `BNCH-${String(i + 1).padStart(3, '0')}`,
      category: `Category ${(i % 5) + 1}`,
      costPrice: 120 + i,
      prices: [{ currency: 'INR', amount: 200 + i * 5 }],
      unitOfMeasure: 'Units',
    });
    products.push(p);
    await Stock.create({
      company: company._id,
      owner: user._id,
      product: p._id,
      warehouse: warehouse._id,
      quantity: 25 + i,
    });
    await StockLayer.create({
      company: company._id,
      owner: user._id,
      product: p._id,
      warehouse: warehouse._id,
      originalQuantity: 25 + i,
      remainingQuantity: 25 + i,
      unitCost: 120 + i,
      receivedAt: new Date(Date.now() - (i + 1) * 5 * 86400000),
    });
  }

  for (let i = 0; i < 25; i += 1) {
    await Invoice.create({
      company: company._id,
      owner: user._id,
      createdBy: user._id,
      sourceWarehouse: warehouse._id,
      invoiceNumber: `INV-BENCH-${String(i + 1).padStart(4, '0')}`,
      invoiceDate: new Date(),
      dueDate: new Date(Date.now() + 15 * 86400000),
      customer: { name: `Customer ${i + 1}` },
      items: [{
        product: products[i % products.length]._id,
        name: products[i % products.length].name,
        quantity: 2,
        unitPrice: 250,
        taxRate: 18,
        lineTotal: 590,
      }],
      subtotal: 500,
      totalAmount: 590,
      paidAmount: i % 2 === 0 ? 590 : 200,
      payments: [{
        receiptNumber: `RC-${i + 1}`,
        amount: i % 2 === 0 ? 590 : 200,
        paymentDate: new Date(),
        paymentMethod: 'UPI',
        status: 'SUCCESS',
      }],
      status: i % 2 === 0 ? 'PAID' : 'PARTIALLY_PAID',
    });
  }

  const token = jwt.sign({ id: user._id, tv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return { token, companyId: String(company._id), warehouseId: String(warehouse._id), supplierId: String(supplier._id) };
}

async function runScenario(label, token, companyId, endpoint) {
  const iterations = 10;
  const durations = [];
  let baselineJson = null;
  let errors = 0;

  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now();
    const res = await request(app)
      .get(endpoint)
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', companyId);
    durations.push(performance.now() - start);
    if (res.statusCode !== 200) errors += 1;
    if (i === 0) baselineJson = JSON.stringify(res.body);
  }

  return {
    mode: label,
    endpoint,
    iterations,
    errors,
    ...summarizeDurations(durations),
    baselineJson,
  };
}

async function main() {
  await connectTestDB();
  try {
    const { token, companyId, warehouseId, supplierId } = await seedIsolatedBenchmarkFixtures();
    const endpoints = [
      '/api/v1/products/categories',
      '/api/v1/products',
      `/api/v1/warehouses/${warehouseId}/summary`,
      `/api/v1/suppliers/${supplierId}/summary`,
      '/api/v1/invoices/stats',
      '/api/v1/inventory/aging',
      '/api/v1/inventory/valuation?detailed=true',
    ];

    const report = [];
    for (const ep of endpoints) {
      // 1. Redis Disabled
      __resetCacheStateForTests();
      await __resetRedisStateForTests();
      const disabledRes = await runScenario('REDIS_DISABLED', token, companyId, ep);

      // 2. Cold Cache (first request with warm adapter)
      __resetCacheStateForTests();
      const adapter = createInMemoryRedisAdapter();
      __setCacheClientOverrideForTests(adapter);
      const coldStart = performance.now();
      const coldRes = await request(app)
        .get(ep)
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', companyId);
      const coldMs = Number((performance.now() - coldStart).toFixed(2));

      // 3. Warm Cache (subsequent cached reads)
      const warmRes = await runScenario('WARM_CACHE', token, companyId, ep);

      // 4. Redis Unavailable Fallback
      __resetCacheStateForTests();
      __setCacheClientOverrideForTests(createInMemoryRedisAdapter({ failAll: true }));
      const fallbackRes = await runScenario('REDIS_UNAVAILABLE_FALLBACK', token, companyId, ep);
      const fallbackMetrics = getCacheMetrics();

      const payloadEquivalent =
        disabledRes.baselineJson === JSON.stringify(coldRes.body) &&
        disabledRes.baselineJson === warmRes.baselineJson &&
        disabledRes.baselineJson === fallbackRes.baselineJson;

      report.push({
        endpoint: ep,
        payloadEquivalent,
        disabledAvgMs: disabledRes.avgMs,
        disabledP95Ms: disabledRes.p95Ms,
        coldMs,
        warmAvgMs: warmRes.avgMs,
        warmP95Ms: warmRes.p95Ms,
        fallbackAvgMs: fallbackRes.avgMs,
        fallbackErrors: fallbackRes.errors,
        fallbackCountObserved: fallbackMetrics.mongoFallbacks,
      });
    }

    __resetCacheStateForTests();
    await __resetRedisStateForTests();
    resetCacheMetrics();

    console.log(
      JSON.stringify(
        {
          environment: 'MongoMemoryReplSet + In-Process Mock Redis Adapter (isolated benchmark; not live Redis Cloud network)',
          endpointsTested: report.length,
          allPayloadsEquivalent: report.every((r) => r.payloadEquivalent),
          results: report,
        },
        null,
        2
      )
    );
  } finally {
    await disconnectTestDB();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
