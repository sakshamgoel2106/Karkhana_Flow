// Both Vercel and the local launcher serve the same Engine.IO upgrade path.
const http = require('node:http');
const app = require('./app');

const server = http.createServer(app);

if (process.env.SOCKET_ENABLED === 'true') {
  const { attachRealtime } = require('./sockets/server');
  const { redisOptions } = require('./sockets/redis');

  let redis;
  try {
    redis = redisOptions(process.env);
  } catch {
    console.warn('[realtime] Check Redis endpoint and TLS settings. Only local delivery is available.');
  }

  if (!redis && process.env.VERCEL) {
    console.warn('[realtime] Multi-instance updates require Redis');
  }
  server.realtime = attachRealtime(server, app, { redis });
}

module.exports = server;
