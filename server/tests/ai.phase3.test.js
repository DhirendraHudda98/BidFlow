const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

async function registerSeller(email) {
  const res = await request(app).post('/api/auth/register').send({
    name: `Seller ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType: 'seller',
  });
  await User.findByIdAndUpdate(res.body.user._id, {
    $set: { emailVerified: true, sellerStatus: 'approved' },
  });
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: login.body.user, token: login.body.accessToken };
}

describe('AI Listing Assist Phase 3: Server aiAssist Diff & Accuracy Confirmation', () => {
  it('requires sellerAccuracyConfirmed and recomputes fieldsEdited on the server', async () => {
    const seller = await registerSeller('ai-p3@example.com');

    const upRes = await request(app)
      .post('/api/uploads/images')
      .set('Authorization', `Bearer ${seller.token}`)
      .attach('images', VALID_JPEG, 'cam.jpg')
      .expect(201);
    const asset = upRes.body.assets[0];

    const startRes = await request(app)
      .post('/api/ai/listing-analysis')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ imageIds: [asset._id] })
      .expect(202);

    await new Promise((r) => setTimeout(r, 250));

    const jobRes = await request(app)
      .get(`/api/ai/jobs/${startRes.body.jobId}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const draft = jobRes.body.job.result.draft;

    // Missing accuracy confirmation -> 400
    const noConfirm = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: draft.title,
        description: draft.description,
        category: draft.category,
        condition: draft.condition,
        tags: draft.tags,
        images: [asset.url],
        aiAssist: { jobId: startRes.body.jobId },
        sellerAccuracyConfirmed: false,
        startPrice: 100,
        minIncrement: 10,
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
      });
    expect(noConfirm.status).toBe(400);
    expect(noConfirm.body.error.code).toBe('ACCURACY_CONFIRMATION_REQUIRED');

    // Spoofing fieldsEdited rejected by .strict()
    await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: draft.title,
        description: draft.description,
        category: draft.category,
        aiAssist: { jobId: startRes.body.jobId, fieldsEdited: [] },
        sellerAccuracyConfirmed: true,
        startPrice: 100,
        minIncrement: 10,
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
      })
      .expect(400);

    // Edit title, keep category/condition/description/tags as suggested
    const okRes = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: `${draft.title} (Seller Edited)`,
        description: draft.description,
        category: draft.category,
        condition: draft.condition,
        tags: draft.tags,
        images: [asset.url],
        imageHashes: [asset.phash],
        aiAssist: { jobId: startRes.body.jobId },
        sellerAccuracyConfirmed: true,
        startPrice: 100,
        minIncrement: 10,
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
      })
      .expect(201);

    expect(okRes.body.auction.aiAssist.fieldsEdited).toEqual(['title']);
    expect(okRes.body.auction.aiAssist.fieldsAcceptedAsIs).toContain('category');
    expect(okRes.body.auction.sellerAccuracyConfirmedAt).toBeTruthy();
  });
});
