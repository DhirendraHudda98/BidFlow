const request = require('supertest');
const app = require('../src/app');
const UserSettings = require('../src/models/UserSettings');
const { isWithinQuietHours, getNotificationDelivery } = require('../src/services/notify.service');
const { LOCKED_NOTIFICATION_EVENTS } = require('../src/config/defaultSettings');

async function registerBuyer(email = 'buyer3@example.com') {
  const res = await request(app).post('/api/auth/register').send({
    name: 'Phase3 Buyer',
    email,
    password: 'Password123!',
    accountType: 'buyer',
  });
  return { user: res.body.user, token: res.body.accessToken };
}

describe('Phase 3: Notifications & Bidding Settings', () => {
  it('enforces locked critical notification events on the server', async () => {
    const { token } = await registerBuyer('locked@example.com');

    const patchRes = await request(app)
      .patch('/api/me/settings/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({
        events: {
          security: { inApp: false, email: false, push: false },
          auction_won: { inApp: false, email: false, push: false },
          listing_hidden: { inApp: false, email: false, push: false },
          outbid: { inApp: true, email: false, push: false },
        },
      });

    expect(patchRes.status).toBe(200);
    for (const evt of LOCKED_NOTIFICATION_EVENTS) {
      expect(patchRes.body.settings.notifications.events[evt].inApp).toBe(true);
      expect(patchRes.body.settings.notifications.events[evt].email).toBe(true);
    }
    expect(patchRes.body.settings.notifications.events.outbid.email).toBe(false);
  });

  it('suppresses non-critical email during quiet hours but keeps in-app and critical alerts', async () => {
    const { user, token } = await registerBuyer('quiet@example.com');

    await request(app)
      .patch('/api/me/settings/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({
        quietHours: {
          enabled: true,
          start: '22:00',
          end: '07:00',
          timezone: 'UTC',
        },
        events: {
          outbid: { inApp: true, email: true, push: false },
        },
      })
      .expect(200);

    // 23:30 UTC is inside 22:00-07:00 overnight quiet hours
    const night = new Date('2026-01-10T23:30:00.000Z');
    const midday = new Date('2026-01-10T12:00:00.000Z');

    expect(
      isWithinQuietHours({ enabled: true, start: '22:00', end: '07:00', timezone: 'UTC' }, night)
    ).toBe(true);
    expect(
      isWithinQuietHours({ enabled: true, start: '22:00', end: '07:00', timezone: 'UTC' }, midday)
    ).toBe(false);

    const outbidNight = await getNotificationDelivery(user._id, 'outbid', night);
    expect(outbidNight).toEqual({ inApp: true, email: false });

    const outbidDay = await getNotificationDelivery(user._id, 'outbid', midday);
    expect(outbidDay).toEqual({ inApp: true, email: true });

    const criticalNight = await getNotificationDelivery(user._id, 'auction_won', night);
    expect(criticalNight).toEqual({ inApp: true, email: true });
  });

  it('validates bidding settings strictly and persists valid updates', async () => {
    const { user, token } = await registerBuyer('bidding@example.com');

    // Invalid multiplier (3 is not in [1, 2, 5, 10])
    const badMult = await request(app)
      .patch('/api/me/settings/bidding')
      .set('Authorization', `Bearer ${token}`)
      .send({ quickBidMultipliers: [1, 3] });
    expect(badMult.status).toBe(400);

    // Too many multipliers (> 3)
    const tooMany = await request(app)
      .patch('/api/me/settings/bidding')
      .set('Authorization', `Bearer ${token}`)
      .send({ quickBidMultipliers: [1, 2, 5, 10] });
    expect(tooMany.status).toBe(400);

    // Valid update
    const okRes = await request(app)
      .patch('/api/me/settings/bidding')
      .set('Authorization', `Bearer ${token}`)
      .send({
        confirmBidAboveAmount: 500,
        quickBidMultipliers: [2, 5, 10],
        autoWatchOnBid: false,
        defaultBidAmountMode: 'lastUsed',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.settings.bidding).toMatchObject({
      confirmBidAboveAmount: 500,
      quickBidMultipliers: [2, 5, 10],
      autoWatchOnBid: false,
      defaultBidAmountMode: 'lastUsed',
    });

    const doc = await UserSettings.findOne({ userId: user._id }).lean();
    expect(doc.bidding.confirmBidAboveAmount).toBe(500);
  });
});
