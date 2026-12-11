const AIJob = require('../models/AIJob');
const PlatformSettings = require('../models/PlatformSettings');
const { getCircuitStatus } = require('../ai/pipeline.service');
const { recordAudit } = require('../utils/audit');
const asyncHandler = require('../utils/asyncHandler');

const getAiUsage = asyncHandler(async (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
  const now = new Date();
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [jobs, monthJobs, platform] = await Promise.all([
    AIJob.find({ createdAt: { $gte: since } })
      .select('status costEstimateMicros latencyMs cacheHit createdAt tokensIn tokensOut')
      .lean(),
    AIJob.find({ createdAt: { $gte: monthStart } })
      .select('costEstimateMicros')
      .lean(),
    PlatformSettings.findOne({ key: 'global' }).select('ai').lean(),
  ]);

  const total = jobs.length;
  const succeeded = jobs.filter((j) => j.status === 'succeeded').length;
  const failed = jobs.filter((j) => j.status === 'failed').length;
  const blocked = jobs.filter((j) => j.status === 'blocked').length;
  const cacheHits = jobs.filter((j) => j.cacheHit).length;

  const latencies = jobs
    .map((j) => j.latencyMs)
    .filter((v) => typeof v === 'number' && v >= 0)
    .sort((a, b) => a - b);
  const p95LatencyMs =
    latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;

  const totalCostMicros = jobs.reduce((acc, j) => acc + (j.costEstimateMicros || 0), 0);
  const monthCostMicros = monthJobs.reduce((acc, j) => acc + (j.costEstimateMicros || 0), 0);

  const dayMap = new Map();
  for (const j of jobs) {
    const day = new Date(j.createdAt).toISOString().slice(0, 10);
    const entry = dayMap.get(day) || { date: day, total: 0, succeeded: 0, failed: 0, costMicros: 0 };
    entry.total += 1;
    if (j.status === 'succeeded') entry.succeeded += 1;
    if (j.status === 'failed') entry.failed += 1;
    entry.costMicros += j.costEstimateMicros || 0;
    dayMap.set(day, entry);
  }
  const byDay = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  res.status(200).json({
    usage: {
      days,
      total,
      succeeded,
      failed,
      blocked,
      cacheHits,
      failureRate: total > 0 ? Math.round((failed / total) * 1000) / 1000 : 0,
      p95LatencyMs,
      totalCostMicros,
      monthCostMicros,
      byDay,
      circuit: getCircuitStatus(),
      settings: platform?.ai || {
        enabled: true,
        dailyQuotaApproved: 20,
        dailyQuotaUnverified: 5,
        maxImagesPerJob: 6,
        maxImageMB: 5,
        monthlyBudgetMicros: 50_000_000,
        requireStaffReviewForHighRiskBrands: false,
        showAiBadgeToBuyers: false,
        killSwitchReason: '',
      },
    },
  });
});

const listAiJobs = asyncHandler(async (req, res) => {
  const { status, userId, provider, page = 1, limit = 25 } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (userId) filter.userId = userId;
  if (provider) filter.provider = provider;

  const skip = (Number(page) - 1) * Number(limit);
  const [jobs, total] = await Promise.all([
    AIJob.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit))
      .populate('userId', 'name email')
      .lean(),
    AIJob.countDocuments(filter),
  ]);

  res.status(200).json({
    jobs,
    total,
    page: Number(page),
    limit: Number(limit),
  });
});

const updateAiSettings = asyncHandler(async (req, res) => {
  const updates = {};
  const allowed = [
    'enabled',
    'dailyQuotaApproved',
    'dailyQuotaUnverified',
    'maxImagesPerJob',
    'maxImageMB',
    'monthlyBudgetMicros',
    'requireStaffReviewForHighRiskBrands',
    'showAiBadgeToBuyers',
    'killSwitchReason',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      updates[`ai.${key}`] = req.body[key];
    }
  }

  const platform = await PlatformSettings.findOneAndUpdate(
    { key: 'global' },
    { $set: updates },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  await recordAudit(req, {
    action: 'ai.settings_updated',
    targetType: 'platform_settings',
    targetId: 'global',
    after: platform.ai,
    reason: req.body.reason || 'Updated AI platform settings',
  });

  res.status(200).json({ ai: platform.ai });
});

const toggleKillSwitch = asyncHandler(async (req, res) => {
  const enabled = Boolean(req.body.enabled);
  const reason = String(req.body.reason || '').trim();

  const platform = await PlatformSettings.findOneAndUpdate(
    { key: 'global' },
    {
      $set: {
        'ai.enabled': enabled,
        'ai.killSwitchReason': enabled ? '' : reason || 'Temporarily disabled by administrator',
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  await recordAudit(req, {
    action: 'ai.kill_switch',
    targetType: 'platform_settings',
    targetId: 'global',
    after: { enabled, killSwitchReason: platform.ai.killSwitchReason },
    reason: reason || (enabled ? 'Re-enabled AI assistant' : 'Activated AI kill switch'),
  });

  res.status(200).json({ ai: platform.ai });
});

module.exports = {
  getAiUsage,
  listAiJobs,
  updateAiSettings,
  toggleKillSwitch,
};
