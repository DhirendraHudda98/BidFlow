const Auction = require('../models/Auction');
const AutomationUsage = require('../models/AutomationUsage');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const WebhookDelivery = require('../models/WebhookDelivery');
const { listTemplates, getTemplateByCategory } = require('../services/categoryTemplate.service');
const { publishAuction } = require('../services/auction.service');
const {
  ingestListing,
  getAutomationSettings,
  getTierConfig,
} = require('../automation/ingestion.service');
const {
  createImportBatch,
  processImportBatch,
  exportBatchErrorsCsv,
} = require('../automation/import.service');
const {
  createWebhookEndpoint,
  deliverWebhookNow,
  emitWebhookEvent,
} = require('../automation/webhook.service');
const ImportBatch = require('../models/ImportBatch');
const ImportRow = require('../models/ImportRow');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const createListingV1 = asyncHandler(async (req, res) => {
  const { publish = false, ...rawItem } = req.body;
  if (publish && !(req.apiKey.scopes || []).includes('listings:publish')) {
    throw ApiError.forbidden('Missing required API scope: listings:publish', 'INSUFFICIENT_SCOPE');
  }

  const resIngest = await ingestListing({
    seller: req.user,
    rawItem,
    entryPoint: 'api',
    mode: publish ? 'publish_now' : 'draft',
    apiKeyId: req.apiKey._id,
    idempotencyKey: req.idempotencyKey,
  });

  let auction = resIngest.auction;
  if (publish && auction.status === 'draft' && auction.moderationStatus === 'live_ok') {
    auction = await publishAuction(auction._id, req.user._id);
  }

  res.status(resIngest.action === 'updated' ? 200 : 201).json({
    action: resIngest.action,
    held: Boolean(resIngest.held),
    auction,
    warnings: resIngest.warnings || [],
  });
});

const batchListingsV1 = asyncHandler(async (req, res) => {
  const items = req.body.items || [];
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw ApiError.badRequest('items must be a non-empty array of at most 50 listings', undefined, 'INVALID_BATCH');
  }

  const results = [];
  for (let i = 0; i < items.length; i += 1) {
    try {
      const r = await ingestListing({
        seller: req.user,
        rawItem: items[i],
        entryPoint: 'api',
        mode: 'draft',
        apiKeyId: req.apiKey._id,
        idempotencyKey: req.idempotencyKey,
      });
      results.push({ index: i, externalId: items[i]?.externalId, status: r.action, auctionId: r.auction._id });
    } catch (err) {
      results.push({
        index: i,
        externalId: items[i]?.externalId,
        status: 'error',
        error: { code: err.code || 'INGEST_ERROR', message: err.message },
      });
    }
  }

  res.status(207).json({ results });
});

const listListingsV1 = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filter = { sellerId: req.user._id };
  if (req.query.status) filter.status = req.query.status;

  const [listings, total] = await Promise.all([
    Auction.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Auction.countDocuments(filter),
  ]);

  res.status(200).json({ listings, total, page, limit });
});

const getListingV1 = asyncHandler(async (req, res) => {
  const auction = await Auction.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!auction) throw ApiError.notFound('Listing not found', 'LISTING_NOT_FOUND');
  res.status(200).json({ listing: auction });
});

const getListingByExternalIdV1 = asyncHandler(async (req, res) => {
  const auction = await Auction.findOne({
    sellerId: req.user._id,
    externalId: req.params.externalId,
  }).lean();
  if (!auction) throw ApiError.notFound('Listing not found', 'LISTING_NOT_FOUND');
  res.status(200).json({ listing: auction });
});

const patchListingV1 = asyncHandler(async (req, res) => {
  const auction = await Auction.findOne({ _id: req.params.id, sellerId: req.user._id });
  if (!auction) throw ApiError.notFound('Listing not found', 'LISTING_NOT_FOUND');
  if (auction.status === 'live' && (auction.bidCount || 0) > 0) {
    throw ApiError.conflict('Cannot modify a live auction with bids', 'LIVE_AUCTION_LOCKED');
  }

  const allowed =
    auction.status === 'live'
      ? ['description', 'tags']
      : ['title', 'description', 'category', 'condition', 'startPrice', 'reservePrice', 'minIncrement', 'tags', 'images'];
  for (const field of allowed) {
    if (req.body[field] !== undefined) auction[field] = req.body[field];
  }
  await auction.save();
  res.status(200).json({ listing: auction });
});

const publishListingV1 = asyncHandler(async (req, res) => {
  const auction = await publishAuction(req.params.id, req.user._id);
  res.status(200).json({ listing: auction });
});

const cancelListingV1 = asyncHandler(async (req, res) => {
  const auction = await Auction.findOne({ _id: req.params.id, sellerId: req.user._id });
  if (!auction) throw ApiError.notFound('Listing not found', 'LISTING_NOT_FOUND');
  if ((auction.bidCount || 0) > 0) {
    throw ApiError.conflict('Cannot cancel an auction that already has bids', 'HAS_BIDS');
  }
  auction.status = 'cancelled';
  auction.voidedByCancel = true;
  await auction.save();
  res.status(200).json({ listing: auction });
});

const createImportV1 = asyncHandler(async (req, res) => {
  const result = await createImportBatch({
    seller: req.user,
    createdBy: req.user._id,
    source: 'api',
    rows: req.body.rows,
    mapping: req.body.mapping,
    options: req.body.options || {},
    idempotencyKey: req.idempotencyKey,
  });

  if (req.body.processNow && result.batch?._id) {
    const processed = await processImportBatch(result.batch._id, req.user, { req });
    return res.status(201).json({ batch: processed });
  }
  return res.status(201).json({ batch: result.batch });
});

const getImportV1 = asyncHandler(async (req, res) => {
  const batch = await ImportBatch.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  res.status(200).json({ batch });
});

const getImportRowsV1 = asyncHandler(async (req, res) => {
  const batch = await ImportBatch.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!batch) throw ApiError.notFound('Import batch not found', 'BATCH_NOT_FOUND');
  const rows = await ImportRow.find({ batchId: batch._id }).sort({ rowNumber: 1 }).limit(100).lean();
  res.status(200).json({ rows });
});

const getImportErrorsCsvV1 = asyncHandler(async (req, res) => {
  const csv = await exportBatchErrorsCsv(req.params.id, req.user._id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.status(200).send(csv);
});

const listCategoriesV1 = asyncHandler(async (_req, res) => {
  const templates = await listTemplates();
  res.status(200).json({
    categories: templates.map((t) => ({ name: t.categoryName, slug: t.slug })),
  });
});

const getCategoryTemplateV1 = asyncHandler(async (req, res) => {
  const template = await getTemplateByCategory(req.params.id);
  if (!template) throw ApiError.notFound('Category template not found', 'TEMPLATE_NOT_FOUND');
  res.status(200).json({ template });
});

const getUsageV1 = asyncHandler(async (req, res) => {
  const settings = await getAutomationSettings();
  const tierConfig = getTierConfig(req.user, settings);
  const date = new Date().toISOString().slice(0, 10);
  const usageToday = (await AutomationUsage.findOne({ sellerId: req.user._id, date }).lean()) || {
    rowsSubmitted: 0,
    listingsCreated: 0,
    apiCalls: 0,
  };
  res.status(200).json({ tierConfig, usageToday });
});

const createWebhookV1 = asyncHandler(async (req, res) => {
  const { url, events } = req.body;
  const allowHttpForTest = process.env.NODE_ENV === 'test';
  const result = await createWebhookEndpoint({
    sellerId: req.user._id,
    url,
    events,
    allowHttpForTest,
  });
  res.status(201).json({ endpoint: result.endpoint, secret: result.secret });
});

const listWebhooksV1 = asyncHandler(async (req, res) => {
  const endpoints = await WebhookEndpoint.find({ sellerId: req.user._id }).sort({ createdAt: -1 }).lean();
  res.status(200).json({ endpoints });
});

const deleteWebhookV1 = asyncHandler(async (req, res) => {
  const deleted = await WebhookEndpoint.findOneAndDelete({ _id: req.params.id, sellerId: req.user._id });
  if (!deleted) throw ApiError.notFound('Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  res.status(200).json({ deleted: true });
});

const testWebhookV1 = asyncHandler(async (req, res) => {
  const ep = await WebhookEndpoint.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!ep) throw ApiError.notFound('Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  const deliveries = await emitWebhookEvent({
    sellerId: req.user._id,
    type: ep.events?.[0] || 'listing.published',
    payload: { test: true, endpointId: ep._id.toString() },
    allowHttpForTest: process.env.NODE_ENV === 'test',
  });
  res.status(200).json({ deliveries });
});

const listWebhookDeliveriesV1 = asyncHandler(async (req, res) => {
  const deliveries = await WebhookDelivery.find({
    endpointId: req.params.id,
    sellerId: req.user._id,
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.status(200).json({ deliveries });
});

const redeliverWebhookV1 = asyncHandler(async (req, res) => {
  const existing = await WebhookDelivery.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!existing) throw ApiError.notFound('Delivery not found', 'DELIVERY_NOT_FOUND');
  const delivery = await deliverWebhookNow(existing._id, {
    allowHttpForTest: process.env.NODE_ENV === 'test',
  });
  res.status(200).json({ delivery });
});

module.exports = {
  createListingV1,
  batchListingsV1,
  listListingsV1,
  getListingV1,
  getListingByExternalIdV1,
  patchListingV1,
  publishListingV1,
  cancelListingV1,
  createImportV1,
  getImportV1,
  getImportRowsV1,
  getImportErrorsCsvV1,
  listCategoriesV1,
  getCategoryTemplateV1,
  getUsageV1,
  createWebhookV1,
  listWebhooksV1,
  deleteWebhookV1,
  testWebhookV1,
  listWebhookDeliveriesV1,
  redeliverWebhookV1,
};
