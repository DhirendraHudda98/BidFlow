const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const { ensureDefaultTemplates } = require('../src/services/categoryTemplate.service');
const { ingestListing, resetMemoryQuota } = require('../src/automation/ingestion.service');
const { seedAutomationDemo } = require('../src/seedAutomationDemo');

async function registerAdmin(email) {
  const res = await request(app).post('/api/auth/register').send({
    name: 'Admin',
    email,
    password: 'Password123!',
    accountType: 'buyer',
  });
  await User.findByIdAndUpdate(res.body.user._id, {
    $set: { emailVerified: true, role: 'admin' },
  });
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: res.body.user, token: login.body.accessToken };
}

beforeEach(async () => {
  resetMemoryQuota();
  await ensureDefaultTemplates();
});

describe('Automation Phase 6 — House Account, AI Enrichment & Seed Guard', () => {
  it('creates house account, blocks password login, and imports official charity lots', async () => {
    const { token } = await registerAdmin('p6houseadmin@test.com');

    const houseRes = await request(app)
      .post('/api/admin/automation/house/account')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(houseRes.body.houseAccount.isHouseAccount).toBe(true);
    expect(houseRes.body.houseAccount.name).toBe('BidFlow Official');

    // House account cannot log in with password
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'house@bidflow.internal', password: 'Password123!' })
      .expect(403);

    // Import official lot with charityPercent and featured
    const impRes = await request(app)
      .post('/api/admin/automation/house/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        featured: true,
        rows: [
          {
            externalId: 'HOUSE-LOT-1',
            title: 'Official Charity Camera',
            description: 'Certified BidFlow Official charity auction item.',
            category: 'Cameras',
            startPrice: 500,
            charityPercent: 25,
            images: ['https://example.com/official.jpg'],
          },
        ],
      })
      .expect(201);

    expect(impRes.body.batch.stats.created).toBe(1);
    const auction = await Auction.findOne({ externalId: 'HOUSE-LOT-1' }).lean();
    expect(auction.source).toBe('house');
    expect(auction.featured).toBe(true);
    expect(auction.charityPercent).toBe(25);
    expect(auction.sellerSnapshot.displayName).toBe('BidFlow Official');
  });

  it('enriches missing attributes/tags with AI without overwriting seller values', async () => {
    const seller = await User.create({
      name: 'Enrich Seller',
      email: 'p6enrich@test.com',
      passwordHash: 'hash',
      accountType: 'seller',
      sellerStatus: 'approved',
      emailVerified: true,
      automationTier: 2,
    });

    const res = await ingestListing({
      seller,
      aiEnrich: true,
      rawItem: {
        externalId: 'ENRICH-1',
        title: 'Vintage Rangefinder Camera Body',
        description: 'Clean mechanical rangefinder body with seller-provided brand.',
        category: 'Cameras',
        startPrice: 250,
        images: ['https://example.com/cam.jpg'],
        attributes: { brand: 'SellerBrand' },
      },
    });

    expect(res.auction.attributes.brand).toBe('SellerBrand');
    expect(res.auction.aiAssist?.accepted).toBe(true);
    expect(res.auction.aiAssist?.provider).toBe('mock');
  });

  it('refuses to run seedAutomationDemo in production', async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(seedAutomationDemo()).rejects.toThrow(/refuses to run in production/i);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});
