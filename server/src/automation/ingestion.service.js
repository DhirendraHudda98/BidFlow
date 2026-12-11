const { z } = require('zod');
const Auction = require('../models/Auction');
const AutomationUsage = require('../models/AutomationUsage');
const PlatformSettings = require('../models/PlatformSettings');
const { can } = require('../auth/permissions');
const { getRedisClient } = require('../config/redis');
const { getTemplateByCategory, listTemplates } = require('../services/categoryTemplate.service');
const { getAIProvider } = require('../ai/provider');
const { postProcessListingResult } = require('../ai/postProcess');
const ApiError = require('../utils/ApiError');

const memoryQuota = new Map();

function sanitizeListingText(input, maxLen = 5000) {
  if (input === null || input === undefined) return '';
  let s = String(input).normalize('NFC');
  // Strip control characters except newline/tab
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  // Strip HTML tags
  s = s.replace(/<[^>]*>/g, '');
  // Strip URLs, emails, and phone numbers
  s = s.replace(/https?:\/\/\S+/gi, '');
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '');
  s = s.replace(/(?:\+?\d[\s().-]*){7,}/g, '');
  return s.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

const normalizedItemSchema = z
  .object({
    externalId: z.string().trim().min(1).max(120),
    title: z.string().trim().min(5).max(120),
    description: z.string().trim().min(20).max(5000),
    category: z.string().trim().min(1).max(60),
    condition: z.string().trim().max(40).default('good'),
    startPrice: z.number().min(1),
    reservePrice: z.number().min(1).nullable().optional(),
    minIncrement: z.number().min(1).default(1),
    durationHours: z.number().int().min(1).max(720).default(72),
    images: z.array(z.string().trim().min(1)).min(1).max(8),
    imageHashes: z.array(z.string()).optional().default([]),
    attributes: z.record(z.string(), z.unknown()).optional().default({}),
    tags: z.array(z.string().trim().max(32)).max(15).optional().default([]),
    charityPercent: z.number().min(0).max(100).optional().default(0),
  })
  .strict()
  .refine(
    (d) => d.reservePrice === null || d.reservePrice === undefined || d.reservePrice >= d.startPrice,
    { message: 'reservePrice must be >= startPrice', path: ['reservePrice'] }
  );

function getTierConfig(seller, settings) {
  const automation = settings?.automation || {};
  const tiers = automation.tiers || {};
  if (seller?.isHouseAccount) {
    return { tierName: 'house', ...(tiers.house || { maxRowsPerBatch: 500, dailyRowsQuota: 5000, allowApi: true, allowSchedule: true, allowPublishNow: true }) };
  }
  const tierNum = seller?.automationTier || 0;
  const defaults = {
    0: { maxRowsPerBatch: 0, maxBatchesPerDay: 0, dailyRowsQuota: 0, allowApi: false, allowSchedule: false, allowPublishNow: false },
    1: { maxRowsPerBatch: 20, maxBatchesPerDay: 2, dailyRowsQuota: 40, allowApi: false, allowSchedule: true, allowPublishNow: false },
    2: { maxRowsPerBatch: 200, maxBatchesPerDay: 20, dailyRowsQuota: 1000, allowApi: true, allowSchedule: true, allowPublishNow: true },
  };
  return {
    tierName: `tier${tierNum}`,
    ...(tiers[`tier${tierNum}`] || defaults[tierNum] || defaults[0]),
  };
}

async function getAutomationSettings() {
  const doc = await PlatformSettings.findOne({ key: 'global' }).lean();
  return doc || { automation: { enabled: true, killSwitch: false, holdAutomationForTier1: true } };
}

function checkAutomationEligibility({ seller, entryPoint = 'import', mode = 'draft', rowCount = 1, settings }) {
  const auto = settings?.automation || {};
  if (auto.enabled === false || auto.killSwitch === true) {
    throw new ApiError(
      503,
      'AUTOMATION_DISABLED',
      auto.killSwitchReason || 'Automated listing creation is temporarily disabled'
    );
  }

  if (!seller || seller.accountStatus !== 'active' || seller.accountType !== 'seller') {
    throw ApiError.forbidden('Active seller account required for automation', 'SELLER_REQUIRED');
  }
  if (seller.sellerStatus !== 'approved' || !seller.emailVerified) {
    throw ApiError.forbidden('Approved and email-verified seller required for automation', 'SELLER_NOT_APPROVED');
  }

  if (seller.automationPausedUntil && new Date(seller.automationPausedUntil) > new Date()) {
    throw ApiError.forbidden(
      seller.automationPauseReason || 'Automation is temporarily paused for your account',
      'AUTOMATION_PAUSED'
    );
  }

  if (!seller.isHouseAccount) {
    const permMap = {
      import: 'automation:import',
      schedule: 'automation:schedule',
      api: 'automation:api',
    };
    const perm = permMap[entryPoint] || 'automation:import';
    if (!can(seller, perm)) {
      throw ApiError.forbidden('Your trust tier does not allow this automation entry point', 'TIER_FORBIDDEN');
    }
  }

  const tierCfg = getTierConfig(seller, settings);
  if (entryPoint === 'api' && !tierCfg.allowApi) {
    throw ApiError.forbidden('Seller API requires Tier 2 or higher', 'TIER_FORBIDDEN');
  }
  if (mode === 'schedule' && !tierCfg.allowSchedule) {
    throw ApiError.forbidden('Scheduled publishing is not enabled for your tier', 'TIER_FORBIDDEN');
  }
  if (mode === 'publish_now' && !tierCfg.allowPublishNow) {
    throw ApiError.forbidden('Immediate publishing is not enabled for your tier', 'TIER_FORBIDDEN');
  }
  if (rowCount > tierCfg.maxRowsPerBatch) {
    throw ApiError.badRequest(
      `Batch size (${rowCount}) exceeds your tier limit (${tierCfg.maxRowsPerBatch})`,
      undefined,
      'BATCH_LIMIT_EXCEEDED'
    );
  }

  return tierCfg;
}

async function reserveDailyQuota(sellerId, count, dailyLimit) {
  const date = new Date().toISOString().slice(0, 10);
  const key = `automation:quota:${sellerId}:${date}`;
  const client = getRedisClient();

  if (client && client.status === 'ready') {
    const next = await client.incrby(key, count);
    if (next === count) {
      await client.expire(key, 86400);
    }
    if (next > dailyLimit) {
      await client.decrby(key, count);
      throw ApiError.tooManyRequests('Daily automation quota exceeded', 'AUTOMATION_QUOTA_EXCEEDED');
    }
    return { used: next, remaining: Math.max(0, dailyLimit - next) };
  }

  const current = memoryQuota.get(key) || 0;
  if (current + count > dailyLimit) {
    throw ApiError.tooManyRequests('Daily automation quota exceeded', 'AUTOMATION_QUOTA_EXCEEDED');
  }
  memoryQuota.set(key, current + count);
  return { used: current + count, remaining: Math.max(0, dailyLimit - (current + count)) };
}

async function releaseDailyQuota(sellerId, count) {
  const date = new Date().toISOString().slice(0, 10);
  const key = `automation:quota:${sellerId}:${date}`;
  const client = getRedisClient();

  if (client && client.status === 'ready') {
    await client.decrby(key, count);
    return;
  }
  const current = memoryQuota.get(key) || 0;
  memoryQuota.set(key, Math.max(0, current - count));
}

function resetMemoryQuota() {
  memoryQuota.clear();
}

function parsePriceValue(val, priceRules = {}) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return NaN;
  let adjusted = num;
  if (priceRules.pct && Number.isFinite(Number(priceRules.pct))) {
    adjusted = Math.round(num * (Number(priceRules.pct) / 100) * 100) / 100;
  }
  return Math.max(1, Math.round(adjusted * 100) / 100);
}

async function normalizeAndValidateItem(raw, { priceRules = {} } = {}) {
  const warnings = [];
  const template = raw.category ? await getTemplateByCategory(raw.category).catch(() => null) : null;
  const categoryName = template ? template.categoryName : sanitizeListingText(raw.category || 'Other', 60);

  const startPrice = parsePriceValue(raw.startPrice, priceRules);
  const reservePrice =
    raw.reservePrice !== undefined && raw.reservePrice !== null && raw.reservePrice !== ''
      ? parsePriceValue(raw.reservePrice, {})
      : null;
  const minIncrement = raw.minIncrement ? Math.max(1, Number(raw.minIncrement)) : 1;

  const conditionScale = template?.conditionScale || ['new', 'like_new', 'good', 'fair', 'for_parts'];
  const rawCond = String(raw.condition || 'good').toLowerCase().trim();
  const condition = conditionScale.includes(rawCond) ? rawCond : 'good';
  if (raw.condition && !conditionScale.includes(rawCond)) {
    warnings.push({ code: 'CONDITION_MAPPED', field: 'condition', message: `Condition mapped to '${condition}'` });
  }

  const allowedAttrs = new Map((template?.attributes || []).map((a) => [a.key, a]));
  const cleanAttrs = {};
  for (const [k, v] of Object.entries(raw.attributes || {})) {
    if (!allowedAttrs.has(k)) {
      warnings.push({ code: 'UNKNOWN_ATTRIBUTE', field: `attributes.${k}`, message: `Unknown attribute '${k}' ignored` });
      continue;
    }
    cleanAttrs[k] = typeof v === 'string' ? sanitizeListingText(v, 100) : v;
  }

  const candidate = {
    externalId: sanitizeListingText(raw.externalId, 120),
    title: sanitizeListingText(raw.title, 120),
    description: sanitizeListingText(raw.description, 5000),
    category: categoryName,
    condition,
    startPrice,
    reservePrice,
    minIncrement,
    durationHours: raw.durationHours ? Number(raw.durationHours) : 72,
    images: Array.isArray(raw.images) ? raw.images.map((u) => String(u).trim()).filter(Boolean) : [],
    imageHashes: Array.isArray(raw.imageHashes) ? raw.imageHashes : [],
    attributes: cleanAttrs,
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t) => sanitizeListingText(t, 32).toLowerCase()).filter(Boolean).slice(0, 15)
      : [],
    charityPercent: raw.charityPercent ? Number(raw.charityPercent) : 0,
  };

  const validated = normalizedItemSchema.parse(candidate);

  const corpus = `${validated.title} ${validated.description} ${validated.tags.join(' ')}`.toLowerCase();
  const prohibitedHit = (template?.prohibitedKeywords || []).some((kw) =>
    corpus.includes(String(kw).toLowerCase())
  );
  if (prohibitedHit) {
    throw ApiError.badRequest(
      'This item may not be allowed on BidFlow',
      undefined,
      'PROHIBITED_ITEM'
    );
  }

  const highRiskBrands = (template?.highRiskBrands || []).filter((b) =>
    corpus.includes(String(b).toLowerCase())
  );

  return { normalized: validated, warnings, highRiskBrands, template };
}

async function ingestListing({
  seller,
  rawItem,
  entryPoint = 'import',
  mode = 'draft',
  duplicatePolicy = 'update',
  priceRules = {},
  aiEnrich = false,
  importBatchId = null,
  apiKeyId = null,
  idempotencyKey = null,
  skipEligibility = false,
}) {
  const settings = await getAutomationSettings();
  if (!skipEligibility) {
    const tierCfg = checkAutomationEligibility({ seller, entryPoint, mode, rowCount: 1, settings });
    await reserveDailyQuota(seller._id.toString(), 1, tierCfg.dailyRowsQuota);
  }

  const { normalized, warnings, highRiskBrands } = await normalizeAndValidateItem(rawItem, { priceRules });

  const existing = await Auction.findOne({
    sellerId: seller._id,
    externalId: normalized.externalId,
  });

  if (existing) {
    if (existing.status === 'live' && existing.bidCount > 0) {
      throw ApiError.conflict(
        'Cannot modify a live auction that already has bids',
        'LIVE_AUCTION_LOCKED'
      );
    }
    if (duplicatePolicy === 'skip') {
      return { action: 'skipped', auction: existing, warnings };
    }
    existing.title = normalized.title;
    existing.description = normalized.description;
    existing.category = normalized.category;
    existing.condition = normalized.condition;
    existing.attributes = normalized.attributes;
    existing.tags = normalized.tags;
    existing.images = normalized.images;
    existing.imageHashes = normalized.imageHashes;
    if (existing.status === 'draft' || existing.status === 'scheduled') {
      existing.startPrice = normalized.startPrice;
      existing.currentPrice = normalized.startPrice;
      existing.reservePrice = normalized.reservePrice ?? null;
      existing.minIncrement = normalized.minIncrement;
    }
    await existing.save();
    return { action: 'updated', auction: existing, warnings };
  }

  const autoSettings = settings?.automation || {};
  const tier1Hold =
    !seller.isHouseAccount &&
    (seller.automationTier || 0) <= 1 &&
    autoSettings.holdAutomationForTier1 !== false &&
    (seller.automationStats?.approvedAutomatedListings || 0) <
      (autoSettings.holdTier1ThresholdApproved ?? 5);

  const lowPriceAnomaly = highRiskBrands.length > 0 && normalized.startPrice <= 5;
  const shouldHold = tier1Hold || highRiskBrands.length > 0 || lowPriceAnomaly;

  let aiAssist = undefined;
  let finalAttributes = { ...normalized.attributes };
  let finalTags = [...normalized.tags];

  if (aiEnrich && autoSettings.allowAiEnrich !== false) {
    try {
      const templates = await listTemplates();
      const provider = getAIProvider();
      const rawAi = await provider.analyzeListingImages({
        images: normalized.images.slice(0, 3).map((u, idx) => ({ id: `${idx}`, mimeType: 'image/jpeg', base64: u })),
        hint: normalized.title,
        categories: templates.map((t) => t.categoryName),
        templates,
        locale: 'en',
      });
      const processed = postProcessListingResult({
        rawOutput: {
          draft: rawAi.draft,
          confidence: rawAi.confidence,
          evidence: rawAi.evidence,
          flags: rawAi.flags,
          photoTips: rawAi.photoTips,
        },
        templates,
        hint: normalized.title,
      });

      const suggested = [];
      for (const [k, v] of Object.entries(processed.draft.attributes || {})) {
        if (finalAttributes[k] === undefined || finalAttributes[k] === '') {
          finalAttributes[k] = v;
          suggested.push(`attributes.${k}`);
        }
      }
      if (finalTags.length === 0 && Array.isArray(processed.draft.tags) && processed.draft.tags.length > 0) {
        finalTags = processed.draft.tags;
        suggested.push('tags');
      }

      aiAssist = {
        provider: provider.name,
        model: provider.model,
        promptVersion: processed.promptVersion,
        fieldsSuggested: suggested,
        fieldsEdited: [],
        fieldsAcceptedAsIs: suggested,
        confidence: processed.confidence,
        accepted: true,
        createdAt: new Date(),
      };
    } catch {
      // Graceful degradation if AI enrichment fails
    }
  }

  const now = new Date();
  const startsAt = new Date(now.getTime() + 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + normalized.durationHours * 60 * 60 * 1000);

  const auction = await Auction.create({
    sellerId: seller._id,
    externalId: normalized.externalId,
    source: seller.isHouseAccount ? 'house' : entryPoint,
    importBatchId,
    automationMeta: {
      createdByKeyId: apiKeyId,
      idempotencyKey,
    },
    title: normalized.title,
    description: normalized.description,
    category: normalized.category,
    condition: normalized.condition,
    attributes: finalAttributes,
    tags: finalTags,
    images: normalized.images,
    imageHashes: normalized.imageHashes,
    charityPercent: seller.isHouseAccount ? normalized.charityPercent : 0,
    ...(aiAssist ? { aiAssist } : {}),
    startPrice: normalized.startPrice,
    currentPrice: normalized.startPrice,
    reservePrice: normalized.reservePrice ?? null,
    minIncrement: normalized.minIncrement,
    startsAt,
    endsAt,
    status: 'draft',
    moderationStatus: shouldHold ? 'held_automation' : 'live_ok',
    sellerSnapshot: {
      sellerId: seller._id,
      displayName: seller.isHouseAccount ? 'BidFlow Official' : seller.name,
    },
  });

  const date = new Date().toISOString().slice(0, 10);
  await AutomationUsage.updateOne(
    { sellerId: seller._id, date },
    { $inc: { rowsSubmitted: 1, listingsCreated: 1 } },
    { upsert: true }
  );

  return { action: 'created', auction, warnings, held: shouldHold };
}

module.exports = {
  sanitizeListingText,
  normalizedItemSchema,
  getTierConfig,
  getAutomationSettings,
  checkAutomationEligibility,
  reserveDailyQuota,
  releaseDailyQuota,
  resetMemoryQuota,
  normalizeAndValidateItem,
  ingestListing,
};
