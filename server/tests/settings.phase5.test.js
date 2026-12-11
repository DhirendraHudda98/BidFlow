const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const AuditLog = require('../src/models/AuditLog');

async function registerUser({ email, accountType = 'buyer', role = 'user' }) {
  const res = await request(app).post('/api/auth/register').send({
    name: 'Phase5 User',
    email,
    password: 'Password123!',
    accountType,
  });
  if (role !== 'user') {
    await User.findByIdAndUpdate(res.body.user._id, { $set: { role } });
  }
  return { user: res.body.user, token: res.body.accessToken };
}

describe('Phase 5: Data Export, Account Deletion & Platform Settings', () => {
  it('POST /api/me/data-export returns sanitized JSON and logs AuditLog', async () => {
    const { user, token } = await registerUser({ email: 'export@example.com' });

    const res = await request(app)
      .post('/api/me/data-export')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.exportedAt).toBeTruthy();
    expect(res.body.profile.email).toBe('export@example.com');
    expect(res.body.profile.passwordHash).toBeUndefined();
    expect(res.body.profile.totpSecretEnc).toBeUndefined();
    expect(Array.isArray(res.body.bids)).toBe(true);

    const log = await AuditLog.findOne({ actorId: user._id, action: 'account.data_exported' });
    expect(log).toBeTruthy();
  });

  it('blocks account deletion when user is winning or selling a live auction, and supports soft-delete + cancel', async () => {
    const { user: seller, token: sellerToken } = await registerUser({
      email: 'del-seller@example.com',
      accountType: 'seller',
    });
    const { user: bidder, token: bidderToken } = await registerUser({
      email: 'del-bidder@example.com',
      accountType: 'buyer',
    });

    await Auction.create({
      title: 'Live Watch Auction',
      description: 'Test auction',
      category: 'Watches',
      sellerId: seller._id,
      startPrice: 100,
      currentPrice: 150,
      minIncrement: 10,
      currentWinnerId: bidder._id,
      status: 'live',
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 3600000),
    });

    // Re-auth both
    await request(app)
      .post('/api/me/reauth')
      .set('Authorization', `Bearer ${bidderToken}`)
      .send({ password: 'Password123!' })
      .expect(200);

    // Winning bidder cannot delete while auction is live
    const blockedBidder = await request(app)
      .post('/api/me/account/delete')
      .set('Authorization', `Bearer ${bidderToken}`)
      .send({ confirm: 'DELETE' });
    expect(blockedBidder.status).toBe(409);
    expect(blockedBidder.body.error.code).toBe('ACTIVE_AUCTIONS_EXIST');

    // Seller cannot delete while auction is live
    const blockedSeller = await request(app)
      .post('/api/me/account/delete')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ confirm: 'DELETE', currentPassword: 'Password123!' });
    expect(blockedSeller.status).toBe(409);
    expect(blockedSeller.body.error.code).toBe('ACTIVE_AUCTIONS_EXIST');

    // End the auction -> bidder can now schedule deletion and cancel it
    await Auction.updateMany({}, { $set: { status: 'ended' } });

    const delRes = await request(app)
      .post('/api/me/account/delete')
      .set('Authorization', `Bearer ${bidderToken}`)
      .send({ confirm: 'DELETE' })
      .expect(200);
    expect(delRes.body.deletionScheduledFor).toBeTruthy();

    const cancelRes = await request(app)
      .post('/api/me/account/cancel-deletion')
      .set('Authorization', `Bearer ${bidderToken}`)
      .expect(200);
    expect(cancelRes.body.user.deletionScheduledFor).toBeNull();
  });

  it('gates platform settings to admins, enforces strict schema, and logs AuditLog', async () => {
    const mod = await registerUser({ email: 'mod5@example.com', role: 'moderator' });
    const admin = await registerUser({ email: 'admin5@example.com', role: 'admin' });

    await request(app)
      .get('/api/admin/platform-settings')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(403);

    const getRes = await request(app)
      .get('/api/admin/platform-settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(getRes.body.platformSettings.antiSnipingWindowSec).toBe(60);

    await request(app)
      .patch('/api/admin/platform-settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ unknownFlag: true })
      .expect(400);

    const patchRes = await request(app)
      .patch('/api/admin/platform-settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        antiSnipingWindowSec: 90,
        sellerCooldownDays: 14,
        featureFlags: { staff2FA: true, dualControlBusiness: true },
        maintenanceMode: { enabled: false, message: '' },
      })
      .expect(200);

    expect(patchRes.body.platformSettings.antiSnipingWindowSec).toBe(90);
    expect(patchRes.body.platformSettings.sellerCooldownDays).toBe(14);
    expect(patchRes.body.platformSettings.featureFlags.staff2FA).toBe(true);

    const log = await AuditLog.findOne({
      actorId: admin.user._id,
      action: 'platform.settings_updated',
    });
    expect(log).toBeTruthy();
  });
});
