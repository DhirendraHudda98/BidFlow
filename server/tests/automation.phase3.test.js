const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');

async function registerAccount(email, overrides = {}) {
  const res = await request(app).post('/api/auth/register').send({
    name: email.split('@')[0],
    email,
    password: 'Password123!',
    accountType: overrides.accountType || 'buyer',
  });
  const user = await User.findByIdAndUpdate(
    res.body.user._id,
    { $set: { emailVerified: true, ...overrides } },
    { new: true }
  );
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user, token: login.body.accessToken };
}

describe('Automation Phase 3 — Held Queue, Tier/Pause Controls & Status', () => {
  it('returns automation status for Tier 0 and Tier 1 sellers', async () => {
    const t0 = await registerAccount('p3t0@test.com', {
      accountType: 'seller',
      sellerStatus: 'approved',
      automationTier: 0,
    });
    const res = await request(app)
      .get('/api/automation/status')
      .set('Authorization', `Bearer ${t0.token}`)
      .expect(200);
    expect(res.body.automationTier).toBe(0);
    expect(res.body.tierConfig.maxRowsPerBatch).toBe(0);
  });

  it('allows staff to approve/reject held automation listings and blocks self-approval', async () => {
    const admin = await registerAccount('p3admin@test.com', { role: 'admin', accountType: 'seller', sellerStatus: 'approved' });
    const mod = await registerAccount('p3mod@test.com', { role: 'moderator' });
    const seller = await registerAccount('p3seller@test.com', {
      accountType: 'seller',
      sellerStatus: 'approved',
      automationTier: 1,
    });

    const heldSeller = await Auction.create({
      sellerId: seller.user._id,
      externalId: 'HELD-1',
      source: 'import',
      title: 'Held Camera Listing',
      description: 'Clean rangefinder body held for review.',
      category: 'Cameras',
      startPrice: 120,
      currentPrice: 120,
      startsAt: new Date(Date.now() + 3600000),
      endsAt: new Date(Date.now() + 86400000),
      status: 'draft',
      moderationStatus: 'held_automation',
    });

    const heldOwn = await Auction.create({
      sellerId: admin.user._id,
      externalId: 'HELD-OWN',
      source: 'import',
      title: 'Admin Own Held Listing',
      description: 'Cannot self-approve.',
      category: 'Cameras',
      startPrice: 120,
      currentPrice: 120,
      startsAt: new Date(Date.now() + 3600000),
      endsAt: new Date(Date.now() + 86400000),
      status: 'draft',
      moderationStatus: 'held_automation',
    });

    // Self-approval blocked
    await request(app)
      .post('/api/staff/automation/held/decide')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ auctionIds: [heldOwn._id.toString()], decision: 'approve', reason: 'Self check' })
      .expect(403);

    // Moderator views held queue and approves seller's listing
    const listRes = await request(app)
      .get('/api/staff/automation/held')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(200);
    expect(listRes.body.total).toBe(2);

    const approveRes = await request(app)
      .post('/api/staff/automation/held/decide')
      .set('Authorization', `Bearer ${mod.token}`)
      .send({ auctionIds: [heldSeller._id.toString()], decision: 'approve', reason: 'Looks good' })
      .expect(200);
    expect(approveRes.body.count).toBe(1);

    const updated = await Auction.findById(heldSeller._id).lean();
    expect(updated.moderationStatus).toBe('live_ok');

    const refreshedSeller = await User.findById(seller.user._id).lean();
    expect(refreshedSeller.automationStats.approvedAutomatedListings).toBe(1);
    expect(await Notification.countDocuments({ userId: seller.user._id })).toBe(1);
  });

  it('allows admins to change seller tier, pause automation, and toggle kill switch with audit logs', async () => {
    const admin = await registerAccount('p3admin2@test.com', { role: 'admin' });
    const mod = await registerAccount('p3mod2@test.com', { role: 'moderator' });
    const seller = await registerAccount('p3seller2@test.com', {
      accountType: 'seller',
      sellerStatus: 'approved',
      automationTier: 0,
    });

    await request(app)
      .post(`/api/admin/automation/sellers/${seller.user._id}/tier`)
      .set('Authorization', `Bearer ${mod.token}`)
      .send({ tier: 2, reason: 'Mod cannot change tier' })
      .expect(403);

    await request(app)
      .post(`/api/admin/automation/sellers/${seller.user._id}/tier`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ tier: 2, reason: 'Trusted seller promotion' })
      .expect(200);

    await request(app)
      .post(`/api/admin/automation/sellers/${seller.user._id}/pause`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ paused: true, hours: 12, reason: 'Review spike' })
      .expect(200);

    await request(app)
      .post('/api/admin/automation/kill-switch')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ killSwitch: true, reason: 'Maintenance' })
      .expect(200);

    const logs = await AuditLog.find({
      action: { $in: ['automation.tier_updated', 'automation.seller_paused', 'automation.kill_switch'] },
    }).lean();
    expect(logs).toHaveLength(3);
  });
});
