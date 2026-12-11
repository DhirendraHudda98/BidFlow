const crypto = require('crypto');
const env = require('../config/env');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Session = require('../models/Session');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const RiskFlag = require('../models/RiskFlag');
const { emitStaffQueueUpdate } = require('../sockets/staff.socket');

const DEFAULT_RISK_RULES = {
  enabled: {
    seller_bidder_link: true,
    shill_pattern: true,
    bid_velocity: true,
    last_second_manipulation: true,
    new_account_high_value: true,
    multi_account: true,
    ban_evasion: true,
  },
  bidVelocityMaxPerMin: 8,
  newAccountDays: 7,
  newAccountHighValueAmount: 500,
  multiAccountIpThreshold: 3,
  lastSecondExtensionsThreshold: 3,
  autoHoldOnHighRisk: false,
};

function hashIp(ip) {
  if (!ip) return null;
  const windowKey = new Date().toISOString().slice(0, 7); // monthly rotating salt
  return crypto
    .createHash('sha256')
    .update(`${env.JWT_SECRET}:${windowKey}:${ip}`)
    .digest('hex')
    .slice(0, 16);
}

async function getRiskConfig() {
  const doc = await PlatformSettings.findOne({ key: 'global' }).lean();
  const cfg = doc?.riskRules || {};
  return {
    ...DEFAULT_RISK_RULES,
    ...cfg,
    enabled: { ...DEFAULT_RISK_RULES.enabled, ...(cfg.enabled || {}) },
  };
}

async function recordFlagIfNew({ ruleType, severity, score, userId, auctionId, evidence, dryRun, io }) {
  if (dryRun) {
    return { ruleType, severity, score, userId, auctionId, evidence, simulated: true };
  }

  const existing = await RiskFlag.findOne({
    ruleType,
    userId: userId || null,
    auctionId: auctionId || null,
    status: 'open',
  })
    .select('_id')
    .lean();

  if (existing) return null;

  const flag = await RiskFlag.create({
    ruleType,
    severity,
    score,
    userId: userId || null,
    auctionId: auctionId || null,
    evidence,
  });

  emitStaffQueueUpdate(io, 'queue:risk', { type: 'risk_flag_created', ruleType, severity });
  return flag;
}

async function evaluateBidRisk({ auctionId, userId, amount, dryRun = false, io = null, configOverride = null }) {
  const cfg = configOverride || (await getRiskConfig());
  const findings = [];

  const [auction, bidder] = await Promise.all([
    Auction.findById(auctionId).select('sellerId extensionCount moderationStatus status currentPrice').lean(),
    User.findById(userId).select('createdAt sellerProfile.phone').lean(),
  ]);
  if (!auction || !bidder) return findings;

  // 1. New account high-value activity
  if (cfg.enabled.new_account_high_value) {
    const ageDays = (Date.now() - new Date(bidder.createdAt).getTime()) / (24 * 60 * 60 * 1000);
    if (ageDays <= cfg.newAccountDays && amount >= cfg.newAccountHighValueAmount) {
      const f = await recordFlagIfNew({
        ruleType: 'new_account_high_value',
        severity: 'medium',
        score: 60,
        userId,
        auctionId,
        evidence: { ageDays: Number(ageDays.toFixed(1)), amount, threshold: cfg.newAccountHighValueAmount },
        dryRun,
        io,
      });
      if (f) findings.push(f);
    }
  }

  // 2. Bid velocity (bids in last 60s)
  if (cfg.enabled.bid_velocity) {
    const oneMinAgo = new Date(Date.now() - 60 * 1000);
    const recentBids = await Bid.find({ bidderId: userId, createdAt: { $gte: oneMinAgo } })
      .sort({ createdAt: 1 })
      .select('_id createdAt')
      .lean();
    if (recentBids.length >= cfg.bidVelocityMaxPerMin) {
      const f = await recordFlagIfNew({
        ruleType: 'bid_velocity',
        severity: 'high',
        score: 80,
        userId,
        auctionId,
        evidence: { bidsLast60s: recentBids.length, threshold: cfg.bidVelocityMaxPerMin },
        dryRun,
        io,
      });
      if (f) findings.push(f);
    }
  }

  // 3. Last-second manipulation
  if (cfg.enabled.last_second_manipulation && (auction.extensionCount || 0) >= cfg.lastSecondExtensionsThreshold) {
    const f = await recordFlagIfNew({
      ruleType: 'last_second_manipulation',
      severity: 'medium',
      score: 65,
      userId,
      auctionId,
      evidence: { extensionCount: auction.extensionCount, threshold: cfg.lastSecondExtensionsThreshold },
      dryRun,
      io,
    });
    if (f) findings.push(f);
  }

  // 4. Shill pattern: bidder has >= 5 bids on same seller's auctions & 0 wins
  if (cfg.enabled.shill_pattern && auction.sellerId) {
    const sellerAuctionIds = await Auction.distinct('_id', { sellerId: auction.sellerId });
    const [bidsOnSeller, winsOnSeller] = await Promise.all([
      Bid.countDocuments({ bidderId: userId, auctionId: { $in: sellerAuctionIds } }),
      Auction.countDocuments({
        sellerId: auction.sellerId,
        currentWinnerId: userId,
        status: 'ended',
      }),
    ]);
    if (bidsOnSeller >= 5 && winsOnSeller === 0) {
      const f = await recordFlagIfNew({
        ruleType: 'shill_pattern',
        severity: 'high',
        score: 85,
        userId,
        auctionId,
        evidence: { sellerId: auction.sellerId, bidsOnSeller, winsOnSeller },
        dryRun,
        io,
      });
      if (f) findings.push(f);
    }
  }

  // IP-based rules (hashed only): seller_bidder_link, multi_account, ban_evasion
  const bidderSessions = await Session.find({ userId, ip: { $ne: '' } }).select('ip').lean();
  const bidderIps = Array.from(new Set(bidderSessions.map((s) => s.ip).filter(Boolean)));

  if (bidderIps.length > 0) {
    // 5. Seller-bidder IP link
    if (cfg.enabled.seller_bidder_link && auction.sellerId) {
      const sellerSession = await Session.findOne({
        userId: auction.sellerId,
        ip: { $in: bidderIps },
      })
        .select('ip')
        .lean();
      if (sellerSession) {
        const f = await recordFlagIfNew({
          ruleType: 'seller_bidder_link',
          severity: 'high',
          score: 90,
          userId,
          auctionId,
          evidence: { sellerId: auction.sellerId, ipHash: hashIp(sellerSession.ip) },
          dryRun,
          io,
        });
        if (f) findings.push(f);
      }
    }

    // 6. Multi-account sharing IP
    if (cfg.enabled.multi_account) {
      const sharingUsers = await Session.distinct('userId', { ip: { $in: bidderIps } });
      if (sharingUsers.length >= cfg.multiAccountIpThreshold) {
        const f = await recordFlagIfNew({
          ruleType: 'multi_account',
          severity: 'medium',
          score: 70,
          userId,
          auctionId,
          evidence: { accountCount: sharingUsers.length, ipHash: hashIp(bidderIps[0]) },
          dryRun,
          io,
        });
        if (f) findings.push(f);
      }
    }

    // 7. Ban evasion (shares IP with banned user)
    if (cfg.enabled.ban_evasion) {
      const sameIpUserIds = await Session.distinct('userId', {
        ip: { $in: bidderIps },
        userId: { $ne: userId },
      });
      if (sameIpUserIds.length > 0) {
        const bannedMatch = await User.findOne({
          _id: { $in: sameIpUserIds },
          accountStatus: 'banned',
        })
          .select('_id')
          .lean();
        if (bannedMatch) {
          const f = await recordFlagIfNew({
            ruleType: 'ban_evasion',
            severity: 'high',
            score: 95,
            userId,
            auctionId,
            evidence: { matchedBannedUserId: bannedMatch._id, ipHash: hashIp(bidderIps[0]) },
            dryRun,
            io,
          });
          if (f) findings.push(f);
        }
      }
    }
  }

  // Optional auto-hold on high risk
  if (!dryRun && cfg.autoHoldOnHighRisk && findings.some((f) => f.severity === 'high')) {
    await Auction.updateOne(
      { _id: auctionId, moderationStatus: 'live_ok' },
      { $set: { moderationStatus: 'under_review', hiddenReason: 'Auto-held by high-severity risk flag' } }
    );
  }

  return findings;
}

async function runRiskBacktest(configOverride = null) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const recentBids = await Bid.find({ createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  const seenPairs = new Set();
  const countsByRule = {};
  let totalSimulated = 0;

  for (const bid of recentBids) {
    const key = `${bid.auctionId}:${bid.bidderId}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    const findings = await evaluateBidRisk({
      auctionId: bid.auctionId,
      userId: bid.bidderId,
      amount: bid.amount,
      dryRun: true,
      configOverride,
    });
    for (const f of findings) {
      countsByRule[f.ruleType] = (countsByRule[f.ruleType] || 0) + 1;
      totalSimulated += 1;
    }
  }

  return { simulatedCountsByRule: countsByRule, totalSimulated, sampleSize: seenPairs.size };
}

module.exports = {
  DEFAULT_RISK_RULES,
  hashIp,
  getRiskConfig,
  evaluateBidRisk,
  runRiskBacktest,
};
