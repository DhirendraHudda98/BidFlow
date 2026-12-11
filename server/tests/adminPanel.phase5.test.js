const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Bid = require('../src/models/Bid');
const Session = require('../src/models/Session');
const RiskFlag = require('../src/models/RiskFlag');
const { evaluateBidRisk } = require('../src/services/riskEngine.service');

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

describe('Admin Panel Phase 5: Fraud & Risk Engine', () => {
  it('flags seller_bidder_link, new_account_high_value, bid_velocity, and hashes IPs', async () => {
    const seller = await registerUser({ email: 'risk-sel@example.com', accountType: 'seller' });
    const bidder = await registerUser({ email: 'risk-bid@example.com' });

    // Shared IP between seller and bidder
    await Session.updateMany(
      { userId: { $in: [seller.user._id, bidder.user._id] } },
      { $set: { ip: '203.0.113.42' } }
    );

    const auction = await Auction.create({
      title: 'High Value Watch',
      description: 'Desc',
      category: 'Watches',
      sellerId: seller.user._id,
      startPrice: 100,
      currentPrice: 600,
      minIncrement: 10,
      status: 'live',
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
    });

    // 8 rapid bids in last 60s
    await Bid.insertMany(
      Array.from({ length: 8 }, (_, i) => ({
        auctionId: auction._id,
        bidderId: bidder.user._id,
        amount: 110 + i * 10,
      }))
    );

    const flags = await evaluateBidRisk({
      auctionId: auction._id,
      userId: bidder.user._id,
      amount: 600,
    });

    const ruleTypes = flags.map((f) => f.ruleType);
    expect(ruleTypes).toContain('seller_bidder_link');
    expect(ruleTypes).toContain('new_account_high_value');
    expect(ruleTypes).toContain('bid_velocity');

    // Verify raw IP is never stored in evidence
    const linkFlag = flags.find((f) => f.ruleType === 'seller_bidder_link');
    expect(linkFlag.evidence.ipHash).toBeTruthy();
    expect(JSON.stringify(linkFlag.evidence)).not.toContain('203.0.113.42');
  });

  it('backtest creates 0 RiskFlag records and rules config + review update false-positive rates', async () => {
    const admin = await registerUser({ email: 'risk-admin@example.com', role: 'admin' });
    const mod = await registerUser({ email: 'risk-mod@example.com', role: 'moderator' });
    const seller = await registerUser({ email: 'bt-sel@example.com', accountType: 'seller' });
    const bidder = await registerUser({ email: 'bt-bid@example.com' });

    const auction = await Auction.create({
      title: 'Backtest Item',
      description: 'Desc',
      category: 'Other',
      sellerId: seller.user._id,
      startPrice: 100,
      currentPrice: 800,
      minIncrement: 10,
      status: 'live',
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
    });
    await Bid.create({ auctionId: auction._id, bidderId: bidder.user._id, amount: 800 });

    // Backtest creates 0 real flags
    const btRes = await request(app)
      .post('/api/admin/risk/backtest')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ newAccountHighValueAmount: 500 })
      .expect(200);
    expect(btRes.body.totalSimulated).toBeGreaterThanOrEqual(1);
    expect(await RiskFlag.countDocuments({})).toBe(0);

    // Moderator blocked from rules config
    await request(app)
      .get('/api/admin/risk/rules')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(403);

    // Admin updates rule threshold
    await request(app)
      .patch('/api/admin/risk/rules')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ newAccountHighValueAmount: 300, currentPassword: 'Password123!' })
      .expect(200);

    // Create a real flag and dismiss it -> check falsePositiveRates
    const created = await evaluateBidRisk({
      auctionId: auction._id,
      userId: bidder.user._id,
      amount: 800,
    });
    expect(created.length).toBeGreaterThan(0);

    await request(app)
      .post(`/api/admin/risk/${created[0]._id}/review`)
      .set('Authorization', `Bearer ${mod.token}`)
      .send({ decision: 'dismiss', reason: 'Verified legitimate buyer' })
      .expect(200);

    const rulesRes = await request(app)
      .get('/api/admin/risk/rules')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(rulesRes.body.falsePositiveRates[created[0].ruleType].falsePositiveRate).toBe(1);
  });
});
