const mongoose = require('mongoose');
const User = require('../models/User');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Session = require('../models/Session');
const StaffNote = require('../models/StaffNote');
const AuditLog = require('../models/AuditLog');
const SellerApplication = require('../models/SellerApplication');
const moderationService = require('../services/moderation.service');
const { sendSecurityEmail } = require('../services/notify.service');
const { can } = require('../auth/permissions');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { assertNotSelf, assertNotLastAdmin } = require('../middleware/adminSecurity');

function maskEmail(email = '') {
  const [local, domain] = String(email).split('@');
  if (!domain) return '***';
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
}

const listAdminUsers = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter = {};
  if (req.query.accountType) filter.accountType = String(req.query.accountType);
  if (req.query.role) filter.role = String(req.query.role);
  if (req.query.sellerStatus) filter.sellerStatus = String(req.query.sellerStatus);
  if (req.query.accountStatus) filter.accountStatus = String(req.query.accountStatus);
  if (req.query.emailVerified === 'true') filter.emailVerified = true;
  if (req.query.emailVerified === 'false') filter.emailVerified = false;

  if (req.query.q) {
    const q = String(req.query.q).trim();
    const or = [
      { name: { $regex: q, $options: 'i' } },
      { email: { $regex: q, $options: 'i' } },
    ];
    if (mongoose.isValidObjectId(q)) {
      or.push({ _id: q });
    }
    filter.$or = or;
  }

  const isAdmin = can(req.user, 'staff:manage');
  const [rawItems, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  const items = rawItems.map((u) => {
    const obj = u.toJSON();
    if (!isAdmin) {
      obj.emailMasked = true;
      obj.email = maskEmail(obj.email);
    }
    return obj;
  });

  res.status(200).json({ items, page, limit, total });
});

const getAdminUserDetail = asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  const isAdmin = can(req.user, 'staff:manage');
  const revealEmail = req.query.revealEmail === 'true';

  const userObj = target.toJSON();
  if (!isAdmin && !revealEmail) {
    userObj.email = maskEmail(userObj.email);
    userObj.emailMasked = true;
  } else if (!isAdmin && revealEmail) {
    await recordAudit(req, {
      action: 'pii.viewed',
      targetType: 'User',
      targetId: target._id,
      after: { field: 'email' },
      reason: 'Moderator revealed user email',
    });
  }

  const [listings, bids, sessions, applications, notes, auditLogs] = await Promise.all([
    Auction.find({ sellerId: target._id })
      .select('title status moderationStatus currentPrice bidCount endsAt createdAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Bid.find({ bidderId: target._id })
      .populate('auctionId', 'title status currentPrice')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Session.find({ userId: target._id, revokedAt: null })
      .select('deviceLabel ip lastUsedAt createdAt')
      .sort({ lastUsedAt: -1 })
      .limit(10)
      .lean(),
    SellerApplication.find({ userId: target._id })
      .select('status attemptNumber submittedAt reviewedAt decisionReason')
      .sort({ attemptNumber: -1 })
      .lean(),
    StaffNote.find({ targetType: 'User', targetId: target._id })
      .populate('authorId', 'name role')
      .sort({ createdAt: -1 })
      .lean(),
    AuditLog.find({ targetType: 'User', targetId: target._id.toString() })
      .populate('actorId', 'name role')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
  ]);

  res.status(200).json({
    user: userObj,
    activity: { listings, bids, sessions, applications },
    notes,
    auditLogs,
  });
});

const addUserNote = asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id).select('_id').lean();
  if (!target) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  const body = String(req.body?.body || '').trim();
  if (!body || body.length > 1000) {
    throw ApiError.badRequest('Note must be 1–1000 characters', undefined, 'INVALID_NOTE');
  }

  const note = await StaffNote.create({
    targetType: 'User',
    targetId: target._id,
    authorId: req.user._id,
    body,
  });
  const populated = await note.populate('authorId', 'name role');

  await recordAudit(req, {
    action: 'user.note_added',
    targetType: 'User',
    targetId: target._id,
    after: { noteId: note._id },
  });

  res.status(201).json({ note: populated });
});

const deleteUserNote = asyncHandler(async (req, res) => {
  const note = await StaffNote.findOneAndDelete({
    _id: req.params.noteId,
    targetType: 'User',
    targetId: req.params.id,
  });
  if (!note) {
    throw ApiError.notFound('Note not found', 'NOTE_NOT_FOUND');
  }

  await recordAudit(req, {
    action: 'user.note_deleted',
    targetType: 'User',
    targetId: req.params.id,
    before: { noteId: note._id },
  });

  res.status(200).json({ ok: true });
});

const banUserSecure = asyncHandler(async (req, res) => {
  assertNotSelf(req, req.params.id);
  const target = await User.findById(req.params.id);
  if (!target) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  await assertNotLastAdmin(target);

  const user = await moderationService.banUser({
    targetUserId: req.params.id,
    actor: req.user,
    reason: req.auditReason,
    io: req.app.get('io'),
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });

  await Session.updateMany(
    { userId: target._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.status(200).json({ user: user.toJSON() });
});

const unbanUserSecure = asyncHandler(async (req, res) => {
  const user = await moderationService.unbanUser({
    targetUserId: req.params.id,
    actor: req.user,
    reason: req.auditReason,
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ user: user.toJSON() });
});

const forcePasswordReset = asyncHandler(async (req, res) => {
  assertNotSelf(req, req.params.id);
  const target = await User.findById(req.params.id);
  if (!target) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }

  target.tokenVersion = (target.tokenVersion || 0) + 1;
  await target.save();

  await Session.updateMany(
    { userId: target._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  moderationService.invalidateUserSockets(req.app.get('io'), target._id.toString());

  await sendSecurityEmail({
    user: target,
    subject: 'Password reset required by BidFlow support',
    message: `An administrator initiated a security session reset on your account (${req.auditReason}). Please sign in again and update your password.`,
  });

  await recordAudit(req, {
    action: 'user.force_password_reset',
    targetType: 'User',
    targetId: target._id,
    reason: req.auditReason,
  });

  res.status(200).json({ ok: true });
});

module.exports = {
  listAdminUsers,
  getAdminUserDetail,
  addUserNote,
  deleteUserNote,
  banUserSecure,
  unbanUserSecure,
  forcePasswordReset,
};
