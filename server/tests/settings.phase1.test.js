const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const { buildDefaultSettings } = require('../src/config/defaultSettings');

async function registerWith(overrides = {}) {
  const email = overrides.email || `user-${Math.random().toString(36).slice(2)}@example.com`;
  const reg = await request(app).post('/api/auth/register').send({
    name: overrides.name || 'Settings User',
    email,
    password: 'password123',
    accountType: overrides.accountType || 'buyer',
  });
  if (overrides.role) {
    await User.findByIdAndUpdate(reg.body.user._id, { role: overrides.role });
  }
  return { user: reg.body.user, token: reg.body.accessToken };
}

describe('Settings Phase 1: Defaults, Permissions & Optimistic Concurrency', () => {
  it('sets buyer publicProfile false and seller publicProfile true by default', () => {
    const buyerDefaults = buildDefaultSettings({ accountType: 'buyer' });
    const sellerDefaults = buildDefaultSettings({ accountType: 'seller' });
    expect(buyerDefaults.privacy.publicProfile).toBe(false);
    expect(sellerDefaults.privacy.publicProfile).toBe(true);
  });

  it('returns role/accountType-scoped sections on GET /api/me/settings', async () => {
    const buyer = await registerWith({ accountType: 'buyer' });
    const seller = await registerWith({ accountType: 'seller' });
    const mod = await registerWith({ role: 'moderator' });

    const bRes = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(bRes.status).toBe(200);
    expect(bRes.body.sections).toContain('preferences');
    expect(bRes.body.sections).not.toContain('seller');
    expect(bRes.body.sections).not.toContain('staff');

    const sRes = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${seller.token}`);
    expect(sRes.body.sections).toContain('seller');
    expect(sRes.body.sections).not.toContain('staff');

    const mRes = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${mod.token}`);
    expect(mRes.body.sections).toContain('staff');
  });

  it('rejects unknown keys / mass-assignment and enforces section permissions', async () => {
    const buyer = await registerWith({ accountType: 'buyer' });

    const badKey = await request(app)
      .patch('/api/me/settings/preferences')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ role: 'admin', theme: 'dark' });
    expect(badKey.status).toBe(400);
    expect(badKey.body.error.code).toBe('VALIDATION_ERROR');

    const forbiddenSeller = await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ storeName: 'Hacked Store' });
    expect(forbiddenSeller.status).toBe(403);
  });

  it('enforces optimistic concurrency (409 on stale version) and locks critical notifications', async () => {
    const { token } = await registerWith({ accountType: 'buyer' });

    await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${token}`);

    const [r1, r2] = await Promise.all([
      request(app)
        .patch('/api/me/settings/preferences')
        .set('Authorization', `Bearer ${token}`)
        .set('If-Match', '0')
        .send({ theme: 'dark' }),
      request(app)
        .patch('/api/me/settings/preferences')
        .set('Authorization', `Bearer ${token}`)
        .set('If-Match', '0')
        .send({ theme: 'light' }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);

    const notifRes = await request(app)
      .patch('/api/me/settings/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({
        events: {
          security: { inApp: false, email: false, push: false },
        },
      });
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.settings.notifications.events.security.inApp).toBe(true);
    expect(notifRes.body.settings.notifications.events.security.email).toBe(true);
  });
});
