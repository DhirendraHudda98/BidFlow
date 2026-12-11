const { z } = require('zod');
const RiskFlag = require('../models/RiskFlag');
const Auction = require('../models/Auction');
const PlatformSettings = require('../models/PlatformSettings');
const { emitStaffQueueUpdate } = require('../sockets/staff.socket');
const { getRiskConfig, runRiskBacktest } = require('../services/riskEngine.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');

const riskRulesSchema = z
  .object({
    enabled: z
      .object({
        seller_bidder_link: z.boolean().optional(),
        shill_pattern: z.boolean().optional(),
        bid_velocity: z.boolean().optional(),
        last_second_manipulation: z.boolean().optional(),
        new_account_high_value: z.boolean().optional(),
        multi_account: z.boolean().optional(),
        ban_evasion: z.boolean().optional(),
      })
      .strict()
      .optional(),
    bidVelocityMaxPerMin: z.number().int().min(2).max(100).optional(),
    newAccountDays: z.number().int().min(1).max(90).optional(),
    newAccountHighValueAmount: z.number().min(10).optional(),
    multiAccountIpThreshold: z.number().int().min(2).max(50).optional(),
    lastSecondExtensionsThreshold: z.number().int().min(1).max(20).optional(),
    autoHoldOnHighRisk: z.boolean().optional(),
    currentPassword: z.string().optional(),
    totpCode: z.string().optional(),
  })
  .strict();

const listRiskFlags = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter = {};
  if (req.query.status && req.query.status !== 'all') filter.status = String(req.query.status);
  if (req.query.severity) filter.severity = String(req.query.severity);
  if (req.query.ruleType) filter.ruleType = String(req.query.ruleType);

  const [items, total] = await Promise.all([
    RiskFlag.find(filter)
      .populate('userId', 'name accountStatus')
      .populate('auctionId', 'title status moderationStatus')
      .populate('reviewedBy', 'name')
      .sort({ score: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    RiskFlag.countDocuments(filter),
  ]);

  res.status(200).json({ items, page, limit, total });
});

const getRiskFlagDetail = asyncHandler(async (req, res) => {
  const flag = await RiskFlag.findById(req.params.id)
    .populate('userId', 'name accountStatus accountType createdAt')
    .populate('auctionId', 'title status moderationStatus currentPrice sellerId')
    .populate('reviewedBy', 'name role')
    .lean();

  if (!flag) {
    throw ApiError.notFound('Risk flag not found', 'RISK_FLAG_NOT_FOUND');
  }

  const relatedFlags = await RiskFlag.find({
    _id: { $ne: flag._id },
    $or: [
      ...(flag.userId ? [{ userId: flag.userId._id }] : []),
      ...(flag.auctionId ? [{ auctionId: flag.auctionId._id }] : []),
    ],
  })
    .select('ruleType severity score status createdAt')
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  res.status(200).json({ flag, relatedFlags });
});

const reviewRiskFlag = asyncHandler(async (req, res) => {
  const { decision, holdAuction = false } = req.body;
  if (!['confirm', 'dismiss'].includes(decision)) {
    throw ApiError.badRequest('Decision must be confirm or dismiss', undefined, 'INVALID_DECISION');
  }

  const flag = await RiskFlag.findById(req.params.id);
  if (!flag) {
    throw ApiError.notFound('Risk flag not found', 'RISK_FLAG_NOT_FOUND');
  }

  const beforeStatus = flag.status;
  flag.status = decision === 'confirm' ? 'confirmed' : 'dismissed';
  flag.reviewedBy = req.user._id;
  flag.reviewedAt = new Date();
  flag.note = req.auditReason;
  await flag.save();

  if (decision === 'confirm' && holdAuction && flag.auctionId) {
    await Auction.updateOne(
      { _id: flag.auctionId, moderationStatus: 'live_ok' },
      {
        $set: {
          moderationStatus: 'under_review',
          hiddenReason: req.auditReason,
          hiddenBy: req.user._id,
        },
      }
    );
  }

  await recordAudit(req, {
    action: `risk.${decision}`,
    targetType: 'RiskFlag',
    targetId: flag._id,
    before: { status: beforeStatus },
    after: { status: flag.status, holdAuction },
    reason: req.auditReason,
  });

  emitStaffQueueUpdate(req.app?.get('io'), 'queue:risk', { type: 'risk_reviewed' });
  res.status(200).json({ flag });
});

const getRiskRules = asyncHandler(async (_req, res) => {
  const rules = await getRiskConfig();

  const statsAgg = await RiskFlag.aggregate([
    { $match: { status: { $in: ['confirmed', 'dismissed'] } } },
    {
      $group: {
        _id: '$ruleType',
        total: { $sum: 1 },
        dismissed: { $sum: { $cond: [{ $eq: ['$status', 'dismissed'] }, 1, 0] } },
      },
    },
  ]);

  const falsePositiveRates = {};
  for (const row of statsAgg) {
    falsePositiveRates[row._id] = {
      reviewed: row.total,
      dismissed: row.dismissed,
      falsePositiveRate: row.total > 0 ? Number((row.dismissed / row.total).toFixed(2)) : 0,
    };
  }

  res.status(200).json({ rules, falsePositiveRates });
});

const updateRiskRules = asyncHandler(async (req, res) => {
  const parsed = riskRulesSchema.parse(req.body);
  const { currentPassword: _p, totpCode: _t, enabled, ...rest } = parsed;

  let doc = await PlatformSettings.findOne({ key: 'global' });
  if (!doc) doc = await PlatformSettings.create({ key: 'global' });

  const before = doc.riskRules ? doc.riskRules.toObject() : {};
  const nextRules = {
    ...(await getRiskConfig()),
    ...rest,
    enabled: {
      ...(await getRiskConfig()).enabled,
      ...(enabled || {}),
    },
  };

  doc.riskRules = nextRules;
  doc.version = (doc.version || 0) + 1;
  await doc.save();

  await recordAudit(req, {
    action: 'risk.rules_updated',
    targetType: 'PlatformSettings',
    targetId: doc._id,
    before,
    after: nextRules,
  });

  res.status(200).json({ rules: nextRules });
});

const backtestRiskRules = asyncHandler(async (req, res) => {
  const parsed = riskRulesSchema.parse(req.body || {});
  const current = await getRiskConfig();
  const override = {
    ...current,
    ...parsed,
    enabled: {
      ...current.enabled,
      ...(parsed.enabled || {}),
    },
  };

  const result = await runRiskBacktest(override);
  res.status(200).json(result);
});

module.exports = {
  listRiskFlags,
  getRiskFlagDetail,
  reviewRiskFlag,
  getRiskRules,
  updateRiskRules,
  backtestRiskRules,
};
