const ApiKey = require('../models/ApiKey');
const WebhookEndpoint = require('../models/WebhookEndpoint');
const WebhookDelivery = require('../models/WebhookDelivery');
const { createSellerApiKey, revokeSellerApiKey } = require('../automation/apiKey.service');
const { createWebhookEndpoint, emitWebhookEvent } = require('../automation/webhook.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const listApiKeys = asyncHandler(async (req, res) => {
  const keys = await ApiKey.find({ sellerId: req.user._id }).sort({ createdAt: -1 }).lean();
  res.status(200).json({ keys });
});

const createApiKey = asyncHandler(async (req, res) => {
  const { name, scopes, ipAllowlist, rateLimitPerMin, expiresAt } = req.body;
  const result = await createSellerApiKey({
    sellerId: req.user._id,
    name,
    scopes,
    ipAllowlist,
    rateLimitPerMin,
    expiresAt,
    req,
  });
  res.status(201).json(result);
});

const revokeApiKey = asyncHandler(async (req, res) => {
  const keyDoc = await revokeSellerApiKey({
    sellerId: req.user._id,
    keyId: req.params.id,
    req,
  });
  res.status(200).json({ apiKey: keyDoc });
});

const listWebhooks = asyncHandler(async (req, res) => {
  const endpoints = await WebhookEndpoint.find({ sellerId: req.user._id }).sort({ createdAt: -1 }).lean();
  res.status(200).json({ endpoints });
});

const createWebhook = asyncHandler(async (req, res) => {
  const { url, events } = req.body;
  const result = await createWebhookEndpoint({
    sellerId: req.user._id,
    url,
    events,
    allowHttpForTest: process.env.NODE_ENV !== 'production',
  });
  res.status(201).json(result);
});

const deleteWebhook = asyncHandler(async (req, res) => {
  const deleted = await WebhookEndpoint.findOneAndDelete({ _id: req.params.id, sellerId: req.user._id });
  if (!deleted) throw ApiError.notFound('Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  res.status(200).json({ deleted: true });
});

const testWebhook = asyncHandler(async (req, res) => {
  const ep = await WebhookEndpoint.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!ep) throw ApiError.notFound('Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  const deliveries = await emitWebhookEvent({
    sellerId: req.user._id,
    type: ep.events?.[0] || 'listing.published',
    payload: { test: true, endpointId: ep._id.toString() },
    allowHttpForTest: process.env.NODE_ENV !== 'production',
  });
  res.status(200).json({ deliveries });
});

const listDeliveries = asyncHandler(async (req, res) => {
  const deliveries = await WebhookDelivery.find({
    endpointId: req.params.id,
    sellerId: req.user._id,
  })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  res.status(200).json({ deliveries });
});

module.exports = {
  listApiKeys,
  createApiKey,
  revokeApiKey,
  listWebhooks,
  createWebhook,
  deleteWebhook,
  testWebhook,
  listDeliveries,
};
