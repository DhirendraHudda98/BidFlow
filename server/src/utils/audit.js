const AuditLog = require('../models/AuditLog');

const REDACT_KEYS = new Set([
  'passwordHash',
  'passwordHistory',
  'totpSecretEnc',
  'backupCodeHashes',
  'pendingEmailTokenHash',
  'pendingEmailCancelTokenHash',
  'emailVerifyTokenHash',
  'password',
  'currentPassword',
  'newPassword',
  'token',
  'refreshToken',
  'refreshTokenHash',
  'secret',
]);

function redactSecrets(value, depth = 0) {
  if (value === null || value === undefined || depth > 6) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1));
  }
  if (typeof value === 'object') {
    if (value instanceof Date) return value;
    const plain = typeof value.toObject === 'function' ? value.toObject() : value;
    const out = {};
    for (const [k, v] of Object.entries(plain)) {
      if (REDACT_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

async function recordAudit(
  req,
  { action, targetType, targetId, before = null, after = null, reason = '', batchId = null }
) {
  const actor = req.user;
  return AuditLog.create({
    actorId: actor?._id,
    actorRole: actor?.role || 'system',
    action,
    targetType,
    targetId: String(targetId),
    before: redactSecrets(before),
    after: redactSecrets(after),
    reason: String(reason || ''),
    ip: req.ip || '',
    userAgent: req.get?.('user-agent') || '',
    requestId: req.id || '',
    batchId: batchId || null,
  });
}

module.exports = {
  redactSecrets,
  recordAudit,
};
