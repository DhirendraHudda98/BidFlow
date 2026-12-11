const Redis = require('ioredis');
const env = require('./env');
const logger = require('../utils/logger');

let redisClient = null;
const memoryRateWindow = new Map();

function getRedisClient() {
  if (!env.REDIS_URL || env.NODE_ENV === 'test') {
    return null;
  }
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      logger.warn({ err: err.message }, 'Redis connection error');
    });
  }
  return redisClient;
}

/**
 * Enforces max 5 bids per second per user.
 * Uses Redis atomic INCR + PEXPIRE when available; falls back to in-memory window otherwise.
 */
async function checkBidRateLimit(userId) {
  const key = `ratelimit:bid:${userId}`;
  const client = getRedisClient();

  if (client && client.status === 'ready') {
    const count = await client.incr(key);
    if (count === 1) {
      await client.pexpire(key, 1000);
    }
    return count <= 5;
  }

  const now = Date.now();
  const timestamps = (memoryRateWindow.get(key) || []).filter((t) => now - t < 1000);
  if (timestamps.length >= 5) {
    memoryRateWindow.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  memoryRateWindow.set(key, timestamps);
  return true;
}

async function closeRedis() {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}

module.exports = { getRedisClient, checkBidRateLimit, closeRedis };
