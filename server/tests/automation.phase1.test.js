const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const PlatformSettings = require('../src/models/PlatformSettings');
const { can } = require('../src/auth/permissions');
const { ensureDefaultTemplates } = require('../src/services/categoryTemplate.service');
const {
  ingestListing,
  reserveDailyQuota,
  releaseDailyQuota,
  resetMemoryQuota,
} = require('../src/automation/ingestion.service');

async function createSeller(email, overrides = {}) {
  const res = await request(app).post('/api/auth/register').send({
    name: `Seller ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType: 'seller',
  });
  return User.findByIdAndUpdate(
    res.body.user._id,
    { $set: { emailVerified: true, sellerStatus: 'approved', ...overrides } },
    { new: true }
  );
}

beforeEach(async () => {
  resetMemoryQuota();
  await ensureDefaultTemplates();
});

describe('Automation Phase 1 — Tiers, Permissions, Kill Switch & Ingestion', () => {
  it('gates automation permissions by trust tier and house account flag', async () => {
    const t0 = await createSeller('t0@test.com', { automationTier: 0 });
    const t1 = await createSeller('t1@test.com', { automationTier: 1 });
    const t2 = await createSeller('t2@test.com', { automationTier: 2 });
    const house = await createSeller('house@test.com', { isHouseAccount: true, automationTier: 0 });

    expect(can(t0, 'automation:import')).toBe(false);
    expect(can(t1, 'automation:import')).toBe(true);
    expect(can(t1, 'automation:api')).toBe(false);
    expect(can(t2, 'automation:api')).toBe(true);
    expect(can(house, 'automation:api')).toBe(true);
  });

  it('enforces kill switch, per-seller pause, and atomic daily quota', async () => {
    const seller = await createSeller('quota@test.com', { automationTier: 1 });

    await reserveDailyQuota(seller._id.toString(), 2, 3);
    await expect(reserveDailyQuota(seller._id.toString(), 2, 3)).rejects.toMatchObject({
      code: 'AUTOMATION_QUOTA_EXCEEDED',
    });
    await releaseDailyQuota(seller._id.toString(), 2);
    await expect(reserveDailyQuota(seller._id.toString(), 2, 3)).resolves.toMatchObject({
      used: 2,
      remaining: 1,
    });

    await PlatformSettings.create({
      key: 'global',
      automation: { killSwitch: true, killSwitchReason: 'Emergency stop' },
    });

    await expect(
      ingestListing({
        seller,
        rawItem: {
          externalId: 'SKU-1',
          title: 'Vintage Camera Body',
          description: 'Clean rangefinder body with crisp shutter speeds.',
          category: 'Cameras',
          startPrice: 150,
          images: ['https://example.com/1.jpg'],
        },
      })
    ).rejects.toMatchObject({ code: 'AUTOMATION_DISABLED' });

    await PlatformSettings.deleteMany({});
    seller.automationPausedUntil = new Date(Date.now() + 3600_000);
    seller.automationPauseReason = 'High rejection rate';

    await expect(
      ingestListing({
        seller,
        rawItem: {
          externalId: 'SKU-1',
          title: 'Vintage Camera Body',
          description: 'Clean rangefinder body with crisp shutter speeds.',
          category: 'Cameras',
          startPrice: 150,
          images: ['https://example.com/1.jpg'],
        },
      })
    ).rejects.toMatchObject({ code: 'AUTOMATION_PAUSED' });
  });

  it('deduplicates by (sellerId, externalId), holds Tier 1 drafts, and locks live auctions with bids', async () => {
    const seller = await createSeller('dedupe@test.com', { automationTier: 1 });

    const first = await ingestListing({
      seller,
      rawItem: {
        externalId: 'SKU-CAM-1',
        title: 'Rangefinder Camera 35mm',
        description: 'Classic mechanical 35mm rangefinder camera body.',
        category: 'Cameras',
        startPrice: 200,
        images: ['https://example.com/cam.jpg'],
      },
    });
    expect(first.action).toBe('created');
    expect(first.auction.status).toBe('draft');
    expect(first.auction.moderationStatus).toBe('held_automation');

    const second = await ingestListing({
      seller,
      rawItem: {
        externalId: 'SKU-CAM-1',
        title: 'Rangefinder Camera 35mm Updated',
        description: 'Classic mechanical 35mm rangefinder camera body updated.',
        category: 'Cameras',
        startPrice: 220,
        images: ['https://example.com/cam.jpg'],
      },
    });
    expect(second.action).toBe('updated');
    expect(second.auction._id.toString()).toBe(first.auction._id.toString());
    expect(await Auction.countDocuments({ sellerId: seller._id, externalId: 'SKU-CAM-1' })).toBe(1);

    await Auction.updateOne({ _id: first.auction._id }, { $set: { status: 'live', bidCount: 2 } });
    await expect(
      ingestListing({
        seller,
        rawItem: {
          externalId: 'SKU-CAM-1',
          title: 'Attempted Overwrite',
          description: 'Should not overwrite live auction with bids.',
          category: 'Cameras',
          startPrice: 250,
          images: ['https://example.com/cam.jpg'],
        },
      })
    ).rejects.toMatchObject({ code: 'LIVE_AUCTION_LOCKED' });
  });
});
