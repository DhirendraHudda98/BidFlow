const crypto = require('crypto');
const ApiKey = require('../models/ApiKey');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');

function sha256Hex(val) {
  return crypto.createHash('sha256').update(String(val)).digest('hex');
}

function constantTimeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function parseBearerApiKey(header) {
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const match = /^bf_live_([a-f0-9]{8})_([a-f0-9]{32})$/.exec(token);
  if (!match) return null;
  return { token, prefix: match[1], secret: match[2] };
}

async function createSellerApiKey({ sellerId, name, scopes, ipAllowlist = [], rateLimitPerMin = 60, expiresAt = null, req = null }) {
  const activeCount = await ApiKey.countDocuments({ sellerId, revokedAt: null });
  if (activeCount >= 5) {
    throw ApiError.badRequest('Maximum of 5 active API keys allowed per seller', undefined, 'MAX_API_KEYS_REACHED');
  }

  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(16).toString('hex');
  const fullKey = `bf_live_${prefix}_${secret}`;
  const keyHash = sha256Hex(secret);

  const keyDoc = await ApiKey.create({
    sellerId,
    name,
    prefix,
    keyHash,
    scopes,
    ipAllowlist,
    rateLimitPerMin,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
  });

  await AuditLog.create({
    actorId: sellerId,
    actorRole: 'user',
    action: 'automation.api_key_created',
    targetType: 'api_key',
    targetId: keyDoc._id.toString(),
    after: { name, prefix, scopes },
    ip: req?.ip || '',
  });

  return { apiKey: keyDoc, plainTextKey: fullKey };
}

async function revokeSellerApiKey({ sellerId, keyId, req = null }) {
  const keyDoc = await ApiKey.findOneAndUpdate(
    { _id: keyId, sellerId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );
  if (!keyDoc) {
    throw ApiError.notFound('API key not found', 'API_KEY_NOT_FOUND');
  }

  await AuditLog.create({
    actorId: sellerId,
    actorRole: 'user',
    action: 'automation.api_key_revoked',
    targetType: 'api_key',
    targetId: keyDoc._id.toString(),
    ip: req?.ip || '',
  });

  return keyDoc;
}

module.exports = {
  sha256Hex,
  constantTimeHexEqual,
  parseBearerApiKey,
  createSellerApiKey,
  revokeSellerApiKey,
};
