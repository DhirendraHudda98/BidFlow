const express = require('express');

const router = express.Router();

const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'BidFlow Seller Automation API',
    version: '1.0.0',
    description:
      'Versioned REST API for Tier 2+ sellers to create drafts, run batch imports, manage schedules, and receive HMAC-signed webhooks.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      ApiKeyBearer: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'bf_live_<prefix>_<secret>',
      },
    },
  },
  security: [{ ApiKeyBearer: [] }],
  paths: {
    '/listings': {
      get: { summary: 'List seller auctions' },
      post: { summary: 'Create or upsert a listing by externalId (requires Idempotency-Key)' },
    },
    '/listings/batch': {
      post: { summary: 'Batch ingest up to 50 listings (207 partial success)' },
    },
    '/listings/{id}/publish': {
      post: { summary: 'Publish a draft listing (requires listings:publish scope)' },
    },
    '/imports': {
      post: { summary: 'Submit JSON rows import batch' },
    },
    '/categories': {
      get: { summary: 'List categories and templates' },
    },
    '/webhooks': {
      get: { summary: 'List webhook endpoints' },
      post: { summary: 'Register HTTPS webhook endpoint' },
    },
  },
};

router.get('/openapi.json', (_req, res) => {
  res.status(200).json(OPENAPI_SPEC);
});

router.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>BidFlow Seller API v1 Docs</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 16px;line-height:1.6}pre{background:#111;color:#eee;padding:12px;border-radius:8px;overflow:auto}</style>
</head>
<body>
<h1>BidFlow Seller Automation API (v1)</h1>
<p>OpenAPI 3.1 Spec: <a href="/api/docs/openapi.json">/api/docs/openapi.json</a></p>
<h2>Authentication &amp; Idempotency</h2>
<pre>curl -X POST http://localhost:5000/api/v1/listings \\
  -H "Authorization: Bearer bf_live_&lt;prefix&gt;_&lt;secret&gt;" \\
  -H "Idempotency-Key: $(uuidgen)" \\
  -H "Content-Type: application/json" \\
  -d '{"externalId":"SKU-1","title":"Vintage Camera","description":"Clean 35mm rangefinder body.","category":"Cameras","startPrice":150,"images":["https://example.com/1.jpg"]}'</pre>
<h2>Webhook Signature Verification</h2>
<p>Every webhook includes <code>X-BidFlow-Signature: t=&lt;unix_ts&gt;,v1=&lt;hmac_sha256_hex&gt;</code>. Reject timestamps older than 300 seconds and compare <code>HMAC_SHA256(secret, ts + "." + rawBody)</code> using constant-time comparison.</p>
</body>
</html>`);
});

module.exports = router;
