const AIJob = require('../models/AIJob');
const ImageAsset = require('../models/ImageAsset');
const { getAiQuota } = require('../ai/quota.service');
const { getAIProvider } = require('../ai/provider');
const { sanitizeText, stripAuthenticityClaims } = require('../ai/postProcess');
const { PROMPT_VERSION, isCircuitOpen, executeAnalysisJob } = require('../ai/pipeline.service');
const { computePriceSuggestion } = require('../ai/pricing.service');
const { getTemplateByCategory } = require('../services/categoryTemplate.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const getQuota = asyncHandler(async (req, res) => {
  const quota = await getAiQuota(req.user);
  res.status(200).json({ quota });
});

const startListingAnalysis = asyncHandler(async (req, res) => {
  const { imageIds, hint = '', locale = 'en' } = req.body;
  const quota = await getAiQuota(req.user);

  if (!quota.enabled) {
    throw new ApiError(
      503,
      'AI_DISABLED',
      quota.killSwitchReason || 'AI listing assistant is currently disabled'
    );
  }
  if (quota.budgetExhausted) {
    throw ApiError.tooManyRequests('Monthly AI budget reached', 'BUDGET_EXHAUSTED');
  }
  if (quota.remainingToday <= 0) {
    throw ApiError.tooManyRequests('Daily AI analysis quota reached', 'QUOTA_EXCEEDED');
  }
  if (isCircuitOpen()) {
    throw new ApiError(
      503,
      'AI_CIRCUIT_OPEN',
      'AI assistant is temporarily unavailable, please fill in manually'
    );
  }
  if (imageIds.length > quota.maxImagesPerJob) {
    throw ApiError.badRequest(
      `Maximum ${quota.maxImagesPerJob} images per analysis`,
      undefined,
      'TOO_MANY_IMAGES'
    );
  }

  // Concurrency cap: 1 active job per user
  const activeJob = await AIJob.findOne({
    userId: req.user._id,
    status: { $in: ['queued', 'running'] },
  })
    .select('_id')
    .lean();
  if (activeJob) {
    throw ApiError.tooManyRequests(
      'An AI analysis is already in progress',
      'CONCURRENT_JOB_LIMIT'
    );
  }

  // Verify ownership of every ImageAsset
  const ownedAssets = await ImageAsset.find({
    _id: { $in: imageIds },
    userId: req.user._id,
  })
    .select('_id')
    .lean();

  if (ownedAssets.length !== imageIds.length) {
    throw ApiError.forbidden(
      'You can only analyze images you uploaded',
      'IMAGE_OWNERSHIP_REQUIRED'
    );
  }

  const job = await AIJob.create({
    userId: req.user._id,
    type: 'listing_analysis',
    status: 'queued',
    imageIds,
    hint: String(hint || '').slice(0, 200),
    locale,
    promptVersion: PROMPT_VERSION,
  });

  const io = req.app?.get('io');
  setImmediate(() => {
    executeAnalysisJob(job._id, { io }).catch(() => {});
  });

  res.status(202).json({
    jobId: job._id.toString(),
    status: job.status,
  });
});

const getJob = asyncHandler(async (req, res) => {
  const job = await AIJob.findOne({ _id: req.params.id, userId: req.user._id }).lean();
  if (!job) {
    throw ApiError.notFound('AI job not found', 'JOB_NOT_FOUND');
  }
  res.status(200).json({ job });
});

const cancelJob = asyncHandler(async (req, res) => {
  const job = await AIJob.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id, status: { $in: ['queued', 'running'] } },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!job) {
    throw ApiError.conflict('Job cannot be cancelled in its current state', 'JOB_NOT_CANCELLABLE');
  }
  res.status(200).json({ job });
});

const regenerateField = asyncHandler(async (req, res) => {
  const { field, tone = 'concise', currentDraft } = req.body;
  const job = await AIJob.findOne({ _id: req.params.id, userId: req.user._id }).lean();
  if (!job || !job.result) {
    throw ApiError.notFound('Completed AI job not found', 'JOB_NOT_FOUND');
  }

  const quota = await getAiQuota(req.user);
  if (!quota.enabled) {
    throw new ApiError(503, 'AI_DISABLED', 'AI assistant is currently disabled');
  }
  if (quota.budgetExhausted) {
    throw ApiError.tooManyRequests('Monthly AI budget reached', 'BUDGET_EXHAUSTED');
  }

  const provider = getAIProvider();
  const regen = await provider.regenerateField({
    field,
    currentDraft: currentDraft || job.result.draft,
    tone,
  });

  let cleanValue = regen.value;
  if (field === 'title') {
    cleanValue = stripAuthenticityClaims(sanitizeText(regen.value, 120)).text;
  } else if (field === 'description') {
    cleanValue = stripAuthenticityClaims(sanitizeText(regen.value, 1500)).text;
  } else if (field === 'tags') {
    cleanValue = Array.isArray(regen.value)
      ? regen.value.map((t) => sanitizeText(t, 32).toLowerCase()).filter(Boolean).slice(0, 10)
      : [];
  }

  res.status(200).json({ field, tone, value: cleanValue });
});

const getPriceSuggestion = asyncHandler(async (req, res) => {
  const category = String(req.query.category || '').trim();
  const brand = String(req.query.brand || '').trim();
  const model = String(req.query.model || '').trim();
  const template = category ? await getTemplateByCategory(category).catch(() => null) : null;
  const pricing = await computePriceSuggestion({ category, brand, model, template });
  res.status(200).json({ pricing });
});

module.exports = {
  getQuota,
  getPriceSuggestion,
  startListingAnalysis,
  getJob,
  cancelJob,
  regenerateField,
};
