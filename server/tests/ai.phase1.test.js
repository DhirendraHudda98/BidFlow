const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const { getAIProvider } = require('../src/ai/provider');
const { hammingDistance } = require('../src/services/imageAsset.service');

async function registerUser({ email, accountType = 'buyer', role = 'user', sellerStatus = null }) {
  const res = await request(app).post('/api/auth/register').send({
    name: `User ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType,
  });
  const updates = { emailVerified: true };
  if (role !== 'user') updates.role = role;
  if (sellerStatus) updates.sellerStatus = sellerStatus;
  await User.findByIdAndUpdate(res.body.user._id, { $set: updates });

  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: login.body.user, token: login.body.accessToken };
}

describe('AI Listing Assist Phase 1: Foundation', () => {
  it('seeds all 9 CategoryTemplates and falls back to Other for unknown categories', async () => {
    const listRes = await request(app).get('/api/categories/templates').expect(200);
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(9);
    const names = listRes.body.items.map((t) => t.categoryName);
    expect(names).toContain('Cameras');
    expect(names).toContain('Watches');
    expect(names).toContain('Other');

    const camRes = await request(app).get('/api/categories/Cameras/template').expect(200);
    expect(camRes.body.template.slug).toBe('cameras');
    expect(camRes.body.template.attributes.some((a) => a.key === 'shutterCount')).toBe(true);

    const fallbackRes = await request(app).get('/api/categories/UnknownThing/template').expect(200);
    expect(fallbackRes.body.template.slug).toBe('other');
  });

  it('strips EXIF metadata on POST /api/uploads/images, computes sha256/phash, and serves image', async () => {
    const seller = await registerUser({
      email: 'img-sel@example.com',
      accountType: 'seller',
      sellerStatus: 'approved',
    });

    const badFile = Buffer.from('MZ\x90\x00notanimage');
    const badRes = await request(app)
      .post('/api/uploads/images')
      .set('Authorization', `Bearer ${seller.token}`)
      .attach('images', badFile, 'bad.jpg');
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_FILE_TYPE');

    // JPEG with EXIF APP1 segment
    const jpegWithExif = Buffer.from([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0xff, 0xd9,
    ]);

    const okRes = await request(app)
      .post('/api/uploads/images')
      .set('Authorization', `Bearer ${seller.token}`)
      .attach('images', jpegWithExif, 'camera.jpg')
      .expect(201);

    const asset = okRes.body.assets[0];
    expect(asset.exifStripped).toBe(true);
    expect(asset.sha256).toHaveLength(64);
    expect(asset.phash).toHaveLength(16);
    expect(hammingDistance(asset.phash, asset.phash)).toBe(0);

    const getImg = await request(app).get(asset.url).expect(200);
    expect(getImg.body.includes(Buffer.from('Exif'))).toBe(false);
  });

  it('enforces ai:useListingAssist permissions and sellerStatus-based daily quota', async () => {
    const buyer = await registerUser({ email: 'q-buyer@example.com', accountType: 'buyer' });
    const unverified = await registerUser({
      email: 'q-unv@example.com',
      accountType: 'seller',
      sellerStatus: 'unverified',
    });
    const approved = await registerUser({
      email: 'q-app@example.com',
      accountType: 'seller',
      sellerStatus: 'approved',
    });

    await request(app)
      .get('/api/ai/quota')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(403);

    const unvRes = await request(app)
      .get('/api/ai/quota')
      .set('Authorization', `Bearer ${unverified.token}`)
      .expect(200);
    expect(unvRes.body.quota.dailyLimit).toBe(5);
    expect(unvRes.body.quota.remainingToday).toBe(5);

    const appRes = await request(app)
      .get('/api/ai/quota')
      .set('Authorization', `Bearer ${approved.token}`)
      .expect(200);
    expect(appRes.body.quota.dailyLimit).toBe(20);
  });

  it('MockProvider returns structured draft and manual auction accepts attributes/condition/tags', async () => {
    const provider = getAIProvider();
    expect(provider.name).toBe('mock');
    const health = await provider.healthCheck();
    expect(health.ok).toBe(true);

    const draft = await provider.analyzeListingImages({ images: [{}], hint: 'vintage watch' });
    expect(draft.draft.category).toBe('Watches');
    expect(draft.confidence.category).toBeGreaterThan(0);

    const seller = await registerUser({
      email: 'man-sel@example.com',
      accountType: 'seller',
      sellerStatus: 'approved',
    });

    const createRes = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({
        title: 'Leica M3 Body',
        description: 'Clean mechanical rangefinder body from private collection.',
        category: 'Cameras',
        attributes: { brand: 'Leica', model: 'M3', format: '35mm Film' },
        condition: 'good',
        tags: ['leica', 'film'],
        startPrice: 900,
        minIncrement: 25,
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
      })
      .expect(201);

    expect(createRes.body.auction.attributes.brand).toBe('Leica');
    expect(createRes.body.auction.condition).toBe('good');
    expect(createRes.body.auction.tags).toEqual(['leica', 'film']);
  });
});
