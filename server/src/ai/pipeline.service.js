const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AIJob = require('../models/AIJob');
const ImageAsset = require('../models/ImageAsset');
const { listTemplates } = require('../services/categoryTemplate.service');
const { IMAGES_DIR } = require('../services/imageAsset.service');
const { getAIProvider } = require('./provider');
const { postProcessListingResult } = require('./postProcess');
const { computePriceSuggestion } = require('./pricing.service');

const PROMPT_VERSION = 'listing.v1';
const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 60_000;

const circuit = {
  consecutiveFailures: 0,
  openUntil: 0,
};

function isCircuitOpen() {
  if (circuit.openUntil && Date.now() < circuit.openUntil) {
    return true;
  }
  if (circuit.openUntil && Date.now() >= circuit.openUntil) {
    circuit.openUntil = 0;
    circuit.consecutiveFailures = 0;
  }
  return false;
}

function recordProviderSuccess() {
  circuit.consecutiveFailures = 0;
  circuit.openUntil = 0;
}

function recordProviderFailure() {
  circuit.consecutiveFailures += 1;
  if (circuit.consecutiveFailures >= FAILURE_THRESHOLD) {
    circuit.openUntil = Date.now() + COOLDOWN_MS;
  }
}

function getCircuitStatus() {
  return {
    open: isCircuitOpen(),
    consecutiveFailures: circuit.consecutiveFailures,
    openUntil: circuit.openUntil ? new Date(circuit.openUntil).toISOString() : null,
  };
}

function resetCircuitBreaker() {
  circuit.consecutiveFailures = 0;
  circuit.openUntil = 0;
}

function buildCacheKey({ imageSha256s, hint = '', promptVersion = PROMPT_VERSION }) {
  const sorted = [...imageSha256s].sort().join(',');
  const hintHash = crypto.createHash('sha256').update(String(hint || '').trim()).digest('hex');
  return crypto
    .createHash('sha256')
    .update(`${promptVersion}:${sorted}:${hintHash}`)
    .digest('hex');
}

function safeEmitJobUpdate(io, userId, job) {
  if (!io) return;
  io.to(`user:${userId.toString()}`).emit('ai:job:update', {
    jobId: job._id.toString(),
    status: job.status,
    result: job.result,
    errorCode: job.errorCode,
  });
}

async function executeAnalysisJob(jobId, { io = null, providerOverride = null } = {}) {
  const startedAt = Date.now();
  const job = await AIJob.findById(jobId);
  if (!job || job.status === 'cancelled') return job;

  job.status = 'running';
  await job.save();

  try {
    const [assets, templates] = await Promise.all([
      ImageAsset.find({ _id: { $in: job.imageIds }, userId: job.userId }).lean(),
      listTemplates(),
    ]);

    if (assets.length === 0) {
      throw new Error('NO_VALID_IMAGES');
    }

    const cacheKey = buildCacheKey({
      imageSha256s: assets.map((a) => a.sha256),
      hint: job.hint,
      promptVersion: job.promptVersion || PROMPT_VERSION,
    });
    job.cacheKey = cacheKey;

    // Cache hit check
    const cached = await AIJob.findOne({
      _id: { $ne: job._id },
      cacheKey,
      status: { $in: ['succeeded', 'blocked'] },
      result: { $ne: null },
    })
      .sort({ createdAt: -1 })
      .lean();

    if (cached) {
      job.result = cached.result;
      job.status = cached.status;
      job.cacheHit = true;
      job.costEstimateMicros = 0;
      job.latencyMs = Date.now() - startedAt;
      await job.save();
      safeEmitJobUpdate(io, job.userId, job);
      return job;
    }

    if (isCircuitOpen()) {
      const err = new Error('AI assistant temporarily unavailable');
      err.code = 'AI_CIRCUIT_OPEN';
      throw err;
    }

    const provider = providerOverride || getAIProvider();
    job.provider = provider.name;
    job.model = provider.model;

    const imagesForProvider = await Promise.all(
      assets.map(async (a) => {
        const fullPath = path.join(IMAGES_DIR, a.storageKey);
        const buf = fs.existsSync(fullPath) ? await fs.promises.readFile(fullPath) : Buffer.alloc(0);
        return {
          id: a._id.toString(),
          mimeType: a.mimeType,
          base64: buf.toString('base64'),
        };
      })
    );

    const raw = await provider.analyzeListingImages({
      images: imagesForProvider,
      hint: job.hint,
      categories: templates.map((t) => t.categoryName),
      templates,
      locale: job.locale,
    });

    recordProviderSuccess();

    const processed = postProcessListingResult({
      rawOutput: {
        draft: raw.draft,
        confidence: raw.confidence,
        evidence: raw.evidence,
        flags: raw.flags,
        photoTips: raw.photoTips,
      },
      templates,
      hint: job.hint,
    });

    const matchedTpl =
      templates.find((t) => t.categoryName === processed.draft.category) || null;
    processed.pricing = await computePriceSuggestion({
      category: processed.draft.category,
      brand: processed.draft.attributes?.brand || '',
      model: processed.draft.attributes?.model || '',
      template: matchedTpl,
    });

    // Refresh check in case user cancelled while provider was running
    const latest = await AIJob.findById(job._id).select('status').lean();
    if (latest?.status === 'cancelled') {
      return latest;
    }

    job.result = processed;
    job.status = processed.flags.prohibited ? 'blocked' : 'succeeded';
    job.tokensIn = raw.tokensIn || 0;
    job.tokensOut = raw.tokensOut || 0;
    job.costEstimateMicros = raw.costEstimateMicros || 0;
    job.latencyMs = Date.now() - startedAt;
    await job.save();

    safeEmitJobUpdate(io, job.userId, job);
    return job;
  } catch (err) {
    if (err.code !== 'AI_CIRCUIT_OPEN' && err.message !== 'NO_VALID_IMAGES') {
      recordProviderFailure();
    }
    job.status = 'failed';
    job.errorCode = err.code || 'AI_ANALYSIS_FAILED';
    job.latencyMs = Date.now() - startedAt;
    await job.save();
    safeEmitJobUpdate(io, job.userId, job);
    return job;
  }
}

async function cleanupExpiredAiJobs({ retentionDays = 30 } = {}) {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const res = await AIJob.deleteMany({ createdAt: { $lt: cutoff } });
  return { deletedCount: res.deletedCount || 0 };
}

module.exports = {
  PROMPT_VERSION,
  isCircuitOpen,
  getCircuitStatus,
  resetCircuitBreaker,
  buildCacheKey,
  executeAnalysisJob,
  cleanupExpiredAiJobs,
};
