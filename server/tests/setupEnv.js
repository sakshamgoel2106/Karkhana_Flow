// Explicit test-only environment configuration for Jest.
// Never loaded in production or development server runtime.
process.env.NODE_ENV = 'test';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'secret') {
  process.env.JWT_SECRET = 'karkhana-flow-test-only-jwt-secret-2026';
}

// Ensure tests never fall back to a production MongoDB URI from .env
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/karkhana_flow_test_isolated';
