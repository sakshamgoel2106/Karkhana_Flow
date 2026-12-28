const { AppError } = require('../utils/appError');
const { getRedisConfig } = require('./redis.config');

const PLACEHOLDER_SECRETS = new Set([
  'secret',
  'your_jwt_secret_key_here',
  'changeme',
  'default'
]);

/**
 * Returns the configured JWT secret. Throws a 500 SERVER_CONFIG_ERROR if missing or placeholder.
 * Never falls back to a hardcoded secret in any environment.
 */
const getJwtSecret = () => {
  const secret = typeof process.env.JWT_SECRET === 'string' ? process.env.JWT_SECRET.trim() : '';
  if (!secret || PLACEHOLDER_SECRETS.has(secret.toLowerCase())) {
    throw new AppError('JWT_SECRET environment variable is required and must not use a default placeholder', {
      statusCode: 500,
      code: 'SERVER_CONFIG_ERROR',
      expose: false,
    });
  }
  return secret;
};

/**
 * Validates required runtime configuration at startup.
 * In production, both JWT_SECRET and MONGO_URI are mandatory.
 */
const validateConfig = () => {
  const env = process.env.NODE_ENV || 'development';
  const errors = [];

  try {
    getJwtSecret();
  } catch (err) {
    errors.push(err.message);
  }

  if (env === 'production') {
    const mongoUri = typeof process.env.MONGO_URI === 'string' ? process.env.MONGO_URI.trim() : '';
    if (!mongoUri) {
      errors.push('MONGO_URI environment variable is required in production');
    }
  }

  if (errors.length > 0) {
    const err = new AppError(`Configuration validation failed (${env}): ${errors.join('; ')}`, {
      statusCode: 500,
      code: 'SERVER_CONFIG_ERROR',
      expose: false,
    });
    throw err;
  }

  // Optional Redis configuration check: invalid/missing Redis config never aborts MongoDB startup
  const redisCfg = getRedisConfig();
  if (redisCfg.enabled && !redisCfg.isConfigValid && env !== 'test') {
    console.warn(
      `[REDIS_CONFIG_WARNING] Optional Redis caching disabled due to invalid configuration: ${redisCfg.issues.join(' ')}`
    );
  }

  return true;
};

module.exports = {
  getJwtSecret,
  validateConfig
};
