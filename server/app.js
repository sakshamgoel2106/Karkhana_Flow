const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');
const tenantPlugin = require('./utils/tenantPlugin');
const requestIdMiddleware = require('./middleware/requestId.middleware');

// Apply multi-tenancy plugin to all schemas globally BEFORE models are required
mongoose.plugin(tenantPlugin);

const { notFound, errorHandler } = require('./middleware/error.middleware');
const { AppError } = require('./utils/appError');
const { createRateLimiter } = require('./middleware/rateLimit.middleware');
const inventoryRoutes = require('./routes/inventory.routes');
const productRoutes = require('./routes/product.routes');
const warehouseRoutes = require('./routes/warehouse.routes');
const authRoutes = require('./routes/auth.routes');
const auditRoutes = require('./routes/audit.routes');
const companyRoutes = require('./routes/company.routes');
const invoiceRoutes = require('./routes/invoice.routes');
const supplierRoutes = require('./routes/supplier.routes');
const purchaseOrderRoutes = require('./routes/purchaseOrder.routes');
const assetRoutes = require('./routes/asset.routes');
const uploadRoutes = require('./routes/upload.routes');
const connectDB = require('./config/db');

if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.resolve(__dirname, '.env') });
}
const { validateConfig } = require('./config/env');
const { connectRedis } = require('./services/redis.service');

if (process.env.NODE_ENV === 'production') {
  validateConfig();
}

const app = express();

// Trust exactly 1 proxy hop when behind Vercel/reverse proxy without blindly accepting spoofed client headers
if (process.env.VERCEL || process.env.TRUST_PROXY === '1' || process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(requestIdMiddleware);

// Connect to MongoDB middleware for serverless & ensure DB failures reach errorHandler
app.use(async (req, res, next) => {
  try {
    await connectDB();
    // Trigger lazy non-blocking Redis Cloud warm connection on first serverless request
    if (process.env.NODE_ENV !== 'test') {
      connectRedis().catch(() => { });
    }
    next();
  } catch (err) {
    next(err);
  }
});

const allowedImgSources = ["'self'", 'data:', 'blob:', 'https://ik.imagekit.io'];
if (process.env.IMAGEKIT_URL_ENDPOINT) {
  try {
    const parsedEndpoint = new URL(process.env.IMAGEKIT_URL_ENDPOINT);
    if (!allowedImgSources.includes(parsedEndpoint.origin)) {
      allowedImgSources.push(parsedEndpoint.origin);
    }
  } catch {
    // ignore malformed placeholder endpoint
  }
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'img-src': allowedImgSources,
      },
    },
  })
);
const normalizeOrigin = (val) => String(val || '').trim().replace(/\/+$/, '');

const buildAllowedOrigins = () => {
  const configured = [
    process.env.CLIENT_URL,
    ...(String(process.env.ALLOWED_ORIGINS || '').split(',')),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  if (process.env.NODE_ENV !== 'production') {
    for (const devOrigin of [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
      'http://localhost:3000',
    ]) {
      if (!configured.includes(devOrigin)) {
        configured.push(devOrigin);
      }
    }
  }
  return configured;
};

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = normalizeOrigin(origin);
      const allowlist = buildAllowedOrigins();
      if (allowlist.includes(normalized)) {
        return callback(null, true);
      }
      return callback(
        new AppError('Origin not allowed by CORS policy.', {
          statusCode: 403,
          code: 'CORS_ORIGIN_DENIED',
        })
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-company-id', 'x-idempotency-key', 'X-Requested-With', 'X-Auth-Transport'],
    exposedHeaders: ['Retry-After', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'x-request-id'],
    optionsSuccessStatus: 204,
  })
);
// Coarse volumetric IP guard before expensive body parsing (skips CORS preflight OPTIONS automatically)
app.use('/api/v1', createRateLimiter('COARSE_IP'));
app.use(express.json({ limit: '4mb' }));
app.use(morgan('dev'));

// Routes
app.use('/api/v1/assets', assetRoutes);
app.use('/api/v1/uploads', uploadRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/companies', companyRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/products', productRoutes);
app.use('/api/v1/warehouses', warehouseRoutes);
app.use('/api/v1/audits', auditRoutes);
app.use('/api/v1/invoices', invoiceRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/purchase-orders', purchaseOrderRoutes);

app.get('/', (req, res) => {
  res.send('KarkhanaFlow API is running...');
});

// Error Handling
app.use(notFound);
app.use(errorHandler);

app.locals.allowedOrigins = buildAllowedOrigins;
module.exports = app;
