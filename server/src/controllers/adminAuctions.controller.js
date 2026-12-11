const crypto = require('crypto');
const mongoose = require('mongoose');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const StaffNote = require('../models/StaffNote');
const RefundPlaceholder = require('../models/RefundPlaceholder');
const User = require('../models/User');
const { rescheduleAuctionClose } = require('../queues/auctionQueue');
const { emitStaffQueueUpdate } = require('../sockets/staff.socket');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { requireRecentReauth } = require('./security.controller');

const ALLOWED_SORTS = {
  createdAt: { createdAt: 1 },
  '-createdAt': { createdAt: -1 },
  endsAt: { endsAt: 1 },
  '-endsAt': { endsAt: -1 },
  currentPrice: { currentPrice: 1 },
  '-currentPrice': { currentPrice: -1 },
  bidCount: { bidCount: 1 },
  '-bidCount': { bidCount: -1 },
};

const listAdminAuctions = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter = {};
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.moderationStatus) filter.moderationStatus = String(req.query.moderationStatus);
  if (req.query.category) filter.category = String(req.query.category);
  if (req.query.featured === 'true') filter.featured = true;
  if (req.query.hasBids === 'true') filter.bidCount = { $gt: 0 };
  if (req.query.hasBids === 'false') filter.bidCount = 0;

  if (req.query.q) {
    const q = String(req.query.q).trim();
    const or = [{ title: { $regex: q, $options: 'i' } }];
    if (mongoose.isValidObjectId(q)) {
      or.push({ _id: q });
    }
    filter.$or = or;
  }

  const sort = ALLOWED_SORTS[req.query.sort] || { createdAt: -1 };

  const [items, total] = await Promise.all([
    Auction.find(filter)
      .populate('sellerId', 'name email sellerStatus')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Auction.countDocuments(filter),
  ]);

  res.status(200).json({ items, page, limit, total });
});

const getAdminAuctionDetail = asyncHandler(async (req, res) => {
  const auction = await Auction.findById(req.params.id)
    .populate('sellerId', 'name email accountType sellerStatus')
    .populate('currentWinnerId', 'name email')
    .lean();

  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  const [bids, notes, auditLogs] = await Promise.all([
    Bid.find({ auctionId: auction._id })
      .populate('bidderId', 'name email')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    StaffNote.find({ targetType: 'Auction', targetId: auction._id })
      .populate('authorId', 'name role')
      .sort({ createdAt: -1 })
      .lean(),
    AuditLog.find({ targetType: 'Auction', targetId: auction._id.toString() })
      .populate('actorId', 'name role')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
  ]);

  res.status(200).json({ auction, bids, notes, auditLogs });
});

const moderateAdminAuction = asyncHandler(async (req, res) => {
  const { action, version } = req.body;
  const statusMap = {
    hide: 'hidden',
    unhide: 'live_ok',
    under_review: 'under_review',
  };
  const targetModStatus = statusMap[action];
  if (!targetModStatus) {
    throw ApiError.badRequest('Invalid moderation action', undefined, 'INVALID_ACTION');
  }

  const filter = { _id: req.params.id };
  if (typeof version === 'number') {
    filter.version = version;
  }

  const before = await Auction.findById(req.params.id).select('moderationStatus hiddenReason').lean();
  if (!before) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  const updateSet =
    action === 'unhide'
      ? { moderationStatus: 'live_ok', hiddenReason: null, hiddenBy: null }
      : {
          moderationStatus: targetModStatus,
          hiddenReason: req.auditReason,
          hiddenBy: req.user._id,
        };

  const updated = await Auction.findOneAndUpdate(
    filter,
    { $set: updateSet, $inc: { version: 1 } },
    { new: true }
  );

  if (!updated) {
    throw ApiError.conflict('Auction state changed, please reload', 'VERSION_CONFLICT');
  }

  if (action !== 'unhide' && updated.sellerId) {
    await Notification.create({
      userId: updated.sellerId,
      type: 'listing_hidden',
      auctionId: updated._id,
      message: `Your listing "${updated.title}" was marked ${targetModStatus} by staff: ${req.auditReason}`,
    });
  }

  await recordAudit(req, {
    action: `auction.${action}`,
    targetType: 'Auction',
    targetId: updated._id,
    before: { moderationStatus: before.moderationStatus },
    after: { moderationStatus: updated.moderationStatus },
    reason: req.auditReason,
  });

  res.status(200).json({ auction: updated });
});

const extendAdminAuction = asyncHandler(async (req, res) => {
  const minutes = Number(req.body.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw ApiError.badRequest('Extension must be between 1 and 1440 minutes (24h)', undefined, 'INVALID_EXTENSION');
  }

  const existing = await Auction.findOne({ _id: req.params.id, status: 'live' }).lean();
  if (!existing) {
    throw ApiError.conflict('Only live auctions can be extended', 'AUCTION_NOT_LIVE');
  }

  const nextEndsAt = new Date(new Date(existing.endsAt).getTime() + minutes * 60 * 1000);
  const updated = await Auction.findOneAndUpdate(
    { _id: req.params.id, status: 'live', endsAt: existing.endsAt },
    {
      $set: { endsAt: nextEndsAt, staffExtended: true },
      $inc: { extensionCount: 1, version: 1 },
    },
    { new: true }
  );

  if (!updated) {
    throw ApiError.conflict('Auction state changed, please reload', 'VERSION_CONFLICT');
  }

  await rescheduleAuctionClose(updated._id.toString(), nextEndsAt).catch(() => {});

  const io = req.app?.get('io');
  if (io) {
    io.to(`auction:${updated._id}`).emit('auction:extended', {
      auctionId: updated._id,
      endsAt: nextEndsAt,
      extensionCount: updated.extensionCount,
      staffExtended: true,
      reason: req.auditReason,
    });
  }

  await recordAudit(req, {
    action: 'auction.extended',
    targetType: 'Auction',
    targetId: updated._id,
    before: { endsAt: existing.endsAt },
    after: { endsAt: nextEndsAt, minutes },
    reason: req.auditReason,
  });

  res.status(200).json({ auction: updated });
});

const forceCancelAdminAuction = asyncHandler(async (req, res) => {
  const existing = await Auction.findById(req.params.id).lean();
  if (!existing) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  const updated = await Auction.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ['scheduled', 'live'] } },
    {
      $set: {
        status: 'cancelled',
        moderationStatus: 'hidden',
        hiddenReason: req.auditReason,
        hiddenBy: req.user._id,
        voidedByCancel: true,
      },
      $inc: { version: 1 },
    },
    { new: true }
  );

  if (!updated) {
    throw ApiError.conflict('Auction has already ended or been cancelled', 'AUCTION_ALREADY_ENDED');
  }

  let voidedBidsCount = 0;
  let refundPlaceholder = null;
  const distinctBidders = await Bid.distinct('bidderId', { auctionId: updated._id });

  if (distinctBidders.length > 0) {
    const bidRes = await Bid.updateMany(
      { auctionId: updated._id, voided: { $ne: true } },
      { $set: { voided: true } }
    );
    voidedBidsCount = bidRes.modifiedCount || 0;

    if (existing.currentWinnerId) {
      refundPlaceholder = await RefundPlaceholder.create({
        auctionId: updated._id,
        bidderId: existing.currentWinnerId,
        amount: existing.currentPrice,
        reason: req.auditReason,
      });
    }
  }

  const notifyUserIds = new Set([
    existing.sellerId?.toString(),
    ...distinctBidders.map((id) => id.toString()),
  ]);
  const notifDocs = Array.from(notifyUserIds)
    .filter(Boolean)
    .map((userId) => ({
      userId,
      type: 'listing_hidden',
      auctionId: updated._id,
      message: `Auction "${updated.title}" was cancelled by staff: ${req.auditReason}`,
    }));
  if (notifDocs.length > 0) {
    await Notification.insertMany(notifDocs);
  }

  const io = req.app?.get('io');
  if (io) {
    io.to(`auction:${updated._id}`).emit('auction:ended', {
      auctionId: updated._id,
      winner: null,
      finalPrice: existing.currentPrice,
      reserveMet: false,
      cancelled: true,
      reason: req.auditReason,
    });
    emitStaffQueueUpdate(io, 'queue:applications', { type: 'auction_cancelled' });
  }

  await recordAudit(req, {
    action: 'auction.force_cancelled',
    targetType: 'Auction',
    targetId: updated._id,
    before: { status: existing.status, bidCount: existing.bidCount },
    after: { status: 'cancelled', voidedBidsCount, refundPlaceholderId: refundPlaceholder?._id || null },
    reason: req.auditReason,
  });

  res.status(200).json({
    auction: updated,
    voidedBidsCount,
    refundPlaceholder,
  });
});

const toggleFeatureAdminAuction = asyncHandler(async (req, res) => {
  const existing = await Auction.findById(req.params.id);
  if (!existing) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }
  const nextFeatured = !existing.featured;
  existing.featured = nextFeatured;
  existing.version = (existing.version || 0) + 1;
  await existing.save();

  await recordAudit(req, {
    action: nextFeatured ? 'auction.featured' : 'auction.unfeatured',
    targetType: 'Auction',
    targetId: existing._id,
    before: { featured: !nextFeatured },
    after: { featured: nextFeatured },
  });

  res.status(200).json({ auction: existing });
});

const bulkModerateAdminAuctions = asyncHandler(async (req, res) => {
  const { ids, action } = req.body;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50) {
    throw ApiError.badRequest('Select between 1 and 50 auctions', undefined, 'INVALID_BULK_IDS');
  }

  if (ids.length > 20) {
    const userWithSecrets = await User.findById(req.user._id).select(
      '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
    );
    await requireRecentReauth(userWithSecrets, req.body);
  }

  const targetModStatus = action === 'unhide' ? 'live_ok' : action === 'under_review' ? 'under_review' : 'hidden';
  const batchId = crypto.randomUUID();

  const updateSet =
    action === 'unhide'
      ? { moderationStatus: 'live_ok', hiddenReason: null, hiddenBy: null }
      : { moderationStatus: targetModStatus, hiddenReason: req.auditReason, hiddenBy: req.user._id };

  const result = await Auction.updateMany(
    { _id: { $in: ids } },
    { $set: updateSet, $inc: { version: 1 } }
  );

  await Promise.all(
    ids.map((id) =>
      recordAudit(req, {
        action: `auction.bulk_${action}`,
        targetType: 'Auction',
        targetId: id,
        after: { moderationStatus: targetModStatus },
        reason: req.auditReason,
        batchId,
      })
    )
  );

  res.status(200).json({
    ok: true,
    updatedCount: result.modifiedCount || 0,
    batchId,
  });
});

module.exports = {
  listAdminAuctions,
  getAdminAuctionDetail,
  moderateAdminAuction,
  extendAdminAuction,
  forceCancelAdminAuction,
  toggleFeatureAdminAuction,
  bulkModerateAdminAuctions,
};
