const express = require('express');
const { authenticateApiKey, requireIdempotencyKey } = require('../middleware/apiKeyAuth');
const v1 = require('../controllers/v1.controller');

const router = express.Router();

// Listings
router.post('/listings', authenticateApiKey('listings:write'), requireIdempotencyKey(), v1.createListingV1);
router.post('/listings/batch', authenticateApiKey('listings:write'), requireIdempotencyKey(), v1.batchListingsV1);
router.get('/listings', authenticateApiKey('listings:read'), v1.listListingsV1);
router.get('/listings/by-external-id/:externalId', authenticateApiKey('listings:read'), v1.getListingByExternalIdV1);
router.get('/listings/:id', authenticateApiKey('listings:read'), v1.getListingV1);
router.patch('/listings/:id', authenticateApiKey('listings:write'), v1.patchListingV1);
router.post('/listings/:id/publish', authenticateApiKey('listings:publish'), requireIdempotencyKey(), v1.publishListingV1);
router.post('/listings/:id/cancel', authenticateApiKey('listings:write'), requireIdempotencyKey(), v1.cancelListingV1);

// Imports
router.post('/imports', authenticateApiKey('imports:write'), requireIdempotencyKey(), v1.createImportV1);
router.get('/imports/:id', authenticateApiKey('listings:read'), v1.getImportV1);
router.get('/imports/:id/rows', authenticateApiKey('listings:read'), v1.getImportRowsV1);
router.get('/imports/:id/errors.csv', authenticateApiKey('listings:read'), v1.getImportErrorsCsvV1);

// Categories & Usage
router.get('/categories', authenticateApiKey('listings:read'), v1.listCategoriesV1);
router.get('/categories/:id/template', authenticateApiKey('listings:read'), v1.getCategoryTemplateV1);
router.get('/me/usage', authenticateApiKey('listings:read'), v1.getUsageV1);

// Webhooks
router.post('/webhooks', authenticateApiKey('webhooks:manage'), requireIdempotencyKey(), v1.createWebhookV1);
router.get('/webhooks', authenticateApiKey('webhooks:manage'), v1.listWebhooksV1);
router.delete('/webhooks/:id', authenticateApiKey('webhooks:manage'), v1.deleteWebhookV1);
router.post('/webhooks/:id/test', authenticateApiKey('webhooks:manage'), requireIdempotencyKey(), v1.testWebhookV1);
router.get('/webhooks/:id/deliveries', authenticateApiKey('webhooks:manage'), v1.listWebhookDeliveriesV1);
router.post('/webhook-deliveries/:id/redeliver', authenticateApiKey('webhooks:manage'), requireIdempotencyKey(), v1.redeliverWebhookV1);

module.exports = router;
