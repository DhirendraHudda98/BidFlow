const Report = require('../models/Report');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const User = require('../models/User');
const Notification = require('../models/Notification');
const moderationService = require('../services/moderation.service');
const { can } = require('../auth/permissions');
const { emitStaffQueueUpdate } = require('../sockets/staff.socket');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { getReporterReliability } = require('./report.controller');

const CLAIM_DURATION_MS = 30 * 60 * 1000;

const listAdminReports = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter = {};
  if (req.query.status && req.query.status !== 'all') {
    filter.status = String(req.query.status);
  }
  if (req.query.reason) filter.reason = String(req.query.reason);
  if (req.query.targetType) filter.targetType = String(req.query.targetType);
  if (req.query.assignedToMe === 'true') filter.assignedTo = req.user._id;

  const [items, total] = await Promise.all([
    Report.find(filter)
      .populate('assignedTo', 'name role')
      .populate('reporterIds', 'name')
      .sort({ priority: -1, createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Report.countDocuments(filter),
  ]);

  res.status(200).json({ items, page, limit, total });
});

const getAdminReportDetail = asyncHandler(async (req, res) => {
  const report = await Report.findById(req.params.id)
    .populate('assignedTo', 'name role')
    .populate('reporterIds', 'name')
    .populate('resolution.resolvedBy', 'name role')
    .lean();

  if (!report) {
    throw ApiError.notFound('Report not found', 'REPORT_NOT_FOUND');
  }

  let target = null;
  if (report.targetType === 'auction') {
    target = await Auction.findById(report.targetId)
      .populate('sellerId', 'name sellerStatus accountStatus')
      .lean();
  } else if (report.targetType === 'user') {
    target = await User.findById(report.targetId)
      .select('name accountType role sellerStatus accountStatus createdAt')
      .lean();
  } else if (report.targetType === 'bid') {
    target = await Bid.findById(report.targetId)
      .populate('bidderId', 'name accountStatus')
      .populate('auctionId', 'title status currentPrice')
      .lean();
  }

  const [otherReports, reporterStats] = await Promise.all([
    Report.find({
      targetType: report.targetType,
      targetId: report.targetId,
      _id: { $ne: report._id },
    })
      .select('reason status createdAt reporterIds')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    report.reporterIds?.[0]?._id
      ? getReporterReliability(report.reporterIds[0]._id)
      : Promise.resolve(null),
  ]);

  res.status(200).json({ report, target, otherReports, reporterStats });
});

const claimReport = asyncHandler(async (req, res) => {
  const now = new Date();
  const claimedUntil = new Date(now.getTime() + CLAIM_DURATION_MS);

  const report = await Report.findOneAndUpdate(
    {
      _id: req.params.id,
      status: { $in: ['open', 'in_review'] },
      $or: [
        { assignedTo: null },
        { assignedTo: req.user._id },
        { claimedUntil: { $lte: now } },
      ],
    },
    {
      $set: {
        assignedTo: req.user._id,
        claimedUntil,
        status: 'in_review',
      },
      $inc: { version: 1 },
    },
    { new: true }
  ).populate('assignedTo', 'name role');

  if (!report) {
    throw ApiError.conflict('Report is already claimed by another staff member or resolved', 'ALREADY_CLAIMED');
  }

  res.status(200).json({ report });
});

const resolveReport = asyncHandler(async (req, res) => {
  const { action } = req.body;
  const report = await Report.findById(req.params.id);
  if (!report) {
    throw ApiError.notFound('Report not found', 'REPORT_NOT_FOUND');
  }
  if (['actioned', 'dismissed'].includes(report.status)) {
    throw ApiError.conflict('Report is already resolved', 'ALREADY_RESOLVED');
  }

  let targetUserId = null;
  let targetAuction = null;
  if (report.targetType === 'auction') {
    targetAuction = await Auction.findById(report.targetId);
    targetUserId = targetAuction?.sellerId;
  } else if (report.targetType === 'user') {
    targetUserId = report.targetId;
  } else if (report.targetType === 'bid') {
    const bid = await Bid.findById(report.targetId).lean();
    targetUserId = bid?.bidderId;
    if (bid?.auctionId) {
      targetAuction = await Auction.findById(bid.auctionId);
    }
  }

  if (action === 'hide_listing') {
    if (!can(req.user, 'auction:hide')) throw ApiError.forbidden('Missing permission: auction:hide');
    if (targetAuction) {
      targetAuction.moderationStatus = 'hidden';
      targetAuction.hiddenReason = req.auditReason;
      targetAuction.hiddenBy = req.user._id;
      await targetAuction.save();
    }
  } else if (action === 'warn_seller') {
    if (targetUserId) {
      await Notification.create({
        userId: targetUserId,
        type: 'listing_hidden',
        auctionId: targetAuction?._id || null,
        message: `Moderation warning: ${req.auditReason}`,
      });
    }
  } else if (action === 'suspend_seller') {
    if (!can(req.user, 'seller:suspend', { days: 7 })) {
      throw ApiError.forbidden('Missing permission: seller:suspend');
    }
    if (targetUserId) {
      await User.findByIdAndUpdate(targetUserId, {
        $set: {
          sellerStatus: 'suspended',
          sellerSuspendedUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    }
  } else if (action === 'ban_user') {
    if (!can(req.user, 'user:ban')) throw ApiError.forbidden('Missing permission: user:ban');
    if (targetUserId) {
      await moderationService.banUser({
        targetUserId: targetUserId.toString(),
        actor: req.user,
        reason: req.auditReason,
        io: req.app?.get('io'),
        reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
      });
    }
  } else if (action !== 'dismiss') {
    throw ApiError.badRequest('Invalid resolution action', undefined, 'INVALID_ACTION');
  }

  report.status = action === 'dismiss' ? 'dismissed' : 'actioned';
  report.resolution = {
    action,
    note: req.auditReason,
    resolvedBy: req.user._id,
    resolvedAt: new Date(),
  };
  report.version = (report.version || 0) + 1;
  await report.save();

  // Notify reporters with generic outcome message (no target identity leaked)
  const outcomeMsg =
    action === 'dismiss'
      ? 'Thank you for your report. Our moderation team reviewed it and found no policy violation at this time.'
      : 'Thank you for your report. Our moderation team reviewed it and took appropriate action.';

  if (report.reporterIds?.length > 0) {
    await Notification.insertMany(
      report.reporterIds.map((uid) => ({
        userId: uid,
        type: 'listing_hidden',
        message: outcomeMsg,
      }))
    );
  }

  await recordAudit(req, {
    action: `report.${action}`,
    targetType: 'Report',
    targetId: report._id,
    after: { status: report.status, action },
    reason: req.auditReason,
  });

  emitStaffQueueUpdate(req.app?.get('io'), 'queue:reports', { type: 'report_resolved' });
  res.status(200).json({ report });
});

module.exports = {
  listAdminReports,
  getAdminReportDetail,
  claimReport,
  resolveReport,
};
