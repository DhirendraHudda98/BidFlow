const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { can } = require('../auth/permissions');

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

function validateUserSession(user, payload) {
  if (!user) {
    throw ApiError.unauthorized('User no longer exists');
  }
  if (user.accountStatus === 'banned') {
    throw ApiError.unauthorized('Account is banned', 'ACCOUNT_BANNED');
  }
  if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
    throw ApiError.unauthorized('Token has been revoked', 'TOKEN_REVOKED');
  }
}

const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw ApiError.unauthorized('Missing authentication token');
  }

  const payload = jwt.verify(token, env.JWT_SECRET);
  const user = await User.findById(payload.sub);
  validateUserSession(user, payload);

  req.user = user;
  req.sessionId = payload.sid || null;
  next();
});

const optionalAuth = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    const user = await User.findById(payload.sub);
    if (user && user.accountStatus !== 'banned' && (payload.tv ?? 0) === (user.tokenVersion ?? 0)) {
      req.user = user;
    }
  } catch {
    // Ignore invalid optional token and treat as anonymous viewer
  }
  next();
});

function requirePermission(permission, getResource = null) {
  return asyncHandler(async (req, _res, next) => {
    const resource = typeof getResource === 'function' ? await getResource(req) : undefined;
    if (!can(req.user, permission, resource)) {
      throw ApiError.forbidden(`Missing permission: ${permission}`, 'FORBIDDEN');
    }
    next();
  });
}

function requireAdmin(req, _res, next) {
  if (!can(req.user, 'staff:manage')) {
    return next(ApiError.forbidden('Admin access required'));
  }
  next();
}

module.exports = { authenticate, optionalAuth, requirePermission, requireAdmin };
