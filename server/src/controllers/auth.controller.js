const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const Session = require('../models/Session');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { listPermissionsFor } = require('../auth/permissions');
const { sendVerificationEmail } = require('../services/notify.service');

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function parseDeviceLabel(ua = '') {
  const s = String(ua);
  let browser = 'Browser';
  if (s.includes('Edg/')) browser = 'Edge';
  else if (s.includes('Chrome/')) browser = 'Chrome';
  else if (s.includes('Firefox/')) browser = 'Firefox';
  else if (s.includes('Safari/') && !s.includes('Chrome/')) browser = 'Safari';
  else if (s.includes('curl')) browser = 'cURL';

  let os = '';
  if (s.includes('Windows')) os = 'Windows';
  else if (s.includes('Mac OS')) os = 'macOS';
  else if (s.includes('Android')) os = 'Android';
  else if (s.includes('iPhone') || s.includes('iPad')) os = 'iOS';
  else if (s.includes('Linux')) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

function signAccessToken(user, sessionId = null) {
  const payload = {
    sub: user._id.toString(),
    role: user.role,
    tv: user.tokenVersion ?? 0,
  };
  if (sessionId) payload.sid = sessionId;
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
}

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      type: 'refresh',
      tv: user.tokenVersion ?? 0,
      jti: crypto.randomUUID(),
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: REFRESH_TOKEN_TTL }
  );
}

function setRefreshCookie(res, token) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: REFRESH_COOKIE_MAX_AGE,
    path: '/api/auth',
  });
}

function hashVerifyToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

const register = asyncHandler(async (req, res) => {
  const { name, email, password, accountType = 'buyer' } = req.body;

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw ApiError.conflict('Email is already registered', 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const rawVerifyToken = crypto.randomBytes(32).toString('hex');
  const user = await User.create({
    name,
    email,
    passwordHash,
    role: 'user',
    accountType,
    sellerStatus: accountType === 'seller' ? 'unverified' : null,
    emailVerified: false,
    emailVerifyTokenHash: hashVerifyToken(rawVerifyToken),
    emailVerifyExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    emailVerifyLastSentAt: new Date(),
  });

  await sendVerificationEmail({ user, token: rawVerifyToken });

  const refreshToken = signRefreshToken(user);
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: hashVerifyToken(refreshToken),
    deviceLabel: parseDeviceLabel(req.get('user-agent')),
    ip: req.ip || '',
  });
  const accessToken = signAccessToken(user, session._id.toString());
  setRefreshCookie(res, refreshToken);

  res.status(201).json({
    user: user.toJSON(),
    permissions: listPermissionsFor(user),
    accessToken,
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  if (!user) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.isHouseAccount) {
    throw ApiError.forbidden('House accounts cannot log in with a password', 'HOUSE_ACCOUNT_NO_LOGIN');
  }

  if (user.accountStatus === 'banned') {
    throw ApiError.unauthorized('Account is suspended or banned', 'ACCOUNT_BANNED');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const refreshToken = signRefreshToken(user);
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: hashVerifyToken(refreshToken),
    deviceLabel: parseDeviceLabel(req.get('user-agent')),
    ip: req.ip || '',
  });
  const accessToken = signAccessToken(user, session._id.toString());
  setRefreshCookie(res, refreshToken);

  res.status(200).json({
    user: user.toJSON(),
    permissions: listPermissionsFor(user),
    accessToken,
  });
});

const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) {
    throw ApiError.unauthorized('Missing refresh token', 'MISSING_REFRESH_TOKEN');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw ApiError.unauthorized('User no longer exists');
  }
  if (user.isHouseAccount) {
    throw ApiError.forbidden('House accounts cannot log in with a password', 'HOUSE_ACCOUNT_NO_LOGIN');
  }

  if (user.accountStatus === 'banned') {
    throw ApiError.unauthorized('Account is banned', 'ACCOUNT_BANNED');
  }
  if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
    throw ApiError.unauthorized('Session invalidated, please log in again', 'TOKEN_REVOKED');
  }

  const session = await Session.findOne({ refreshTokenHash: hashVerifyToken(token) });
  if (!session || session.revokedAt) {
    throw ApiError.unauthorized('Session revoked, please log in again', 'TOKEN_REVOKED');
  }

  const nextRefreshToken = signRefreshToken(user);
  session.refreshTokenHash = hashVerifyToken(nextRefreshToken);
  session.lastUsedAt = new Date();
  await session.save();

  const accessToken = signAccessToken(user, session._id.toString());
  setRefreshCookie(res, nextRefreshToken);

  res.status(200).json({ accessToken });
});

const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (token) {
    await Session.updateOne(
      { refreshTokenHash: hashVerifyToken(token), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/api/auth',
  });
  res.status(200).json({ ok: true });
});

const me = asyncHandler(async (req, res) => {
  res.status(200).json({
    user: req.user.toJSON(),
    permissions: listPermissionsFor(req.user),
  });
});

const verifyEmail = asyncHandler(async (req, res) => {
  const { token } = req.body;
  const hash = hashVerifyToken(token);

  const user = await User.findOneAndUpdate(
    {
      emailVerifyTokenHash: hash,
      emailVerifyExpiresAt: { $gt: new Date() },
    },
    {
      $set: {
        emailVerified: true,
        emailVerifiedAt: new Date(),
      },
      $unset: {
        emailVerifyTokenHash: 1,
        emailVerifyExpiresAt: 1,
      },
    },
    { new: true }
  );

  if (!user) {
    throw ApiError.badRequest('Verification token is invalid or expired', undefined, 'INVALID_TOKEN');
  }

  res.status(200).json({
    user: user.toJSON(),
    permissions: listPermissionsFor(user),
  });
});

const resendVerification = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+emailVerifyLastSentAt');
  if (user.emailVerified) {
    return res.status(200).json({ ok: true, alreadyVerified: true });
  }

  if (
    user.emailVerifyLastSentAt &&
    Date.now() - user.emailVerifyLastSentAt.getTime() < 60 * 1000
  ) {
    throw ApiError.tooManyRequests(
      'Please wait 60 seconds before requesting another verification email',
      'VERIFICATION_COOLDOWN'
    );
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.emailVerifyTokenHash = hashVerifyToken(rawToken);
  user.emailVerifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  user.emailVerifyLastSentAt = new Date();
  await user.save();

  await sendVerificationEmail({ user, token: rawToken });
  res.status(200).json({ ok: true });
});

const becomeSeller = asyncHandler(async (req, res) => {
  if (req.user.accountType === 'seller') {
    return res.status(200).json({
      user: req.user.toJSON(),
      permissions: listPermissionsFor(req.user),
    });
  }

  const before = { accountType: req.user.accountType, sellerStatus: req.user.sellerStatus };
  const updated = await User.findByIdAndUpdate(
    req.user._id,
    {
      $set: {
        accountType: 'seller',
        sellerStatus: 'unverified',
      },
    },
    { new: true }
  );

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'account.become_seller',
    targetType: 'User',
    targetId: req.user._id.toString(),
    before,
    after: { accountType: updated.accountType, sellerStatus: updated.sellerStatus },
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(200).json({
    user: updated.toJSON(),
    permissions: listPermissionsFor(updated),
  });
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
  verifyEmail,
  resendVerification,
  becomeSeller,
};
