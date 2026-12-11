const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const SellerApplication = require('../models/SellerApplication');
const ApprovalRequest = require('../models/ApprovalRequest');
const Report = require('../models/Report');
const RiskFlag = require('../models/RiskFlag');
const AuditLog = require('../models/AuditLog');
const DailyStat = require('../models/DailyStat');
const { can } = require('../auth/permissions');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { formatDateUTC, rebuildDailyStatsRange } = require('../services/dailyStats.service');

const RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

function buildDateList(days, offsetDays = 0) {
  const today = new Date();
  const list = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i - offsetDays)
    );
    list.push(formatDateUTC(d));
  }
  return list;
}

function summarizeSeries(series) {
  const totals = series.reduce(
    (acc, row) => {
      acc.newUsers += row.newUsers || 0;
      acc.newSellers += row.newSellers || 0;
      acc.auctionsCreated += row.auctionsCreated || 0;
      acc.auctionsEnded += row.auctionsEnded || 0;
      acc.auctionsSold += row.auctionsSold || 0;
      acc.gmv += row.gmv || 0;
      acc.totalBids += row.totalBids || 0;
      acc.platformFeeEstimate += row.platformFeeEstimate || 0;
      return acc;
    },
    {
      newUsers: 0,
      newSellers: 0,
      auctionsCreated: 0,
      auctionsEnded: 0,
      auctionsSold: 0,
      gmv: 0,
      totalBids: 0,
      platformFeeEstimate: 0,
    }
  );
  totals.gmv = Number(totals.gmv.toFixed(2));
  totals.platformFeeEstimate = Number(totals.platformFeeEstimate.toFixed(2));
  totals.sellThroughRate =
    totals.auctionsEnded > 0 ? Number((totals.auctionsSold / totals.auctionsEnded).toFixed(4)) : 0;

  const catMap = new Map();
  for (const row of series) {
    for (const c of row.categories || []) {
      const cur = catMap.get(c.category) || { category: c.category, count: 0, gmv: 0 };
      cur.count += c.count || 0;
      cur.gmv = Number((cur.gmv + (c.gmv || 0)).toFixed(2));
      catMap.set(c.category, cur);
    }
  }
  totals.topCategories = Array.from(catMap.values())
    .sort((a, b) => b.gmv - a.gmv || b.count - a.count)
    .slice(0, 6);

  return totals;
}

const getOverview = asyncHandler(async (req, res) => {
  const now = new Date();
  const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000);
  const oneHourAhead = new Date(now.getTime() + 60 * 60 * 1000);

  const needsAttention = {};

  if (can(req.user, 'seller:review')) {
    const [count, oldest] = await Promise.all([
      SellerApplication.countDocuments({ status: { $in: ['pending', 'needs_info'] } }),
      SellerApplication.findOne({ status: { $in: ['pending', 'needs_info'] } })
        .sort({ submittedAt: 1 })
        .select('submittedAt')
        .lean(),
    ]);
    needsAttention.sellerApplications = {
      count,
      oldestAt: oldest?.submittedAt || null,
      to: '/admin/sellers',
    };
  }

  if (can(req.user, 'report:review')) {
    const [count, oldest] = await Promise.all([
      Report.countDocuments({ status: { $in: ['open', 'in_review'] } }),
      Report.findOne({ status: { $in: ['open', 'in_review'] } })
        .sort({ createdAt: 1 })
        .select('createdAt')
        .lean(),
    ]);
    needsAttention.reports = {
      count,
      oldestAt: oldest?.createdAt || null,
      to: '/admin/reports',
    };
  }

  if (can(req.user, 'fraud:review')) {
    const [count, oldest] = await Promise.all([
      RiskFlag.countDocuments({ status: 'open' }),
      RiskFlag.findOne({ status: 'open' }).sort({ createdAt: 1 }).select('createdAt').lean(),
    ]);
    needsAttention.riskFlags = {
      count,
      oldestAt: oldest?.createdAt || null,
      to: '/admin/risk',
    };
  }

  if (can(req.user, 'staff:manage')) {
    const [count, oldest] = await Promise.all([
      ApprovalRequest.countDocuments({ status: 'pending', expiresAt: { $gt: now } }),
      ApprovalRequest.findOne({ status: 'pending', expiresAt: { $gt: now } })
        .sort({ createdAt: 1 })
        .select('createdAt')
        .lean(),
    ]);
    needsAttention.approvals = {
      count,
      oldestAt: oldest?.createdAt || null,
      to: '/admin/staff',
    };
  }

  if (can(req.user, 'system:view')) {
    needsAttention.failedJobs = { count: 0, oldestAt: null, to: '/admin/system' };
  }

  const [liveAuctions, bidsLast5Min, endingWithin1Hour] = await Promise.all([
    Auction.countDocuments({ status: 'live' }),
    Bid.countDocuments({ createdAt: { $gte: fiveMinAgo } }),
    Auction.countDocuments({ status: 'live', endsAt: { $gte: now, $lte: oneHourAhead } }),
  ]);

  const io = req.app?.get('io');
  const connectedSockets = io?.engine?.clientsCount ?? 0;

  const auditFilter = {};
  if (!can(req.user, 'audit:viewAll')) {
    auditFilter.actorId = req.user._id;
  }
  if (req.query.action) {
    auditFilter.action = String(req.query.action);
  }

  const recentActivity = await AuditLog.find(auditFilter)
    .populate('actorId', 'name email role')
    .sort({ createdAt: -1 })
    .limit(15)
    .lean();

  res.status(200).json({
    needsAttention,
    liveNow: {
      liveAuctions,
      bidsLast5Min,
      connectedSockets,
      endingWithin1Hour,
    },
    recentActivity,
    generatedAt: now.toISOString(),
  });
});

const getTrends = asyncHandler(async (req, res) => {
  const rangeKey = RANGE_DAYS[req.query.range] ? req.query.range : '30d';
  const days = RANGE_DAYS[rangeKey];
  const compare = req.query.compare === 'true';

  const currentDates = buildDateList(days, 0);
  const docs = await DailyStat.find({ date: { $in: currentDates } }).lean();
  const byDate = new Map(docs.map((d) => [d.date, d]));

  const series = currentDates.map(
    (date) =>
      byDate.get(date) || {
        date,
        newUsers: 0,
        newSellers: 0,
        auctionsCreated: 0,
        auctionsEnded: 0,
        auctionsSold: 0,
        sellThroughRate: 0,
        gmv: 0,
        totalBids: 0,
        platformFeeEstimate: 0,
        categories: [],
      }
  );

  const totals = summarizeSeries(series);
  let previousTotals = null;

  if (compare) {
    const prevDates = buildDateList(days, days);
    const prevDocs = await DailyStat.find({ date: { $in: prevDates } }).lean();
    previousTotals = summarizeSeries(prevDocs);
  }

  res.status(200).json({
    range: rangeKey,
    series,
    totals,
    previousTotals,
  });
});

const rebuildStats = asyncHandler(async (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.body?.days) || 30));
  const stats = await rebuildDailyStatsRange(days);

  await recordAudit(req, {
    action: 'stats.rebuilt',
    targetType: 'DailyStat',
    targetId: `last-${days}d`,
    after: { days, count: stats.length },
    reason: req.body?.reason || 'Manual daily stats rebuild',
  });

  res.status(200).json({ ok: true, count: stats.length });
});

module.exports = {
  getOverview,
  getTrends,
  rebuildStats,
};
