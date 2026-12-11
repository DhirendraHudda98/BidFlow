const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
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

describe('Admin Panel Phase 6: Staff, Content & Announcements', () => {
  it('supports staff invites, permission overrides, and staff deactivation', async () => {
    const admin = await registerUser({ email: 's6-admin@example.com', role: 'admin' });
    const mod = await registerUser({ email: 's6-mod@example.com', role: 'moderator' });

    // Create & revoke invite
    const invRes = await request(app)
      .post('/api/admin/staff/invites')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: 'newmod@example.com', name: 'New Mod', role: 'moderator', currentPassword: 'Password123!' })
      .expect(201);
    await request(app)
      .delete(`/api/admin/staff/invites/${invRes.body.invite._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    // Update permission overrides
    const permRes = await request(app)
      .patch(`/api/admin/staff/${mod.user._id}/permissions`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        permissionGrants: ['export:run'],
        permissionDenies: ['auction:hide'],
        currentPassword: 'Password123!',
      })
      .expect(200);
    expect(permRes.body.user.permissionGrants).toContain('export:run');
    expect(permRes.body.user.permissionDenies).toContain('auction:hide');

    // Deactivate moderator
    const deactRes = await request(app)
      .post(`/api/admin/staff/${mod.user._id}/deactivate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Role ended', currentPassword: 'Password123!' })
      .expect(200);
    expect(deactRes.body.user.role).toBe('user');
  });

  it('supports categories CRUD + reorder and site banners CRUD', async () => {
    const admin = await registerUser({ email: 'c6-admin@example.com', role: 'admin' });

    const c1 = await request(app)
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Watches', slug: 'watches', order: 0 })
      .expect(201);
    const c2 = await request(app)
      .post('/api/admin/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Cameras', slug: 'cameras', order: 1 })
      .expect(201);

    await request(app)
      .post('/api/admin/categories/reorder')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ orderedIds: [c2.body.category._id, c1.body.category._id] })
      .expect(200);

    const listCats = await request(app)
      .get('/api/admin/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(listCats.body.items[0].slug).toBe('cameras');

    const b1 = await request(app)
      .post('/api/admin/banners')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ text: 'Weekend fee discount!', theme: 'info', audience: 'all' })
      .expect(201);
    expect(b1.body.banner.active).toBe(true);
  });

  it('enforces 3/day rate limit on announcements, respects opt-outs, and supports cancel', async () => {
    const admin = await registerUser({ email: 'a6-admin@example.com', role: 'admin' });
    const buyer = await registerUser({ email: 'a6-buyer@example.com' });

    // Buyer opts out of marketing notifications (default inApp is false)
    await request(app)
      .patch('/api/me/settings/notifications')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ events: { marketing: { inApp: false, email: false, push: false } } })
      .expect(200);

    // Non-critical announcement respects opt-out
    await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Promo', body: 'Check out new lots', audience: 'buyers', critical: false })
      .expect(201);
    expect(await Notification.countDocuments({ userId: buyer.user._id, type: 'announcement' })).toBe(0);

    // Critical announcement bypasses opt-out
    await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Maintenance', body: 'Tonight 2AM UTC', audience: 'buyers', critical: true })
      .expect(201);
    expect(await Notification.countDocuments({ userId: buyer.user._id, type: 'announcement' })).toBe(1);

    // Scheduled announcement + cancel
    const sched = await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Future Notice',
        body: 'Scheduled',
        scheduledFor: new Date(Date.now() + 3600_000).toISOString(),
      })
      .expect(201);
    expect(sched.body.announcement.status).toBe('scheduled');

    await request(app)
      .post(`/api/admin/announcements/${sched.body.announcement._id}/cancel`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    // 3rd active broadcast succeeds, 4th active broadcast in 24h blocked
    await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: '3rd Active', body: 'Allowed' })
      .expect(201);

    const rateRes = await request(app)
      .post('/api/admin/announcements')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: '4th Active', body: 'Blocked' });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error.code).toBe('ANNOUNCEMENT_RATE_LIMIT');
  });
});
