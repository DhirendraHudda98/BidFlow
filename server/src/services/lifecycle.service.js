const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Notification = require('../models/Notification');
const Watchlist = require('../models/Watchlist');
const { formatAuctionPublic } = require('./auction.service');
const { scheduleAuctionJobs, rescheduleAuctionClose } = require('../queues/auctionQueue');
const notifyService = require('./notify.service');
const logger = require('../utils/logger');

async function startAuction(auctionId) {
  const now = new Date();
  const auction = await Auction.findOneAndUpdate(
    { _id: auctionId, status: 'scheduled', startsAt: { $lte: now } },
    { $set: { status: 'live' } },
    { new: true }
  );
  return auction;
}

async function closeAuction(auctionId, onEnded = null) {
  const existing = await Auction.findById(auctionId).select('+reservePrice');
  if (!existing) {
    return { closed: false, reason: 'not_found' };
  }

  if (existing.status !== 'live') {
    return { closed: false, reason: 'not_live' };
  }

  const now = new Date();
  if (existing.endsAt > now) {
    await rescheduleAuctionClose(auctionId.toString(), existing.endsAt);
    return { closed: false, rescheduled: true, endsAt: existing.endsAt };
  }

  // Conditional atomic update guarantees idempotency across concurrent workers/boot recovery
  const closed = await Auction.findOneAndUpdate(
    { _id: auctionId, status: 'live' },
    { $set: { status: 'ended' } },
    { new: true }
  )
    .select('+reservePrice')
    .populate('currentWinnerId', 'name email')
    .populate('sellerId', 'name email');

  if (!closed) {
    return { closed: false, reason: 'already_closed' };
  }

  const reserveMet =
    closed.reservePrice === null || closed.reservePrice === undefined
      ? true
      : closed.currentPrice >= closed.reservePrice;

  const hasWinner = Boolean(reserveMet && closed.currentWinnerId);
  const winnerId = hasWinner ? closed.currentWinnerId._id : null;

  const notifications = [];

  if (hasWinner) {
    notifications.push({
      userId: winnerId,
      type: 'won',
      auctionId: closed._id,
      message: `You won "${closed.title}" for $${closed.currentPrice.toFixed(2)}!`,
    });
    notifications.push({
      userId: closed.sellerId._id,
      type: 'sold',
      auctionId: closed._id,
      message: `Your auction "${closed.title}" sold for $${closed.currentPrice.toFixed(2)}.`,
    });
  } else {
    notifications.push({
      userId: closed.sellerId._id,
      type: 'unsold',
      auctionId: closed._id,
      message: `Your auction "${closed.title}" ended without meeting the reserve/having bids.`,
    });
  }

  const bidderIds = await Bid.distinct('bidderId', { auctionId: closed._id });
  for (const bidderId of bidderIds) {
    if (winnerId && bidderId.equals(winnerId)) continue;
    notifications.push({
      userId: bidderId,
      type: 'lost',
      auctionId: closed._id,
      message: `Auction "${closed.title}" has ended. Final price: $${closed.currentPrice.toFixed(2)}.`,
    });
  }

  if (notifications.length > 0) {
    await Notification.insertMany(notifications);
  }

  await notifyService.sendAuctionClosedEmails({
    auction: closed,
    winnerUser: closed.currentWinnerId,
    sellerUser: closed.sellerId,
    reserveMet,
  });

  const result = {
    closed: true,
    auction: formatAuctionPublic(closed),
    winner: hasWinner
      ? { id: winnerId.toString(), name: closed.currentWinnerId.name }
      : null,
    finalPrice: closed.currentPrice,
    reserveMet,
  };

  if (typeof onEnded === 'function') {
    await onEnded(result);
  }

  return result;
}

async function notifyEndingSoon(auctionId) {
  const auction = await Auction.findById(auctionId).select('title status');
  if (!auction || auction.status !== 'live') {
    return 0;
  }

  const [bidderIds, watcherIds] = await Promise.all([
    Bid.distinct('bidderId', { auctionId }),
    Watchlist.distinct('userId', { auctionId }),
  ]);

  const uniqueUserIds = new Set([
    ...bidderIds.map((id) => id.toString()),
    ...watcherIds.map((id) => id.toString()),
  ]);

  if (uniqueUserIds.size === 0) return 0;

  const docs = Array.from(uniqueUserIds).map((userId) => ({
    userId,
    type: 'ending_soon',
    auctionId,
    message: `Hurry! "${auction.title}" is ending in 15 minutes.`,
  }));

  await Notification.insertMany(docs);
  return docs.length;
}

/**
 * Boot recovery routine: closes overdue live auctions, starts due scheduled auctions,
 * and ensures BullMQ jobs exist for all remaining scheduled/live auctions.
 */
async function recoverAuctions(onEnded = null) {
  const now = new Date();

  const overdueLive = await Auction.find({
    status: 'live',
    endsAt: { $lte: now },
  }).select('_id');

  for (const auction of overdueLive) {
    await closeAuction(auction._id, onEnded);
  }

  const dueScheduled = await Auction.find({
    status: 'scheduled',
    startsAt: { $lte: now },
    endsAt: { $gt: now },
  }).select('_id');

  for (const auction of dueScheduled) {
    await startAuction(auction._id);
  }

  const activeAuctions = await Auction.find({
    status: { $in: ['scheduled', 'live'] },
    endsAt: { $gt: now },
  }).select('_id status startsAt endsAt');

  for (const auction of activeAuctions) {
    await scheduleAuctionJobs(auction);
  }

  logger.info(
    {
      closedOverdue: overdueLive.length,
      startedDue: dueScheduled.length,
      scheduledActive: activeAuctions.length,
    },
    'Auction boot recovery complete'
  );
}

module.exports = {
  startAuction,
  closeAuction,
  notifyEndingSoon,
  recoverAuctions,
};
