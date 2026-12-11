const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const ListingSchedule = require('../src/models/ListingSchedule');
const PlatformSettings = require('../src/models/PlatformSettings');
const {
  computeNextRunAt,
  assignSpreadEndTime,
  resetSpreadBuckets,
  runScheduleOnce,
  catchUpDueSchedules,
} = require('../src/automation/schedule.service');
const { resetMemoryQuota } = require('../src/automation/ingestion.service');

async function registerSeller(email, tier = 1) {
  const res = await request(app).post('/api/auth/register').send({
    name: `Seller ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType: 'seller',
  });
  const user = await User.findByIdAndUpdate(
    res.body.user._id,
    { $set: { emailVerified: true, sellerStatus: 'approved', automationTier: tier } },
    { new: true }
  );
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user, token: login.body.accessToken };
}

beforeEach(() => {
  resetSpreadBuckets();
  resetMemoryQuota();
});

describe('Automation Phase 4 — Scheduling, DST & Ending Spread', () => {
  it('computes DST-safe local nextRunAt across spring-forward in America/New_York', () => {
    const schedule = { timezone: 'America/New_York', strategy: 'per_day', timesOfDay: ['09:00'] };

    // March 7, 2026 (EST = UTC-5): 09:00 local = 14:00Z
    const preDst = computeNextRunAt(schedule, new Date('2026-03-07T06:00:00Z'));
    expect(preDst.toISOString()).toBe('2026-03-07T14:00:00.000Z');

    // March 8, 2026 (spring forward at 02:00 -> EDT = UTC-4): 09:00 local = 13:00Z
    const postDst = computeNextRunAt(schedule, new Date('2026-03-08T06:00:00Z'));
    expect(postDst.toISOString()).toBe('2026-03-08T13:00:00.000Z');
  });

  it('spreads ending times to respect maxEndsPerMinute and avoids quiet hours', async () => {
    const settings = {
      automation: { maxEndsPerMinute: 3, maxEndsPerHourPerSeller: 50 },
    };
    const startsAt = new Date('2026-06-01T12:00:00Z');
    const minuteCounts = new Map();

    for (let i = 0; i < 10; i += 1) {
      const end = await assignSpreadEndTime({
        startsAt,
        durationHours: 24,
        endSpreadMinutes: 30,
        sellerId: 'seller-1',
        timezone: 'UTC',
        settings,
      });
      const key = end.toISOString();
      minuteCounts.set(key, (minuteCounts.get(key) || 0) + 1);
    }

    for (const count of minuteCounts.values()) {
      expect(count).toBeLessThanOrEqual(3);
    }
    expect(minuteCounts.size).toBeGreaterThanOrEqual(4);

    // Quiet hours check: 03:00 UTC should shift out to >= 06:00 UTC
    const quietStart = new Date('2026-06-01T03:00:00Z');
    const shifted = await assignSpreadEndTime({
      startsAt: quietStart,
      durationHours: 24,
      endSpreadMinutes: 30,
      sellerId: 'seller-2',
      timezone: 'UTC',
      settings,
    });
    expect(shifted.getUTCHours()).toBeGreaterThanOrEqual(6);
  });

  it('enqueues drafts, catches up due schedules once, and pauses if seller is suspended at publish time', async () => {
    const { user, token } = await registerSeller('p4sched@test.com', 1);
    await PlatformSettings.create({ key: 'global', automation: { enabled: true } });

    const createRes = await request(app)
      .post('/api/automation/schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Morning Drop', timezone: 'UTC', perRun: 2, durationHours: 48 })
      .expect(201);
    const schedId = createRes.body.schedule._id;

    const drafts = await Auction.insertMany(
      [1, 2, 3].map((n) => ({
        sellerId: user._id,
        externalId: `SCHED-${n}`,
        source: 'import',
        title: `Scheduled Item ${n}`,
        description: 'Clean item ready for scheduled drip publishing.',
        category: 'Cameras',
        startPrice: 100,
        currentPrice: 100,
        startsAt: new Date(Date.now() + 3600000),
        endsAt: new Date(Date.now() + 86400000),
        status: 'draft',
        moderationStatus: 'live_ok',
      }))
    );

    await request(app)
      .post(`/api/automation/schedules/${schedId}/enqueue`)
      .set('Authorization', `Bearer ${token}`)
      .send({ auctionIds: drafts.map((d) => d._id.toString()) })
      .expect(200);

    // Make schedule due in the past so catchUpDueSchedules picks it up
    await ListingSchedule.updateOne(
      { _id: schedId },
      { $set: { nextRunAt: new Date(Date.now() - 60_000) } }
    );

    const catchup1 = await catchUpDueSchedules({ now: new Date() });
    expect(catchup1[0].publishedCount).toBe(2);

    // Immediate second catch-up should NOT double-publish
    const catchup2 = await catchUpDueSchedules({ now: new Date() });
    expect(catchup2).toHaveLength(0);

    // Suspend seller, then trigger runScheduleOnce -> must NOT publish 3rd draft & must pause schedule
    await User.updateOne({ _id: user._id }, { $set: { sellerStatus: 'suspended' } });
    const later = new Date(Date.now() + 120_000);
    const suspRes = await runScheduleOnce(schedId, { now: later });
    expect(suspRes.paused).toBe(true);

    const remainingDraft = await Auction.findById(drafts[2]._id).lean();
    expect(remainingDraft.status).toBe('draft');
  });
});
