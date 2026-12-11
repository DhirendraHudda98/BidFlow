const AIJob = require('../models/AIJob');
const PlatformSettings = require('../models/PlatformSettings');

async function getAiSettings() {
  const doc = await PlatformSettings.findOne({ key: 'global' }).lean();
  const ai = doc?.ai || {};
  return {
    enabled: ai.enabled ?? true,
    dailyQuotaApproved: ai.dailyQuotaApproved ?? 20,
    dailyQuotaUnverified: ai.dailyQuotaUnverified ?? 5,
    maxImagesPerJob: ai.maxImagesPerJob ?? 6,
    maxImageMB: ai.maxImageMB ?? 5,
    monthlyBudgetMicros: ai.monthlyBudgetMicros ?? 50_000_000,
    requireStaffReviewForHighRiskBrands: ai.requireStaffReviewForHighRiskBrands ?? false,
    showAiBadgeToBuyers: ai.showAiBadgeToBuyers ?? false,
    killSwitchReason: ai.killSwitchReason || '',
  };
}

async function getAiQuota(user) {
  const cfg = await getAiSettings();
  const limit =
    user.sellerStatus === 'approved' ? cfg.dailyQuotaApproved : cfg.dailyQuotaUnverified;

  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [usedToday, monthCostAgg] = await Promise.all([
    AIJob.countDocuments({
      userId: user._id,
      createdAt: { $gte: dayStart },
      status: { $ne: 'cancelled' },
    }),
    AIJob.aggregate([
      { $match: { createdAt: { $gte: monthStart } } },
      { $group: { _id: null, totalMicros: { $sum: '$costEstimateMicros' } } },
    ]),
  ]);

  const monthSpendMicros = monthCostAgg[0]?.totalMicros || 0;
  const budgetExhausted = cfg.monthlyBudgetMicros > 0 && monthSpendMicros >= cfg.monthlyBudgetMicros;

  return {
    enabled: cfg.enabled,
    killSwitchReason: cfg.killSwitchReason,
    dailyLimit: limit,
    usedToday,
    remainingToday: Math.max(0, limit - usedToday),
    monthlyBudgetMicros: cfg.monthlyBudgetMicros,
    monthSpendMicros,
    budgetExhausted,
    maxImagesPerJob: cfg.maxImagesPerJob,
    maxImageMB: cfg.maxImageMB,
  };
}

module.exports = {
  getAiSettings,
  getAiQuota,
};
