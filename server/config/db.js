const mongoose = require('mongoose');
const { AppError, redactText } = require('../utils/appError');

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    if (process.env.NODE_ENV !== 'test') {
      console.log('MongoDB is already connected');
    }
    return;
  }

  const env = process.env.NODE_ENV || 'development';
  const configuredUri = typeof process.env.MONGO_URI === 'string' ? process.env.MONGO_URI.trim() : '';
  const mongoUri = configuredUri || (env === 'production' ? '' : 'mongodb://127.0.0.1:27017/stocksense');

  if (!mongoUri) {
    throw new AppError('Database configuration is missing. Contact the administrator.', {
      statusCode: 500,
      code: 'SERVER_CONFIG_ERROR',
      expose: false,
    });
  }

  try {
    const conn = await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`[DB_UNAVAILABLE] MongoDB connection failed: ${redactText(error?.message || 'Unknown DB error')}`);
    throw new AppError('Database service is temporarily unavailable. Please try again shortly.', {
      statusCode: 503,
      code: 'DB_UNAVAILABLE',
      expose: true,
    });
  }
};

module.exports = connectDB;
