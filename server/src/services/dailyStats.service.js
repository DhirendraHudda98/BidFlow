const User = require('../models/User');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const AuditLog = require('../models/AuditLog');
const PlatformSettings = require('../models/PlatformSettings');
const DailyStat = require('../models/DailyStat');

function toDateBounds(dateStr) {
  const start = new Date(`${dateStr}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

function formatDateUTC(date) {
  return date.toISOString().slice(0, 10);
}

async function computeDailyStatForDate(dateStr) {
  const { start, end } = toDateBounds(dateStr);
  const platform = await PlatformSettings.findOne({ key: 'global' }).lean();
  const feeRate = (platform?.platformFeePercent ?? 5) / 100;

  const [newUsers, newSellers, createdAuctions, endedAuctions, totalBids, staffLogs] =
    await Promise.all([
      User.countDocuments({ createdAt: { $gte: start, $lt: end } }),
      User.countDocuments({ accountType: 'seller', createdAt: { $gte: start, $lt: end } }),
      Auction.find({ createdAt: { $gte: start, $lt: end } })
        .select('startPrice category')
        .lean(),
      Auction.find({ status: 'ended', endsAt: { $gte: start, $lt: end } })
        .select('currentPrice startPrice currentWinnerId reservePrice bidCount category')
        .lean(),
      Bid.countDocuments({ createdAt: { $gte: start, $lt: end } }),
      AuditLog.find({
        createdAt: { $gte: start, $lt: end },
        action: { $in: ['seller.approved', 'seller.rejected', 'seller.needs_info'] },
      })
        .select('action')
        .lean(),
    ]);

  const soldAuctions = endedAuctions.filter((a) => {
    if (!a.currentWinnerId) return false;
    if (a.reservePrice && a.currentPrice < a.reservePrice) return false;
    return true;
  });

  const gmv = soldAuctions.reduce((sum, a) => sum + (a.currentPrice || 0), 0);
  const auctionsCreated = createdAuctions.length;
  const auctionsEnded = endedAuctions.length;
  const auctionsSold = soldAuctions.length;
  const sellThroughRate = auctionsEnded > 0 ? Number((auctionsSold / auctionsEnded).toFixed(4)) : 0;

  const avgBidsPerAuction =
    auctionsEnded > 0
      ? Number(
          (endedAuctions.reduce((s, a) => s + (a.bidCount || 0), 0) / auctionsEnded).toFixed(2)
        )
      : 0;

  const avgStartPrice =
    auctionsCreated > 0
      ? Number(
          (createdAuctions.reduce((s, a) => s + (a.startPrice || 0), 0) / auctionsCreated).toFixed(2)
        )
      : 0;

  const avgFinalPrice =
    auctionsSold > 0 ? Number((gmv / auctionsSold).toFixed(2)) : 0;

  const catMap = new Map();
  for (const a of createdAuctions) {
    const key = a.category || 'Other';
    const cur = catMap.get(key) || { category: key, count: 0, gmv: 0 };
    cur.count += 1;
    catMap.set(key, cur);
  }
  for (const a of soldAuctions) {
    const key = a.category || 'Other';
    const cur = catMap.get(key) || { category: key, count: 0, gmv: 0 };
    cur.gmv = Number((cur.gmv + (a.currentPrice || 0)).toFixed(2));
    catMap.set(key, cur);
  }

  const staffDecisions = {
    approved: staffLogs.filter((l) => l.action === 'seller.approved').length,
    rejected: staffLogs.filter((l) => l.action === 'seller.rejected').length,
    needsInfo: staffLogs.filter((l) => l.action === 'seller.needs_info').length,
  };

  const payload = {
    date: dateStr,
    newUsers,
    newSellers,
    auctionsCreated,
    auctionsEnded,
    auctionsSold,
    sellThroughRate,
    gmv: Number(gmv.toFixed(2)),
    totalBids,
    avgBidsPerAuction,
    avgStartPrice,
    avgFinalPrice,
    platformFeeEstimate: Number((gmv * feeRate).toFixed(2)),
    categories: Array.from(catMap.values()).sort((a, b) => b.gmv - a.gmv || b.count - a.count),
    staffDecisions,
  };

  return DailyStat.findOneAndUpdate(
    { date: dateStr },
    { $set: payload },
    { upsert: true, new: true }
  ).lean();
}

async function rebuildDailyStatsRange(days = 30) {
  const results = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const dateStr = formatDateUTC(d);
    const stat = await computeDailyStatForDate(dateStr);
    results.push(stat);
  }
  return results;
}

module.exports = {
  formatDateUTC,
  computeDailyStatForDate,
  rebuildDailyStatsRange,
};
