const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const { validateConfig } = require('./config/env');
const server = require('./http');
const connectDB = require('./config/db');
const { connectRedis, disconnectRedis } = require('./services/redis.service');

validateConfig();

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    // Non-blocking optional Redis warmup on persistent Node.js server boot
    connectRedis().catch(() => {});

    server.listen(PORT, () => {
      console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
    });

    const gracefulShutdown = async (signal) => {
      console.log(`Received ${signal}. Closing HTTP, Socket.IO, and Redis connections...`);
      await server.realtime?.close?.().catch(() => {});
      await disconnectRedis().catch(() => {});
      server.close(() => {
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 5000).unref();
    };

    process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  })
  .catch((err) => {
    console.error(`Server startup aborted: ${err.message}`);
    process.exit(1);
  });
