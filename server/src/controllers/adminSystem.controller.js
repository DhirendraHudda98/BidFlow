const mongoose = require('mongoose');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const User = require('../models/User');
const SellerApplication = require('../models/SellerApplication');
const ErrorEvent = require('../models/ErrorEvent');
const PlatformSettings = require('../models/PlatformSettings');
const { getAuctionQueue } = require('../queues/auctionQueue');
const { getCircuitStatus } = require('../ai/pipeline.service');
const { closeAuction } = require('../services/lifecycle.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');

const getSystemHealth = asyncHandler(async (req, res) => {
  const mongoStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const mongoState = mongoStates[mongoose.connection.readyState] || 'unknown';

  const queue = getAuctionQueue();
  let queueCounts = null;
  let isPaused = false;
  if (queue) {
    try {
      queueCounts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
      isPaused = await queue.isPaused();
    } catch {
      queueCounts = null;
    }
  }

  const [recentErrors, platform] = await Promise.all([
    ErrorEvent.find({}).sort({ lastSeen: -1 }).limit(20).lean(),
    PlatformSettings.findOne({ key: 'global' }).lean(),
  ]);

  const io = req.app?.get('io');

  res.status(200).json({
    mongoState,
    redisConfigured: Boolean(queue),
    uptimeSeconds: Math.floor(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    connectedSockets: io?.engine?.clientsCount ?? 0,
    queue: queueCounts ? { counts: queueCounts, isPaused } : null,
    recentErrors,
    maintenanceMode: platform?.maintenanceMode || { enabled: false, message: '' },
    aiCircuit: getCircuitStatus(),
  });
});

const controlQueue = asyncHandler(async (req, res) => {
  const { action } = req.params;
  const queue = getAuctionQueue();
  if (!queue) {
    throw ApiError.badRequest('Redis/BullMQ queue is not enabled in this environment', undefined, 'QUEUE_DISABLED');
  }

  if (action === 'pause') {
    await queue.pause();
  } else if (action === 'resume') {
    await queue.resume();
  } else if (action === 'retry_failed') {
    const failed = await queue.getFailed(0, 50);
    await Promise.all(failed.map((job) => job.retry()));
  } else {
    throw ApiError.badRequest('Unsupported queue action', undefined, 'INVALID_QUEUE_ACTION');
  }

  await recordAudit(req, {
    action: `queue.${action}`,
    targetType: 'Queue',
    targetId: 'auction-lifecycle',
  });

  res.status(200).json({ ok: true, action });
});

const runConsistencyChecks = asyncHandler(async (_req, res) => {
  const now = new Date();

  const [overdueLive, approvedSellers, activeAuctions] = await Promise.all([
    Auction.find({ status: 'live', endsAt: { $lte: now } })
      .select('_id title endsAt')
      .limit(50)
      .lean(),
    User.find({ accountType: 'seller', sellerStatus: 'approved' })
      .select('_id name email')
      .limit(100)
      .lean(),
    Auction.find({ status: { $in: ['live', 'ended'] }, bidCount: { $gt: 0 } })
      .select('_id title currentPrice')
      .limit(100)
      .lean(),
  ]);

  // Check approved sellers missing an approved SellerApplication
  const sellerIds = approvedSellers.map((u) => u._id);
  const approvedApps = await SellerApplication.distinct('userId', {
    userId: { $in: sellerIds },
    status: 'approved',
  });
  const appSet = new Set(approvedApps.map((id) => id.toString()));
  const missingApps = approvedSellers.filter((u) => !appSet.has(u._id.toString()));

  // Check price mismatches against max non-voided bid
  const auctionIds = activeAuctions.map((a) => a._id);
  const maxBids = await Bid.aggregate([
    { $match: { auctionId: { $in: auctionIds }, voided: { $ne: true } } },
    { $group: { _id: '$auctionId', maxAmount: { $max: '$amount' } } },
  ]);
  const maxBidMap = new Map(maxBids.map((b) => [b._id.toString(), b.maxAmount]));
  const priceMismatches = activeAuctions.filter((a) => {
    const maxAmt = maxBidMap.get(a._id.toString());
    return maxAmt !== undefined && a.currentPrice < maxAmt;
  });

  res.status(200).json({
    checkedAt: now.toISOString(),
    findings: {
      overdueLiveAuctions: overdueLive,
      approvedSellersMissingApplication: missingApps,
      priceMismatchAuctions: priceMismatches,
    },
  });
});

const fixConsistencyFinding = asyncHandler(async (req, res) => {
  const { type, targetId } = req.body;
  if (!type || !targetId) {
    throw ApiError.badRequest('Finding type and targetId are required', undefined, 'INVALID_FIX');
  }

  let detail = {};
  if (type === 'overdue_live') {
    const result = await closeAuction(targetId);
    detail = { closed: Boolean(result?.closed) };
  } else if (type === 'price_mismatch') {
    const topBid = await Bid.findOne({ auctionId: targetId, voided: { $ne: true } })
      .sort({ amount: -1 })
      .lean();
    if (!topBid) {
      throw ApiError.notFound('No valid bid found for auction');
    }
    await Auction.updateOne(
      { _id: targetId },
      { $set: { currentPrice: topBid.amount, currentWinnerId: topBid.bidderId } }
    );
    detail = { syncedPrice: topBid.amount };
  } else {
    throw ApiError.badRequest('Unsupported fix type', undefined, 'UNSUPPORTED_FIX');
  }

  await recordAudit(req, {
    action: `consistency.fix_${type}`,
    targetType: 'Auction',
    targetId,
    after: detail,
    reason: req.auditReason,
  });

  res.status(200).json({ ok: true, detail });
});

module.exports = {
  getSystemHealth,
  controlQueue,
  runConsistencyChecks,
  fixConsistencyFinding,
};
