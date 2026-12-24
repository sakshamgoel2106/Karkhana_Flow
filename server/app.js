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
const inventoryRoutes = require('./routes/inventory.routes');
const productRoutes = require('./routes/product.routes');
const warehouseRoutes = require('./routes/warehouse.routes');
const authRoutes = require('./routes/auth.routes');
const reservationRoutes = require('./routes/reservation.routes');
const auditRoutes = require('./routes/audit.routes');
const stockPlanningRoutes = require('./routes/stockPlanning.routes');
const companyRoutes = require('./routes/company.routes');
const invoiceRoutes = require('./routes/invoice.routes');
const supplierRoutes = require('./routes/supplier.routes');
const purchaseOrderRoutes = require('./routes/purchaseOrder.routes');
const productionRoutes = require('./routes/production.routes');
const serviceJobRoutes = require('./routes/serviceJob.routes');
const connectDB = require('./config/db');

if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.resolve(__dirname, '.env') });
}
const { validateConfig } = require('./config/env');

if (process.env.NODE_ENV === 'production') {
  validateConfig();
}

const app = express();
app.use(requestIdMiddleware);

// Connect to MongoDB middleware for serverless & ensure DB failures reach errorHandler
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/companies', companyRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/products', productRoutes);
app.use('/api/v1/warehouses', warehouseRoutes);
app.use('/api/v1/reservations', reservationRoutes);
app.use('/api/v1/audits', auditRoutes);
app.use('/api/v1/planning', stockPlanningRoutes);
app.use('/api/v1/intelligence', stockPlanningRoutes);
app.use('/api/v1/invoices', invoiceRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/purchase-orders', purchaseOrderRoutes);
app.use('/api/v1/production', productionRoutes);
app.use('/api/v1/service-jobs', serviceJobRoutes);

app.get('/', (req, res) => {
  res.send('KarkhanaFlow API is running...');
});

// Error Handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
