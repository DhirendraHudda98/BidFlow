const User = require('../models/User');
const Auction = require('../models/Auction');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const { cancelAuctionJobs } = require('../queues/auctionQueue');
const { sendEmail } = require('./notify.service');

function invalidateUserSockets(io, userId) {
  if (!io) return;
  const room = `user:${userId}`;
  io.to(room).emit('session:invalidate', { reason: 'Your session permissions changed' });
  io.in(room).disconnectSockets(true);
}

/**
 * Safely handles a seller's auctions on suspension or ban:
 * - scheduled/draft -> hidden
 * - live with 0 bids -> cancelled + jobs removed
 * - live with bids -> kept running to completion
 */
async function handleSellerAuctionsOnRestrict(sellerId, actorId, reason) {
  await Auction.updateMany(
    { sellerId, status: { $in: ['draft', 'scheduled'] } },
    {
      $set: {
        moderationStatus: 'hidden',
        hiddenReason: reason,
        hiddenBy: actorId,
      },
    }
  );

  const zeroBidLives = await Auction.find({
    sellerId,
    status: 'live',
    bidCount: 0,
  }).select('_id');

  for (const auction of zeroBidLives) {
    await Auction.updateOne({ _id: auction._id }, { $set: { status: 'cancelled' } });
    await cancelAuctionJobs(auction._id.toString());
  }

  return { cancelledZeroBidCount: zeroBidLives.length };
}

async function suspendSeller({ targetUserId, actor, days, permanent, reason, io, reqMeta = {} }) {
  const target = await User.findById(targetUserId);
  if (!target) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  if (target.accountType !== 'seller') {
    throw ApiError.badRequest('User is not a seller', undefined, 'NOT_A_SELLER');
  }

  const before = { sellerStatus: target.sellerStatus };
  const suspendedUntil = permanent ? null : new Date(Date.now() + (days || 7) * 24 * 60 * 60 * 1000);

  const updated = await User.findByIdAndUpdate(
    target._id,
    {
      $set: {
        sellerStatus: 'suspended',
        sellerSuspendedUntil: suspendedUntil,
      },
      $inc: { tokenVersion: 1 },
    },
    { new: true }
  );

  const auctionStats = await handleSellerAuctionsOnRestrict(target._id, actor._id, reason);

  await Notification.create({
    userId: target._id,
    type: 'seller_suspended',
    auctionId: target._id,
    message: `Your seller privileges were suspended: ${reason}`,
  });

  await AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'seller.suspended',
    targetType: 'User',
    targetId: target._id.toString(),
    before,
    after: { sellerStatus: 'suspended', permanent: Boolean(permanent), ...auctionStats },
    reason,
    ip: reqMeta.ip || '',
    userAgent: reqMeta.userAgent || '',
  });

  await sendEmail({
    to: target.email,
    subject: 'BidFlow Seller Account Suspended',
    text: `Hi ${target.name},\n\nYour seller account has been suspended.\nReason: ${reason}`,
  });

  invalidateUserSockets(io, target._id.toString());
  return updated;
}

async function reinstateSeller({ targetUserId, actor, reason = 'Reinstated by staff', reqMeta = {} }) {
  const target = await User.findById(targetUserId);
  if (!target) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  const updated = await User.findByIdAndUpdate(
    target._id,
    {
      $set: { sellerStatus: 'approved', sellerSuspendedUntil: null },
      $inc: { tokenVersion: 1 },
    },
    { new: true }
  );

  await AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'seller.reinstated',
    targetType: 'User',
    targetId: target._id.toString(),
    before: { sellerStatus: target.sellerStatus },
    after: { sellerStatus: 'approved' },
    reason,
    ip: reqMeta.ip || '',
    userAgent: reqMeta.userAgent || '',
  });

  return updated;
}

async function banUser({ targetUserId, actor, reason, io, reqMeta = {} }) {
  const target = await User.findById(targetUserId);
  if (!target) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
  if (target._id.equals(actor._id)) {
    throw ApiError.badRequest('Admins cannot ban themselves', undefined, 'SELF_BAN_FORBIDDEN');
  }

  const updated = await User.findByIdAndUpdate(
    target._id,
    {
      $set: { accountStatus: 'banned' },
      $inc: { tokenVersion: 1 },
    },
    { new: true }
  );

  if (target.accountType === 'seller') {
    await handleSellerAuctionsOnRestrict(target._id, actor._id, reason);
  }

  await AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'user.banned',
    targetType: 'User',
    targetId: target._id.toString(),
    before: { accountStatus: target.accountStatus },
    after: { accountStatus: 'banned' },
    reason,
    ip: reqMeta.ip || '',
    userAgent: reqMeta.userAgent || '',
  });

  invalidateUserSockets(io, target._id.toString());
  return updated;
}

async function unbanUser({ targetUserId, actor, reason = 'Unbanned by admin', reqMeta = {} }) {
  const target = await User.findById(targetUserId);
  if (!target) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

  const updated = await User.findByIdAndUpdate(
    target._id,
    { $set: { accountStatus: 'active' } },
    { new: true }
  );

  await AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'user.unbanned',
    targetType: 'User',
    targetId: target._id.toString(),
    before: { accountStatus: target.accountStatus },
    after: { accountStatus: 'active' },
    reason,
    ip: reqMeta.ip || '',
    userAgent: reqMeta.userAgent || '',
  });

  return updated;
}

async function moderateAuction({ auctionId, actor, hide, reason = '', reqMeta = {} }) {
  const auction = await Auction.findById(auctionId);
  if (!auction) throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');

  const nextStatus = hide ? 'hidden' : 'live_ok';
  const updated = await Auction.findByIdAndUpdate(
    auction._id,
    {
      $set: {
        moderationStatus: nextStatus,
        hiddenReason: hide ? reason : null,
        hiddenBy: hide ? actor._id : null,
      },
    },
    { new: true }
  );

  if (hide) {
    await Notification.create({
      userId: auction.sellerId,
      type: 'listing_hidden',
      auctionId: auction._id,
      message: `Your listing "${auction.title}" was hidden by moderation: ${reason}`,
    });
  }

  await AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role,
    action: hide ? 'listing.hidden' : 'listing.unhidden',
    targetType: 'Auction',
    targetId: auction._id.toString(),
    before: { moderationStatus: auction.moderationStatus },
    after: { moderationStatus: nextStatus },
    reason,
    ip: reqMeta.ip || '',
    userAgent: reqMeta.userAgent || '',
  });

  return updated;
}

module.exports = {
  invalidateUserSockets,
  suspendSeller,
  reinstateSeller,
  banUser,
  unbanUser,
  moderateAuction,
};
