const ApiKey = require('../models/ApiKey');
const User = require('../models/User');
const { getRedisClient } = require('../config/redis');
const { can } = require('../auth/permissions');
const {
  sha256Hex,
  constantTimeHexEqual,
  parseBearerApiKey,
} = require('../automation/apiKey.service');
const ApiError = require('../utils/ApiError');

const memoryKeyLimits = new Map();
const memoryIdempotency = new Map();

function resetV1MemoryStores() {
  memoryKeyLimits.clear();
  memoryIdempotency.clear();
}

async function checkKeyRateLimit(keyDoc) {
  const limit = keyDoc.rateLimitPerMin || 60;
  const windowBucket = Math.floor(Date.now() / 60_000);
  const redisKey = `apikey:rl:${keyDoc._id}:${windowBucket}`;
  const resetSec = (windowBucket + 1) * 60;
  const client = getRedisClient();

  let count = 0;
  if (client && client.status === 'ready') {
    count = await client.incr(redisKey);
    if (count === 1) await client.expire(redisKey, 65);
  } else {
    count = (memoryKeyLimits.get(redisKey) || 0) + 1;
    memoryKeyLimits.set(redisKey, count);
  }

  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetSec,
  };
}

function authenticateApiKey(requiredScope = null) {
  return async (req, res, next) => {
    try {
      const parsed = parseBearerApiKey(req.headers.authorization);
      if (!parsed) {
        throw ApiError.unauthorized('Valid API key Bearer token required', 'INVALID_API_KEY');
      }

      const keyDoc = await ApiKey.findOne({ prefix: parsed.prefix }).select('+keyHash');
      if (!keyDoc || keyDoc.revokedAt) {
        throw ApiError.unauthorized('API key is invalid or revoked', 'API_KEY_REVOKED');
      }
      if (keyDoc.expiresAt && new Date(keyDoc.expiresAt) <= new Date()) {
        throw ApiError.unauthorized('API key has expired', 'API_KEY_EXPIRED');
      }

      const incomingHash = sha256Hex(parsed.secret);
      if (!constantTimeHexEqual(incomingHash, keyDoc.keyHash)) {
        throw ApiError.unauthorized('Invalid API key secret', 'INVALID_API_KEY');
      }

      if (Array.isArray(keyDoc.ipAllowlist) && keyDoc.ipAllowlist.length > 0) {
        const reqIp = req.ip || req.socket?.remoteAddress || '';
        const allowed = keyDoc.ipAllowlist.some((ip) => reqIp.includes(ip));
        if (!allowed) {
          throw ApiError.forbidden('Request IP is not on the API key allowlist', 'IP_NOT_ALLOWED');
        }
      }

      if (requiredScope && !(keyDoc.scopes || []).includes(requiredScope)) {
        throw ApiError.forbidden(`Missing required API scope: ${requiredScope}`, 'INSUFFICIENT_SCOPE');
      }

      const seller = await User.findById(keyDoc.sellerId);
      if (!seller || (!seller.isHouseAccount && !can(seller, 'automation:api'))) {
        throw ApiError.forbidden('Seller account is not eligible for API access', 'SELLER_API_FORBIDDEN');
      }

      const rl = await checkKeyRateLimit(keyDoc);
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      res.setHeader('X-RateLimit-Reset', String(rl.resetSec));

      if (!rl.allowed) {
        throw ApiError.tooManyRequests('API key rate limit exceeded', 'API_RATE_LIMIT_EXCEEDED');
      }

      await ApiKey.updateOne(
        { _id: keyDoc._id },
        { $set: { lastUsedAt: new Date(), lastUsedIp: req.ip || '' } }
      );

      req.user = seller;
      req.apiKey = keyDoc;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function requireIdempotencyKey() {
  return async (req, res, next) => {
    const key = String(req.headers['idempotency-key'] || '').trim();
    if (!key) {
      return next(
        ApiError.badRequest('Idempotency-Key header is required for POST requests', undefined, 'MISSING_IDEMPOTENCY_KEY')
      );
    }

    const sellerId = req.user?._id?.toString() || 'anon';
    const cacheKey = `idem:${sellerId}:${req.method}:${req.baseUrl}${req.path}:${key}`;
    const client = getRedisClient();

    let cached = null;
    if (client && client.status === 'ready') {
      const raw = await client.get(cacheKey);
      if (raw) cached = JSON.parse(raw);
    } else {
      cached = memoryIdempotency.get(cacheKey) || null;
    }

    if (cached) {
      res.setHeader('X-Idempotent-Replay', 'true');
      return res.status(cached.statusCode).json(cached.body);
    }

    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 500) {
        const entry = { statusCode: res.statusCode, body };
        if (client && client.status === 'ready') {
          client.set(cacheKey, JSON.stringify(entry), 'EX', 86400).catch(() => {});
        } else {
          memoryIdempotency.set(cacheKey, entry);
        }
      }
      return origJson(body);
    };

    req.idempotencyKey = key;
    return next();
  };
}

module.exports = {
  authenticateApiKey,
  requireIdempotencyKey,
  resetV1MemoryStores,
};
