const bcrypt = require('bcrypt');
const crypto = require('crypto');
const Auction = require('../models/Auction');
const User = require('../models/User');
const SellerApplication = require('../models/SellerApplication');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const auctionService = require('../services/auction.service');
const moderationService = require('../services/moderation.service');

const listAuctions = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const [rawItems, total] = await Promise.all([
    Auction.find({})
      .select('+reservePrice')
      .populate('sellerId', 'name email sellerStatus')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Auction.countDocuments({}),
  ]);

  res.status(200).json({
    items: rawItems.map(auctionService.formatAuctionPublic),
    page,
    limit,
    total,
  });
});

const cancelAuction = asyncHandler(async (req, res) => {
  const auction = await auctionService.cancelAuction(req.params.id, req.user._id, true);
  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'auction.force_cancelled',
    targetType: 'Auction',
    targetId: req.params.id,
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });
  res.status(200).json({ auction });
});

const listUsers = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    User.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments({}),
  ]);

  res.status(200).json({ items, page, limit, total });
});

const banUser = asyncHandler(async (req, res) => {
  const user = await moderationService.banUser({
    targetUserId: req.params.id,
    actor: req.user,
    reason: req.body.reason,
    io: req.app.get('io'),
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ user: user.toJSON() });
});

const unbanUser = asyncHandler(async (req, res) => {
  const user = await moderationService.unbanUser({
    targetUserId: req.params.id,
    actor: req.user,
    reason: req.body?.reason,
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ user: user.toJSON() });
});

const listStaff = asyncHandler(async (_req, res) => {
  const items = await User.find({ role: { $in: ['moderator', 'admin'] } }).sort({
    role: 1,
    createdAt: -1,
  });
  res.status(200).json({ items });
});

const inviteStaff = asyncHandler(async (req, res) => {
  const { email, name, role } = req.body;
  let user = await User.findOne({ email: email.toLowerCase() });

  if (user) {
    const beforeRole = user.role;
    user = await User.findByIdAndUpdate(
      user._id,
      { $set: { role }, $inc: { tokenVersion: 1 } },
      { new: true }
    );
    await AuditLog.create({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'role.assigned',
      targetType: 'User',
      targetId: user._id.toString(),
      before: { role: beforeRole },
      after: { role },
      ip: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    moderationService.invalidateUserSockets(req.app.get('io'), user._id.toString());
    return res.status(200).json({ user: user.toJSON() });
  }

  const tempPassword = crypto.randomBytes(16).toString('hex');
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  user = await User.create({
    name: name || email.split('@')[0],
    email,
    passwordHash,
    role,
    accountType: 'buyer',
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'staff.invited',
    targetType: 'User',
    targetId: user._id.toString(),
    after: { role, email: user.email },
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(201).json({ user: user.toJSON() });
});

const assignRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  const target = await User.findById(req.params.id);
  if (!target) {
    throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  }
  if (target._id.equals(req.user._id) && role !== 'admin') {
    throw ApiError.badRequest('Admins cannot demote themselves', undefined, 'SELF_ROLE_FORBIDDEN');
  }

  const beforeRole = target.role;
  const updated = await User.findByIdAndUpdate(
    target._id,
    { $set: { role }, $inc: { tokenVersion: 1 } },
    { new: true }
  );

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'role.assigned',
    targetType: 'User',
    targetId: target._id.toString(),
    before: { role: beforeRole },
    after: { role },
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  moderationService.invalidateUserSockets(req.app.get('io'), target._id.toString());
  res.status(200).json({ user: updated.toJSON() });
});

const getAuditLog = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 25;
  const skip = (page - 1) * limit;

  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.targetType) filter.targetType = req.query.targetType;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    AuditLog.countDocuments(filter),
  ]);

  res.status(200).json({ items, page, limit, total });
});

const getStats = asyncHandler(async (_req, res) => {
  const [totalUsers, verifiedSellers, pendingApplications, liveAuctions, totalAuctions, bannedUsers] =
    await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ accountType: 'seller', sellerStatus: 'approved' }),
      SellerApplication.countDocuments({ status: 'pending' }),
      Auction.countDocuments({ status: 'live' }),
      Auction.countDocuments({}),
      User.countDocuments({ accountStatus: 'banned' }),
    ]);

  res.status(200).json({
    totalUsers,
    verifiedSellers,
    pendingApplications,
    liveAuctions,
    totalAuctions,
    bannedUsers,
  });
});

module.exports = {
  listAuctions,
  cancelAuction,
  listUsers,
  banUser,
  unbanUser,
  listStaff,
  inviteStaff,
  assignRole,
  getAuditLog,
  getStats,
};
