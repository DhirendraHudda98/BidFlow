const http = require('http');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const WebhookEndpoint = require('../src/models/WebhookEndpoint');
const { ensureDefaultTemplates } = require('../src/services/categoryTemplate.service');
const { resetMemoryQuota } = require('../src/automation/ingestion.service');
const { resetV1MemoryStores } = require('../src/middleware/apiKeyAuth');
const { verifyWebhookSignature, emitWebhookEvent } = require('../src/automation/webhook.service');

async function registerTier2Seller(email) {
  const res = await request(app).post('/api/auth/register').send({
    name: email.split('@')[0],
    email,
    password: 'Password123!',
    accountType: 'seller',
  });
  const user = await User.findByIdAndUpdate(
    res.body.user._id,
    { $set: { emailVerified: true, sellerStatus: 'approved', automationTier: 2 } },
    { new: true }
  );
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user, token: login.body.accessToken };
}

beforeEach(async () => {
  resetMemoryQuota();
  resetV1MemoryStores();
  await ensureDefaultTemplates();
});

describe('Automation Phase 5 — Seller API v1, Keys, Idempotency & Webhooks', () => {
  it('enforces API key scopes, idempotency replay, rate limits, and revocation', async () => {
    const { user, token } = await registerTier2Seller('p5api@test.com');

    const keyRes = await request(app)
      .post('/api/automation/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'CI Key',
        scopes: ['listings:read', 'listings:write'],
        rateLimitPerMin: 4,
      })
      .expect(201);

    const apiKeyId = keyRes.body.apiKey._id;
    const plainKey = keyRes.body.plainTextKey;
    expect(plainKey).toMatch(/^bf_live_[a-f0-9]{8}_[a-f0-9]{32}$/);

    // Missing Idempotency-Key -> 400
    await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .send({ externalId: 'API-1' })
      .expect(400);

    // Valid create + replay
    const payload = {
      externalId: 'API-SKU-1',
      title: 'Vintage Chronograph Watch',
      description: 'Clean stainless steel chronograph watch body.',
      category: 'Watches',
      startPrice: 300,
      images: ['https://example.com/w1.jpg'],
    };

    const c1 = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .set('Idempotency-Key', 'idem-1')
      .send(payload)
      .expect(201);
    expect(c1.headers['x-ratelimit-limit']).toBe('4');

    const c2 = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .set('Idempotency-Key', 'idem-1')
      .send(payload)
      .expect(201);
    expect(c2.headers['x-idempotent-replay']).toBe('true');
    expect(await Auction.countDocuments({ sellerId: user._id })).toBe(1);

    // Scope check: listings:publish missing -> 403
    await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .set('Idempotency-Key', 'idem-pub')
      .send({ ...payload, externalId: 'API-SKU-2', publish: true })
      .expect(403);

    // 4th request in same minute exceeds rateLimitPerMin=3 -> 429
    await request(app)
      .get('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .expect(429);

    // Revoke key -> 401
    await request(app)
      .delete(`/api/automation/keys/${apiKeyId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app)
      .get('/api/v1/listings')
      .set('Authorization', `Bearer ${plainKey}`)
      .expect(401);
  });

  it('supports batch 207 partial success and OpenAPI docs', async () => {
    const { token } = await registerTier2Seller('p5batch@test.com');
    const keyRes = await request(app)
      .post('/api/automation/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Batch Key', scopes: ['listings:write', 'listings:read'] })
      .expect(201);

    const batchRes = await request(app)
      .post('/api/v1/listings/batch')
      .set('Authorization', `Bearer ${keyRes.body.plainTextKey}`)
      .set('Idempotency-Key', 'batch-idem-1')
      .send({
        items: [
          {
            externalId: 'B-1',
            title: 'Valid Camera Body',
            description: 'Clean vintage rangefinder camera body.',
            category: 'Cameras',
            startPrice: 120,
            images: ['https://example.com/1.jpg'],
          },
          { externalId: 'B-2', title: 'Bad', description: 'Too short', category: 'Cameras', startPrice: 0 },
        ],
      })
      .expect(207);

    expect(batchRes.body.results[0].status).toBe('created');
    expect(batchRes.body.results[1].status).toBe('error');

    const specRes = await request(app).get('/api/docs/openapi.json').expect(200);
    expect(specRes.body.openapi).toBe('3.1.0');
  });

  it('signs and delivers webhooks, verifies HMAC signatures, and auto-disables failing endpoints', async () => {
    const { user, token } = await registerTier2Seller('p5wh@test.com');
    const received = [];
    let failMode = false;

    const receiver = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (failMode) {
          res.writeHead(500).end();
          return;
        }
        received.push({
          sig: req.headers['x-bidflow-signature'],
          body: Buffer.concat(chunks).toString('utf8'),
        });
        res.writeHead(200).end('ok');
      });
    });

    await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
    const { port } = receiver.address();

    try {
      const whRes = await request(app)
        .post('/api/automation/webhooks')
        .set('Authorization', `Bearer ${token}`)
        .send({
          url: `http://127.0.0.1:${port}/hook`,
          events: ['listing.published'],
        })
        .expect(201);

      const secret = whRes.body.secret;
      const endpointId = whRes.body.endpoint._id;

      await request(app)
        .post(`/api/automation/webhooks/${endpointId}/test`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(received).toHaveLength(1);
      expect(verifyWebhookSignature(received[0].body, received[0].sig, secret)).toBe(true);
      expect(verifyWebhookSignature(received[0].body, 't=1000,v1=deadbeef', secret)).toBe(false);

      // 5 consecutive failures -> endpoint auto-disabled
      failMode = true;
      for (let i = 0; i < 5; i += 1) {
        await emitWebhookEvent({
          sellerId: user._id,
          type: 'listing.published',
          payload: { n: i },
          allowHttpForTest: true,
        });
      }

      const updatedEp = await WebhookEndpoint.findById(endpointId).lean();
      expect(updatedEp.active).toBe(false);
      expect(updatedEp.disabledAt).toBeTruthy();
    } finally {
      await new Promise((r) => receiver.close(r));
    }
  });
});
