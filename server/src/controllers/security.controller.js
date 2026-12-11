const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { generateSecret, generateURI, verifySync } = require('../utils/totp');
const User = require('../models/User');
const Session = require('../models/Session');
const AuditLog = require('../models/AuditLog');
const PlatformSettings = require('../models/PlatformSettings');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { encryptSecret, decryptSecret, sha256Hex } = require('../utils/crypto');
const { detectMimeByMagicBytes, stripImageMetadata } = require('../services/document.service');
const {
  sendSecurityEmail,
  sendEmailChangeConfirmEmail,
  sendEmailChangeNoticeEmail,
} = require('../services/notify.service');

const AVATARS_DIR = path.resolve(__dirname, '../../private_uploads/avatars');
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const REAUTH_WINDOW_MS = 10 * 60 * 1000;
const AVATAR_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function ensureAvatarsDir() {
  if (!fs.existsSync(AVATARS_DIR)) {
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
  }
}

function safeEmitUser(req, userId, event, payload) {
  try {
    const io = req.app?.get('io');
    if (io) {
      io.to(`user:${userId.toString()}`).emit(event, payload);
    }
  } catch {
    // Socket.IO may not be initialized in unit/integration tests
  }
}

async function writeSecurityAudit(req, userId, action, { before = null, after = null, reason = '' } = {}) {
  await AuditLog.create({
    actorId: userId,
    actorRole: req.user?.role || 'user',
    action,
    targetType: 'User',
    targetId: userId,
    before,
    after,
    reason,
    ip: req.ip || '',
    userAgent: req.get('user-agent') || '',
  });
}

async function verifyTotpOrBackup(user, code) {
  const normalized = String(code || '').trim();
  if (!normalized) return false;

  if (user.totpSecretEnc) {
    const secret = decryptSecret(user.totpSecretEnc);
    if (secret) {
      const res = verifySync({ token: normalized, secret });
      if (res?.valid) return true;
    }
  }

  if (Array.isArray(user.backupCodeHashes) && user.backupCodeHashes.length > 0) {
    const candidateHash = sha256Hex(normalized.toUpperCase());
    const idx = user.backupCodeHashes.indexOf(candidateHash);
    if (idx !== -1) {
      user.backupCodeHashes.splice(idx, 1);
      await user.save();
      return true;
    }
  }

  return false;
}

async function requireRecentReauth(userWithSecrets, body = {}) {
  if (userWithSecrets.reauthAt && Date.now() - new Date(userWithSecrets.reauthAt).getTime() <= REAUTH_WINDOW_MS) {
    return true;
  }

  if (body.currentPassword && userWithSecrets.passwordHash) {
    const ok = await bcrypt.compare(String(body.currentPassword), userWithSecrets.passwordHash);
    if (ok) {
      userWithSecrets.reauthAt = new Date();
      await userWithSecrets.save();
      return true;
    }
  }

  if (body.totpCode && userWithSecrets.totpEnabled) {
    const ok = await verifyTotpOrBackup(userWithSecrets, body.totpCode);
    if (ok) {
      userWithSecrets.reauthAt = new Date();
      await userWithSecrets.save();
      return true;
    }
  }

  throw ApiError.forbidden(
    'Please re-authenticate with your password or 2FA code to perform this action',
    'REAUTH_REQUIRED'
  );
}

const updateProfile = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) updates.name = req.body.name;
  if (req.body.bio !== undefined) updates.bio = req.body.bio;
  if (req.body.location !== undefined) updates.location = req.body.location;
  if (req.body.avatarUrl !== undefined) updates.avatarUrl = req.body.avatarUrl;

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { new: true, runValidators: true }
  );

  res.status(200).json({ user: user.toJSON() });
});

const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file || !req.file.buffer) {
    throw ApiError.badRequest('Avatar image file is required', undefined, 'MISSING_FILE');
  }
  if (req.file.size > MAX_AVATAR_BYTES || req.file.buffer.length > MAX_AVATAR_BYTES) {
    throw ApiError.badRequest('Avatar must be 2 MB or smaller', undefined, 'FILE_TOO_LARGE');
  }

  const detectedMime = detectMimeByMagicBytes(req.file.buffer);
  const ext = detectedMime ? AVATAR_MIME_TO_EXT[detectedMime] : null;
  if (!ext) {
    throw ApiError.badRequest('Only JPG, PNG, and WebP images are allowed', undefined, 'INVALID_FILE_TYPE');
  }

  const sanitizedBuffer = stripImageMetadata(req.file.buffer, detectedMime);
  ensureAvatarsDir();
  const filename = `${crypto.randomUUID()}.${ext}`;
  const fullPath = path.join(AVATARS_DIR, filename);
  await fs.promises.writeFile(fullPath, sanitizedBuffer);

  const prevUrl = req.user.avatarUrl || '';
  if (prevUrl.startsWith('/api/me/avatars/')) {
    const oldName = path.basename(prevUrl);
    if (/^[a-f0-9-]+\.(jpg|png|webp)$/.test(oldName)) {
      fs.promises.unlink(path.join(AVATARS_DIR, oldName)).catch(() => {});
    }
  }

  const avatarUrl = `/api/me/avatars/${filename}`;
  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { avatarUrl } },
    { new: true }
  );

  res.status(200).json({ avatarUrl, user: user.toJSON() });
});

const serveAvatar = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
    throw ApiError.notFound('Avatar not found');
  }
  const fullPath = path.join(AVATARS_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    throw ApiError.notFound('Avatar not found');
  }
  const ext = path.extname(filename).slice(1);
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  res.setHeader('Content-Type', mime);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(fullPath).pipe(res);
});

const reauth = asyncHandler(async (req, res) => {
  const { password, totpCode } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt');
  if (!user) {
    throw ApiError.unauthorized('User not found');
  }

  let verified = false;
  if (password) {
    verified = await bcrypt.compare(password, user.passwordHash);
  } else if (totpCode && user.totpEnabled) {
    verified = await verifyTotpOrBackup(user, totpCode);
  }

  if (!verified) {
    throw ApiError.unauthorized('Invalid verification credentials', 'INVALID_CREDENTIALS');
  }

  user.reauthAt = new Date();
  await user.save();

  res.status(200).json({
    ok: true,
    reauthAt: user.reauthAt,
    expiresInSeconds: Math.floor(REAUTH_WINDOW_MS / 1000),
  });
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash +passwordHistory +reauthAt');

  const validCurrent = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!validCurrent) {
    throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
  }

  const recentHashes = [user.passwordHash, ...(user.passwordHistory || []).slice(0, 2)];
  for (const oldHash of recentHashes) {
    if (await bcrypt.compare(newPassword, oldHash)) {
      throw ApiError.badRequest(
        'Cannot reuse your current password or any of your last 3 passwords',
        undefined,
        'PASSWORD_REUSED'
      );
    }
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  const nextHistory = [user.passwordHash, ...(user.passwordHistory || [])].slice(0, 3);
  user.passwordHash = nextHash;
  user.passwordHistory = nextHistory;
  user.lastPasswordChangeAt = new Date();
  user.reauthAt = new Date();
  await user.save();

  const filter = { userId: user._id, revokedAt: null };
  if (req.sessionId) {
    filter._id = { $ne: req.sessionId };
  }
  await Session.updateMany(filter, { $set: { revokedAt: new Date() } });
  safeEmitUser(req, user._id, 'session:invalidate', { exceptSessionId: req.sessionId || null });

  await writeSecurityAudit(req, user._id, 'security.password_changed');
  await sendSecurityEmail({
    user,
    subject: 'Your password was changed',
    message: 'Your BidFlow password was just updated and other active sessions were signed out.',
  });

  res.status(200).json({ ok: true, lastPasswordChangeAt: user.lastPasswordChangeAt });
});

const requestEmailChange = asyncHandler(async (req, res) => {
  const newEmail = req.body.newEmail.toLowerCase().trim();
  const user = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  await requireRecentReauth(user, req.body);

  if (newEmail === user.email) {
    throw ApiError.badRequest('New email must be different from your current email', undefined, 'SAME_EMAIL');
  }
  const existing = await User.findOne({ email: newEmail });
  if (existing) {
    throw ApiError.conflict('That email address is already in use', 'EMAIL_TAKEN');
  }

  const confirmToken = crypto.randomBytes(32).toString('hex');
  const cancelToken = crypto.randomBytes(32).toString('hex');

  user.pendingEmail = newEmail;
  user.pendingEmailTokenHash = sha256Hex(confirmToken);
  user.pendingEmailExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
  user.pendingEmailCancelTokenHash = sha256Hex(cancelToken);
  user.pendingEmailCancelExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await user.save();

  await sendEmailChangeConfirmEmail({ user, newEmail, token: confirmToken });
  await sendEmailChangeNoticeEmail({ user, newEmail, cancelToken });
  await writeSecurityAudit(req, user._id, 'security.email_change_requested', {
    before: { email: user.email },
    after: { pendingEmail: newEmail },
  });

  res.status(200).json({ ok: true, pendingEmail: newEmail });
});

const confirmEmailChange = asyncHandler(async (req, res) => {
  const tokenHash = sha256Hex(req.body.token);
  const user = await User.findOne({
    pendingEmailTokenHash: tokenHash,
    pendingEmailExpiresAt: { $gt: new Date() },
  }).select('+pendingEmailTokenHash +pendingEmailExpiresAt');

  if (!user || !user.pendingEmail) {
    throw ApiError.badRequest('Email confirmation token is invalid or expired', undefined, 'INVALID_TOKEN');
  }

  const conflict = await User.findOne({ email: user.pendingEmail, _id: { $ne: user._id } });
  if (conflict) {
    throw ApiError.conflict('That email address is already in use', 'EMAIL_TAKEN');
  }

  const oldEmail = user.email;
  const newEmail = user.pendingEmail;
  user.email = newEmail;
  user.emailVerified = true;
  user.emailVerifiedAt = new Date();
  user.pendingEmail = null;
  user.pendingEmailTokenHash = undefined;
  user.pendingEmailExpiresAt = undefined;
  user.pendingEmailCancelTokenHash = undefined;
  user.pendingEmailCancelExpiresAt = undefined;
  await user.save();

  const filter = { userId: user._id, revokedAt: null };
  if (req.sessionId) {
    filter._id = { $ne: req.sessionId };
  }
  await Session.updateMany(filter, { $set: { revokedAt: new Date() } });
  safeEmitUser(req, user._id, 'session:invalidate', { exceptSessionId: req.sessionId || null });

  await writeSecurityAudit(req, user._id, 'security.email_changed', {
    before: { email: oldEmail },
    after: { email: newEmail },
  });

  res.status(200).json({ ok: true, user: user.toJSON() });
});

const cancelEmailChange = asyncHandler(async (req, res) => {
  const tokenHash = sha256Hex(req.body.token);
  const user = await User.findOne({
    pendingEmailCancelTokenHash: tokenHash,
    pendingEmailCancelExpiresAt: { $gt: new Date() },
  }).select('+pendingEmailCancelTokenHash +pendingEmailCancelExpiresAt');

  if (!user) {
    throw ApiError.badRequest('Cancel token is invalid or expired', undefined, 'INVALID_TOKEN');
  }

  const cancelledEmail = user.pendingEmail;
  user.pendingEmail = null;
  user.pendingEmailTokenHash = undefined;
  user.pendingEmailExpiresAt = undefined;
  user.pendingEmailCancelTokenHash = undefined;
  user.pendingEmailCancelExpiresAt = undefined;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  safeEmitUser(req, user._id, 'session:invalidate', { all: true });

  await writeSecurityAudit(req, user._id, 'security.email_change_cancelled', {
    before: { pendingEmail: cancelledEmail },
    after: { email: user.email },
  });

  res.status(200).json({ ok: true, message: 'Email change cancelled and all sessions revoked.' });
});

const listSessions = asyncHandler(async (req, res) => {
  const sessions = await Session.find({
    userId: req.user._id,
    revokedAt: null,
  })
    .sort({ lastUsedAt: -1 })
    .select('_id deviceLabel ip createdAt lastUsedAt')
    .lean();

  const items = sessions.map((s) => ({
    id: s._id.toString(),
    deviceLabel: s.deviceLabel,
    ip: s.ip,
    createdAt: s.createdAt,
    lastUsedAt: s.lastUsedAt,
    isCurrent: Boolean(req.sessionId && s._id.toString() === req.sessionId),
  }));

  res.status(200).json({ sessions: items });
});

const revokeSession = asyncHandler(async (req, res) => {
  const session = await Session.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );

  if (!session) {
    throw ApiError.notFound('Session not found');
  }

  safeEmitUser(req, req.user._id, 'session:invalidate', { sessionId: session._id.toString() });
  await writeSecurityAudit(req, req.user._id, 'security.session_revoked', {
    after: { sessionId: session._id.toString(), deviceLabel: session.deviceLabel },
  });

  res.status(200).json({ ok: true });
});

const revokeOtherSessions = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  await requireRecentReauth(user, req.body);

  const filter = { userId: req.user._id, revokedAt: null };
  if (req.sessionId) {
    filter._id = { $ne: req.sessionId };
  }

  const result = await Session.updateMany(filter, { $set: { revokedAt: new Date() } });
  safeEmitUser(req, req.user._id, 'session:invalidate', { exceptSessionId: req.sessionId || null });
  await writeSecurityAudit(req, req.user._id, 'security.sessions_revoked_others', {
    after: { revokedCount: result.modifiedCount },
  });

  res.status(200).json({ ok: true, revokedCount: result.modifiedCount });
});

function generateBackupCodes(count = 10) {
  const codes = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

const setup2FA = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  await requireRecentReauth(user, req.body);

  if (user.totpEnabled) {
    throw ApiError.badRequest('Two-factor authentication is already enabled', undefined, '2FA_ALREADY_ENABLED');
  }

  const secret = generateSecret();
  user.totpSecretEnc = encryptSecret(secret);
  await user.save();

  const otpauthUrl = generateURI({
    issuer: 'BidFlow',
    label: user.email,
    secret,
  });

  res.status(200).json({
    otpauthUrl,
    manualKey: secret,
  });
});

const enable2FA = asyncHandler(async (req, res) => {
  const { totpCode } = req.body;
  const user = await User.findById(req.user._id).select('+totpSecretEnc +backupCodeHashes');

  if (user.totpEnabled) {
    throw ApiError.badRequest('Two-factor authentication is already enabled', undefined, '2FA_ALREADY_ENABLED');
  }
  if (!user.totpSecretEnc) {
    throw ApiError.badRequest('Run 2FA setup first', undefined, '2FA_NOT_INITIALIZED');
  }

  const secret = decryptSecret(user.totpSecretEnc);
  const verification = secret ? verifySync({ token: String(totpCode).trim(), secret }) : null;
  if (!verification?.valid) {
    throw ApiError.badRequest('Invalid 2FA verification code', undefined, 'INVALID_2FA_CODE');
  }

  const backupCodes = generateBackupCodes(10);
  user.totpEnabled = true;
  user.backupCodeHashes = backupCodes.map((c) => sha256Hex(c));
  await user.save();

  await writeSecurityAudit(req, user._id, 'security.2fa_enabled');
  await sendSecurityEmail({
    user,
    subject: 'Two-factor authentication enabled',
    message: 'Two-factor authentication (TOTP) was enabled on your BidFlow account.',
  });

  res.status(200).json({
    enabled: true,
    backupCodes,
  });
});

const disable2FA = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  await requireRecentReauth(user, req.body);

  if (!user.totpEnabled) {
    throw ApiError.badRequest('Two-factor authentication is not enabled', undefined, '2FA_NOT_ENABLED');
  }

  if (user.role === 'admin' || user.role === 'moderator') {
    const platform = await PlatformSettings.findOne({ key: 'global' }).lean();
    if (platform?.featureFlags?.staff2FA) {
      throw ApiError.forbidden(
        'Staff accounts cannot disable 2FA while staff2FA policy is active',
        'STAFF_2FA_REQUIRED'
      );
    }
  }

  const validCode = await verifyTotpOrBackup(user, req.body.totpCode);
  if (!validCode) {
    throw ApiError.badRequest('Valid 2FA or backup code is required', undefined, 'INVALID_2FA_CODE');
  }

  user.totpEnabled = false;
  user.totpSecretEnc = null;
  user.backupCodeHashes = [];
  await user.save();

  await writeSecurityAudit(req, user._id, 'security.2fa_disabled');
  await sendSecurityEmail({
    user,
    subject: 'Two-factor authentication disabled',
    message: 'Two-factor authentication was disabled on your BidFlow account.',
  });

  res.status(200).json({ enabled: false });
});

module.exports = {
  updateProfile,
  uploadAvatar,
  serveAvatar,
  reauth,
  changePassword,
  requestEmailChange,
  confirmEmailChange,
  cancelEmailChange,
  listSessions,
  revokeSession,
  revokeOtherSessions,
  setup2FA,
  enable2FA,
  disable2FA,
  requireRecentReauth,
  writeSecurityAudit,
};
