const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');

async function registerUser({ email, accountType = 'buyer', role = 'user', sellerStatus = null }) {
  const res = await request(app).post('/api/auth/register').send({
    name: 'Phase4 User',
    email,
    password: 'Password123!',
    accountType,
  });
  const updates = {};
  if (role !== 'user') updates.role = role;
  if (sellerStatus) updates.sellerStatus = sellerStatus;
  if (Object.keys(updates).length > 0) {
    await User.findByIdAndUpdate(res.body.user._id, { $set: updates });
  }
  return { user: res.body.user, token: res.body.accessToken };
}

describe('Phase 4: Seller Store & Staff Settings', () => {
  it('gates seller settings to seller accounts and enforces slug rules', async () => {
    const buyer = await registerUser({ email: 'buyer4@example.com', accountType: 'buyer' });
    const seller1 = await registerUser({
      email: 'seller1@example.com',
      accountType: 'seller',
      sellerStatus: 'approved',
    });
    const seller2 = await registerUser({
      email: 'seller2@example.com',
      accountType: 'seller',
      sellerStatus: 'pending',
    });

    // Buyer blocked
    await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ storeName: 'Nope' })
      .expect(403);

    // Reserved slug rejected
    const reservedRes = await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${seller1.token}`)
      .send({ storeSlug: 'admin' });
    expect(reservedRes.status).toBe(400);
    expect(reservedRes.body.error.code).toBe('RESERVED_SLUG');

    // Valid seller store update
    const okRes = await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${seller1.token}`)
      .send({
        storeName: 'Vintage Optics',
        storeSlug: 'vintage-optics',
        returnPolicy: '14days',
        defaultDuration: 48,
        defaultMinIncrement: 10,
        vacationMode: { enabled: true, until: '2026-12-31', message: 'Away for holidays' },
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.settings.seller.storeSlug).toBe('vintage-optics');
    expect(okRes.body.settings.seller.vacationMode.enabled).toBe(true);

    // Duplicate slug rejected for seller2
    const dupRes = await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${seller2.token}`)
      .send({ storeSlug: 'vintage-optics' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('SLUG_TAKEN');

    // Clearing slug to null does not conflict across sellers
    await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${seller2.token}`)
      .send({ storeName: 'Another Store', storeSlug: null })
      .expect(200);
  });

  it('gates staff settings to moderators/admins and validates strict schema', async () => {
    const seller = await registerUser({
      email: 'sellstaff@example.com',
      accountType: 'seller',
      sellerStatus: 'approved',
    });
    const mod = await registerUser({
      email: 'mod4@example.com',
      accountType: 'buyer',
      role: 'moderator',
    });

    await request(app)
      .patch('/api/me/settings/staff')
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ queueSort: 'newest' })
      .expect(403);

    await request(app)
      .patch('/api/me/settings/staff')
      .set('Authorization', `Bearer ${mod.token}`)
      .send({ unknownKey: true })
      .expect(400);

    const okRes = await request(app)
      .patch('/api/me/settings/staff')
      .set('Authorization', `Bearer ${mod.token}`)
      .send({
        queueDefaultFilters: { status: 'needs_info', assignedToMe: true },
        queueSort: 'newest',
        emailDigest: 'daily',
        desktopAlertsForNewApplications: false,
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.settings.staff).toMatchObject({
      queueDefaultFilters: { status: 'needs_info', assignedToMe: true },
      queueSort: 'newest',
      emailDigest: 'daily',
      desktopAlertsForNewApplications: false,
    });
  });
});
