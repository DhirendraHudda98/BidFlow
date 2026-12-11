const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const AIJob = require('../src/models/AIJob');
const RiskFlag = require('../src/models/RiskFlag');
const PlatformSettings = require('../src/models/PlatformSettings');
const { ensureDefaultTemplates } = require('../src/services/categoryTemplate.service');
const { computePriceSuggestion } = require('../src/ai/pricing.service');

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
  return { user: res.body.user, token: login.body.accessToken };
}

let seller1;
let seller2;
let token1;
let token2;

beforeEach(async () => {
  await ensureDefaultTemplates();
  const s1 = await registerSeller('p4seller1@test.com');
  const s2 = await registerSeller('p4seller2@test.com');
  seller1 = s1.user;
  token1 = s1.token;
  seller2 = s2.user;
  token2 = s2.token;
});

describe('AI Phase 4 — Pricing & Safety', () => {
  it('returns null priceSuggestion below 8 comparables and computes percentiles once >= 8 exist', async () => {
    const emptyRes = await computePriceSuggestion({ category: 'Cameras' });
    expect(emptyRes.priceSuggestion).toBeNull();
    expect(emptyRes.message).toBe('Not enough comparable sales yet');
    expect(emptyRes.sampleSize).toBe(0);

    const now = Date.now();
    const prices = [100, 120, 140, 160, 180, 200, 220, 240, 260, 300];
    await Auction.insertMany(
      prices.map((p, idx) => ({
        sellerId: seller1._id,
        title: `Sold Camera ${idx}`,
        description: 'Ended sold camera',
        category: 'Cameras',
        startPrice: 50,
        currentPrice: p,
        currentWinnerId: seller2._id,
        startsAt: new Date(now - 10 * 86400000),
        endsAt: new Date(now - (idx + 1) * 86400000),
        status: 'ended',
      }))
    );

    const res = await request(app)
      .get('/api/ai/price-suggestion?category=Cameras')
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);

    expect(res.body.pricing.sampleSize).toBe(10);
    expect(res.body.pricing.priceSuggestion).toBeTruthy();
    expect(res.body.pricing.priceSuggestion.median).toBe(190);
    expect(res.body.pricing.priceSuggestion.p25).toBeLessThan(190);
    expect(res.body.pricing.priceSuggestion.p75).toBeGreaterThan(190);
    expect(res.body.pricing.priceSuggestion.startPrice).toBeGreaterThan(0);
    expect(res.body.pricing.priceSuggestion.buckets.length).toBeGreaterThan(0);
  });

  it('blocks prohibited items with a generic warning without revealing rules', async () => {
    const futureStart = new Date(Date.now() + 3600000).toISOString();
    const futureEnd = new Date(Date.now() + 86400000).toISOString();

    const res = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Replica watch for sale',
        description: 'High quality replica timepiece',
        category: 'Watches',
        startPrice: 100,
        minIncrement: 5,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(400);

    expect(res.body.error.code).toBe('PROHIBITED_ITEM');
    expect(res.body.error.message).toContain('This item may not be allowed on BidFlow');
    expect(res.body.error.message.toLowerCase()).not.toContain('replica');
  });

  it('flags high-risk brands and routes to under_review when requireStaffReviewForHighRiskBrands is enabled', async () => {
    await PlatformSettings.create({
      ai: { requireStaffReviewForHighRiskBrands: true },
    });

    const futureStart = new Date(Date.now() + 3600000).toISOString();
    const futureEnd = new Date(Date.now() + 86400000).toISOString();

    const res = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Vintage Rolex Datejust',
        description: 'Stainless steel watch case and bracelet',
        category: 'Watches',
        startPrice: 1500,
        minIncrement: 25,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(201);

    expect(res.body.auction.moderationStatus).toBe('under_review');
    const flag = await RiskFlag.findOne({
      auctionId: res.body.auction._id,
      ruleType: 'high_risk_brand',
    }).lean();
    expect(flag).toBeTruthy();
    expect(flag.evidence.brands).toContain('rolex');
  });

  it('allows same-seller relisting with identical phash but flags duplicate_image across sellers', async () => {
    const futureStart = new Date(Date.now() + 3600000).toISOString();
    const futureEnd = new Date(Date.now() + 86400000).toISOString();
    const phash = 'abcdef0123456789';

    // Seller 1 first listing
    await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Rangefinder Camera 1',
        description: 'Classic silver rangefinder camera body',
        category: 'Cameras',
        images: ['https://example.com/cam1.jpg'],
        imageHashes: [phash],
        startPrice: 120,
        minIncrement: 5,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(201);

    // Same seller relisting: allowed without duplicate_image flag
    await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Rangefinder Camera Relist',
        description: 'Classic silver rangefinder camera body relisted',
        category: 'Cameras',
        images: ['https://example.com/cam1.jpg'],
        imageHashes: [phash],
        startPrice: 125,
        minIncrement: 5,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(201);

    expect(await RiskFlag.countDocuments({ ruleType: 'duplicate_image' })).toBe(0);

    // Different seller using matching phash: creates duplicate_image RiskFlag
    const res2 = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        title: 'Suspicious Copy Listing',
        description: 'Another seller using the same image hash',
        category: 'Cameras',
        images: ['https://example.com/cam2.jpg'],
        imageHashes: [phash],
        startPrice: 110,
        minIncrement: 5,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(201);

    const dupFlag = await RiskFlag.findOne({
      auctionId: res2.body.auction._id,
      ruleType: 'duplicate_image',
    }).lean();
    expect(dupFlag).toBeTruthy();
    expect(dupFlag.evidence.hammingDistance).toBe(0);
    expect(dupFlag.evidence.matchedImages).toContain('https://example.com/cam1.jpg');
  });

  it('tracks whether the seller kept or changed the AI price suggestion', async () => {
    const job = await AIJob.create({
      userId: seller1._id,
      status: 'succeeded',
      provider: 'mock',
      model: 'mock-v1',
      promptVersion: 'listing.v1',
      result: {
        draft: {
          title: 'Test Camera',
          description: 'Clean camera body',
          category: 'Cameras',
          condition: 'good',
          tags: ['camera'],
        },
        pricing: {
          priceSuggestion: {
            p25: 150,
            median: 200,
            p75: 250,
            startPrice: 90,
            reservePrice: 140,
            minIncrement: 10,
            durationDays: 5,
          },
        },
      },
    });

    const futureStart = new Date(Date.now() + 3600000).toISOString();
    const futureEnd = new Date(Date.now() + 86400000).toISOString();

    const keptRes = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Test Camera',
        description: 'Clean camera body',
        category: 'Cameras',
        condition: 'good',
        tags: ['camera'],
        aiAssist: { jobId: job._id.toString() },
        sellerAccuracyConfirmed: true,
        startPrice: 90,
        minIncrement: 10,
        startsAt: futureStart,
        endsAt: futureEnd,
        isDraft: false,
      })
      .expect(201);

    expect(keptRes.body.auction.aiAssist.priceSuggestionKept).toBe(true);
    expect(keptRes.body.auction.aiAssist.priceSuggestionStartPrice).toBe(90);
  });
});
