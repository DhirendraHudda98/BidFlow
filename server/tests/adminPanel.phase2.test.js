const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Bid = require('../src/models/Bid');
const SellerApplication = require('../src/models/SellerApplication');
const AuditLog = require('../src/models/AuditLog');
const { computeDailyStatForDate, formatDateUTC } = require('../src/services/dailyStats.service');

async function registerUser({ email, role = 'user', accountType = 'buyer' }) {
  const res = await request(app).post('/api/auth/register').send({
    name: `User ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType,
  });
  if (role !== 'user') {
    await User.findByIdAndUpdate(res.body.user._id, { $set: { role } });
  }
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: login.body.user, token: login.body.accessToken };
}

describe('Admin Panel Phase 2: DailyStat, Overview & Trends', () => {
  it('computeDailyStatForDate is idempotent and computes GMV, sell-through, and categories', async () => {
    const seller = await registerUser({ email: 's-p2@example.com', accountType: 'seller' });
    const bidder = await registerUser({ email: 'b-p2@example.com' });
    const todayStr = formatDateUTC(new Date());

    const soldAuction = await Auction.create({
      title: 'Sold Camera',
      description: 'Mint',
      category: 'Cameras',
      sellerId: seller.user._id,
      startPrice: 100,
      currentPrice: 250,
      minIncrement: 10,
      bidCount: 3,
      currentWinnerId: bidder.user._id,
      status: 'ended',
      startsAt: new Date(Date.now() - 7200_000),
      endsAt: new Date(),
    });

    await Auction.create({
      title: 'Unsold Watch',
      description: 'No bids',
      category: 'Watches',
      sellerId: seller.user._id,
      startPrice: 200,
      currentPrice: 200,
      minIncrement: 10,
      bidCount: 0,
      status: 'ended',
      startsAt: new Date(Date.now() - 7200_000),
      endsAt: new Date(),
    });

    await Bid.create({
      auctionId: soldAuction._id,
      bidderId: bidder.user._id,
      amount: 250,
    });

    const first = await computeDailyStatForDate(todayStr);
    const second = await computeDailyStatForDate(todayStr);

    expect(first.gmv).toBe(250);
    expect(first.auctionsCreated).toBe(2);
    expect(first.auctionsEnded).toBe(2);
    expect(first.auctionsSold).toBe(1);
    expect(first.sellThroughRate).toBe(0.5);
    expect(first.totalBids).toBe(1);
    expect(first.platformFeeEstimate).toBe(12.5);

    // Idempotent second run
    expect(second.gmv).toBe(first.gmv);
    expect(second.auctionsSold).toBe(first.auctionsSold);
    expect(second.sellThroughRate).toBe(first.sellThroughRate);
  });

  it('scopes overview queue cards and recentActivity by role permissions', async () => {
    const mod = await registerUser({ email: 'mod-p2@example.com', role: 'moderator' });
    const admin = await registerUser({ email: 'admin-p2@example.com', role: 'admin' });
    const seller = await registerUser({ email: 'app-p2@example.com', accountType: 'seller' });

    await SellerApplication.create({
      userId: seller.user._id,
      status: 'pending',
      submittedAt: new Date(Date.now() - 3600_000),
      attemptNumber: 1,
    });

    await AuditLog.create({
      actorId: admin.user._id,
      actorRole: 'admin',
      action: 'platform.settings_updated',
      targetType: 'PlatformSettings',
      targetId: 'global',
    });

    const modRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(200);
    expect(modRes.body.needsAttention.sellerApplications.count).toBe(1);
    expect(modRes.body.needsAttention.approvals).toBeUndefined();
    expect(modRes.body.needsAttention.failedJobs).toBeUndefined();
    expect(modRes.body.recentActivity).toHaveLength(0);

    const adminRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(adminRes.body.needsAttention.sellerApplications.count).toBe(1);
    expect(adminRes.body.needsAttention.approvals).toBeDefined();
    expect(adminRes.body.needsAttention.failedJobs).toBeDefined();
    expect(adminRes.body.recentActivity.length).toBeGreaterThanOrEqual(1);
  });

  it('GET /api/admin/trends returns 7d series and previous-period comparison', async () => {
    const admin = await registerUser({ email: 'trends-p2@example.com', role: 'admin' });

    await request(app)
      .post('/api/admin/stats/rebuild')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ days: 7 })
      .expect(200);

    const res = await request(app)
      .get('/api/admin/trends?range=7d&compare=true')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    expect(res.body.range).toBe('7d');
    expect(res.body.series).toHaveLength(7);
    expect(res.body.totals).toBeDefined();
    expect(res.body.previousTotals).toBeDefined();
  });
});
