const Report = require('../models/Report');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const User = require('../models/User');
const { emitStaffQueueUpdate } = require('../sockets/staff.socket');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

async function getReporterReliability(userId) {
  const [totalResolved, dismissedCount] = await Promise.all([
    Report.countDocuments({
      reporterIds: userId,
      status: { $in: ['actioned', 'dismissed'] },
    }),
    Report.countDocuments({
      reporterIds: userId,
      status: 'dismissed',
    }),
  ]);
  const dismissRate = totalResolved > 0 ? dismissedCount / totalResolved : 0;
  const lowReliability = totalResolved >= 3 && dismissRate >= 0.75;
  return { totalResolved, dismissedCount, dismissRate: Number(dismissRate.toFixed(2)), lowReliability };
}

async function computePriority({ targetType, targetId, reporterCount, lowReliability }) {
  let score = 10 + Math.min(40, (reporterCount - 1) * 10);
  if (lowReliability) score -= 20;

  if (targetType === 'auction') {
    const auction = await Auction.findById(targetId)
      .select('currentPrice endsAt status')
      .lean();
    if (auction) {
      if (auction.currentPrice >= 500) score += 15;
      if (auction.status === 'live') {
        const msLeft = new Date(auction.endsAt).getTime() - Date.now();
        if (msLeft > 0 && msLeft <= 2 * 60 * 60 * 1000) score += 15;
      }
    }
  }
  return Math.max(1, score);
}

const createReport = asyncHandler(async (req, res) => {
  const { targetType, targetId, reason, description = '' } = req.body;
  const userId = req.user._id;

  // Daily rate limit: 10 reports per 24h
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentCount = await Report.countDocuments({
    reporterIds: userId,
    createdAt: { $gte: since },
  });
  if (recentCount >= 10) {
    throw ApiError.tooManyRequests('Daily report limit (10) reached', 'REPORT_RATE_LIMIT');
  }

  // Verify target exists & prevent self-reporting
  if (targetType === 'auction') {
    const auction = await Auction.findById(targetId).select('sellerId').lean();
    if (!auction) throw ApiError.notFound('Auction not found', 'TARGET_NOT_FOUND');
    if (auction.sellerId.toString() === userId.toString()) {
      throw ApiError.badRequest('You cannot report your own listing', undefined, 'CANNOT_REPORT_SELF');
    }
  } else if (targetType === 'user') {
    const targetUser = await User.findById(targetId).select('_id').lean();
    if (!targetUser) throw ApiError.notFound('User not found', 'TARGET_NOT_FOUND');
    if (targetUser._id.toString() === userId.toString()) {
      throw ApiError.badRequest('You cannot report yourself', undefined, 'CANNOT_REPORT_SELF');
    }
  } else if (targetType === 'bid') {
    const bid = await Bid.findById(targetId).select('bidderId').lean();
    if (!bid) throw ApiError.notFound('Bid not found', 'TARGET_NOT_FOUND');
    if (bid.bidderId.toString() === userId.toString()) {
      throw ApiError.badRequest('You cannot report your own bid', undefined, 'CANNOT_REPORT_SELF');
    }
  }

  const reliability = await getReporterReliability(userId);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const existing = await Report.findOne({
    targetType,
    targetId,
    status: { $in: ['open', 'in_review'] },
    createdAt: { $gte: sevenDaysAgo },
  });

  if (existing) {
    const alreadyReported = existing.reporterIds.some((id) => id.toString() === userId.toString());
    if (alreadyReported) {
      return res.status(200).json({ report: existing, merged: true, duplicate: true });
    }
    existing.reporterIds.push(userId);
    if (description && !existing.description.includes(description)) {
      existing.description = `${existing.description}\n[Additional report]: ${description}`.slice(0, 1000);
    }
    existing.priority = await computePriority({
      targetType,
      targetId,
      reporterCount: existing.reporterIds.length,
      lowReliability: reliability.lowReliability,
    });
    existing.version = (existing.version || 0) + 1;
    await existing.save();

    emitStaffQueueUpdate(req.app?.get('io'), 'queue:reports', { type: 'report_merged' });
    return res.status(200).json({ report: existing, merged: true, duplicate: false });
  }

  const priority = await computePriority({
    targetType,
    targetId,
    reporterCount: 1,
    lowReliability: reliability.lowReliability,
  });

  const report = await Report.create({
    reporterIds: [userId],
    targetType,
    targetId,
    reason,
    description,
    priority,
  });

  emitStaffQueueUpdate(req.app?.get('io'), 'queue:reports', { type: 'report_created' });
  res.status(201).json({ report, merged: false, duplicate: false });
});

module.exports = {
  createReport,
  getReporterReliability,
};
