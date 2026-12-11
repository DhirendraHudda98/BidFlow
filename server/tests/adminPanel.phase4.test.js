const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Report = require('../src/models/Report');
const Notification = require('../src/models/Notification');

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

describe('Admin Panel Phase 4: Reports Queue, Merge, Claim & Resolution', () => {
  it('blocks self-report, merges duplicate target reports, and enforces 10/day rate limit', async () => {
    const seller = await registerUser({ email: 'rep-sel@example.com', accountType: 'seller' });
    const u1 = await registerUser({ email: 'rep-u1@example.com' });
    const u2 = await registerUser({ email: 'rep-u2@example.com' });

    const auction = await Auction.create({
      title: 'Suspicious Listing',
      description: 'Desc',
      category: 'Other',
      sellerId: seller.user._id,
      startPrice: 100,
      currentPrice: 600,
      minIncrement: 10,
      status: 'live',
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
    });

    // Self report blocked
    const selfRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ targetType: 'auction', targetId: auction._id, reason: 'misleading' });
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.error.code).toBe('CANNOT_REPORT_SELF');

    // First user creates report
    const r1 = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ targetType: 'auction', targetId: auction._id, reason: 'counterfeit', description: 'Fake logo' })
      .expect(201);
    expect(r1.body.merged).toBe(false);

    // Same user again -> idempotent duplicate
    const r1Dup = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ targetType: 'auction', targetId: auction._id, reason: 'counterfeit' })
      .expect(200);
    expect(r1Dup.body.duplicate).toBe(true);

    // Second user merges into same report and boosts priority
    const r2 = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${u2.token}`)
      .send({ targetType: 'auction', targetId: auction._id, reason: 'counterfeit', description: 'Confirmed fake' })
      .expect(200);
    expect(r2.body.merged).toBe(true);
    expect(r2.body.report.reporterIds).toHaveLength(2);
    expect(r2.body.report.priority).toBeGreaterThan(r1.body.report.priority);

    // Rate limit 10/day
    await Report.insertMany(
      Array.from({ length: 9 }, () => ({
        reporterIds: [u1.user._id],
        targetType: 'user',
        targetId: seller.user._id,
        reason: 'other',
      }))
    );
    const rateRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ targetType: 'user', targetId: seller.user._id, reason: 'other' });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error.code).toBe('REPORT_RATE_LIMIT');
  });

  it('supports 30m claim lock and hide_listing resolution with generic reporter notification', async () => {
    const mod1 = await registerUser({ email: 'rmod1@example.com', role: 'moderator' });
    const mod2 = await registerUser({ email: 'rmod2@example.com', role: 'moderator' });
    const seller = await registerUser({ email: 'rsel@example.com', accountType: 'seller' });
    const reporter = await registerUser({ email: 'ruser@example.com' });

    const auction = await Auction.create({
      title: 'Prohibited Item',
      description: 'Desc',
      category: 'Other',
      sellerId: seller.user._id,
      startPrice: 50,
      currentPrice: 50,
      minIncrement: 5,
      status: 'live',
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
    });

    const repRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${reporter.token}`)
      .send({ targetType: 'auction', targetId: auction._id, reason: 'prohibited' })
      .expect(201);
    const reportId = repRes.body.report._id;

    // Mod 1 claims
    await request(app)
      .post(`/api/admin/reports/${reportId}/claim`)
      .set('Authorization', `Bearer ${mod1.token}`)
      .expect(200);

    // Mod 2 blocked while claim active
    const conflictRes = await request(app)
      .post(`/api/admin/reports/${reportId}/claim`)
      .set('Authorization', `Bearer ${mod2.token}`);
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('ALREADY_CLAIMED');

    // Mod 1 resolves with hide_listing
    const resolveRes = await request(app)
      .post(`/api/admin/reports/${reportId}/resolve`)
      .set('Authorization', `Bearer ${mod1.token}`)
      .send({ action: 'hide_listing', reason: 'Confirmed prohibited item' })
      .expect(200);
    expect(resolveRes.body.report.status).toBe('actioned');

    const updatedAuction = await Auction.findById(auction._id).lean();
    expect(updatedAuction.moderationStatus).toBe('hidden');

    const notif = await Notification.findOne({ userId: reporter.user._id });
    expect(notif).toBeTruthy();
    expect(notif.message).not.toContain('Prohibited Item');
  });
});
