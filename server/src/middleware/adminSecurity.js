const env = require('../config/env');
const User = require('../models/User');
const Session = require('../models/Session');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { requireRecentReauth } = require('../controllers/security.controller');

const STAFF_MAX_SESSION_MS = 8 * 60 * 60 * 1000;
const STAFF_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

function enforceAdminIpAllowlist(req, _res, next) {
  const raw = (env.ADMIN_IP_ALLOWLIST || '').trim();
  if (!raw) return next();

  const allowed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length === 0) return next();

  const clientIp = req.ip || req.socket?.remoteAddress || '';
  if (!allowed.includes(clientIp)) {
    return next(ApiError.forbidden('Access denied from this IP address', 'IP_NOT_ALLOWED'));
  }
  return next();
}

const enforceStaffSession = asyncHandler(async (req, _res, next) => {
  if (!req.user || !['moderator', 'admin'].includes(req.user.role)) {
    return next();
  }
  if (!req.sessionId) {
    return next();
  }

  const session = await Session.findById(req.sessionId);
  if (!session || session.revokedAt) {
    throw ApiError.unauthorized('Staff session has been revoked', 'STAFF_SESSION_EXPIRED');
  }

  const now = Date.now();
  const ageMs = now - new Date(session.createdAt).getTime();
  const idleMs = now - new Date(session.lastUsedAt).getTime();

  if (ageMs > STAFF_MAX_SESSION_MS || idleMs > STAFF_IDLE_TIMEOUT_MS) {
    session.revokedAt = new Date();
    await session.save();
    throw ApiError.unauthorized(
      'Staff session expired due to timeout, please sign in again',
      'STAFF_SESSION_EXPIRED'
    );
  }

  if (idleMs > 60 * 1000) {
    session.lastUsedAt = new Date();
    await session.save();
  }

  req.staffSessionMeta = {
    sessionId: session._id.toString(),
    expiresAt: new Date(new Date(session.createdAt).getTime() + STAFF_MAX_SESSION_MS),
    idleExpiresAt: new Date(now + STAFF_IDLE_TIMEOUT_MS),
  };

  next();
});

const requireReauth = asyncHandler(async (req, _res, next) => {
  const userWithSecrets = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  if (!userWithSecrets) {
    throw ApiError.unauthorized('User not found');
  }
  await requireRecentReauth(userWithSecrets, req.body);
  next();
});

function requireReason(minLen = 3) {
  return (req, _res, next) => {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < minLen) {
      return next(
        ApiError.badRequest(
          `A reason of at least ${minLen} characters is required`,
          undefined,
          'REASON_REQUIRED'
        )
      );
    }
    req.auditReason = reason;
    return next();
  };
}

function assertNotSelf(req, targetUserId) {
  if (req.user._id.toString() === String(targetUserId)) {
    throw ApiError.forbidden('Staff members cannot perform this action on themselves', 'SELF_ACTION_FORBIDDEN');
  }
}

async function assertNotLastAdmin(targetUser) {
  if (!targetUser || targetUser.role !== 'admin') return;
  const activeAdmins = await User.countDocuments({
    role: 'admin',
    accountStatus: 'active',
    _id: { $ne: targetUser._id },
  });
  if (activeAdmins === 0) {
    throw ApiError.conflict(
      'Cannot ban or demote the last active administrator',
      'LAST_ADMIN_PROTECTED'
    );
  }
}

module.exports = {
  STAFF_MAX_SESSION_MS,
  STAFF_IDLE_TIMEOUT_MS,
  enforceAdminIpAllowlist,
  enforceStaffSession,
  requireReauth,
  requireReason,
  assertNotSelf,
  assertNotLastAdmin,
};
