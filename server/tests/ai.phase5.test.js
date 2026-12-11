const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const AIJob = require('../src/models/AIJob');
const AuditLog = require('../src/models/AuditLog');
const PlatformSettings = require('../src/models/PlatformSettings');
const { cleanupExpiredAiJobs } = require('../src/ai/pipeline.service');

async function registerUser(email, { accountType = 'buyer', role = 'user', sellerStatus = 'unverified' } = {}) {
  const res = await request(app).post('/api/auth/register').send({
    name: email.split('@')[0],
    email,
    password: 'Password123!',
    accountType,
  });
  await User.findByIdAndUpdate(res.body.user._id, {
    $set: { emailVerified: true, role, sellerStatus },
  });
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: res.body.user, token: login.body.accessToken };
}

let adminToken;
let modToken;
let seller;
let sellerToken;

beforeEach(async () => {
  const admin = await registerUser('p5admin@test.com', { role: 'admin' });
  const mod = await registerUser('p5mod@test.com', { role: 'moderator' });
  const sel = await registerUser('p5seller@test.com', {
    accountType: 'seller',
    sellerStatus: 'approved',
  });
  adminToken = admin.token;
  modToken = mod.token;
  seller = sel.user;
  sellerToken = sel.token;
});

describe('AI Phase 5 — Admin, Staff, Settings & Retention', () => {
  it('returns AI usage metrics and filtered jobs to staff and blocks non-staff', async () => {
    await AIJob.create([
      {
        userId: seller._id,
        status: 'succeeded',
        provider: 'mock',
        model: 'mock-v1',
        latencyMs: 120,
        costEstimateMicros: 500,
      },
      {
        userId: seller._id,
        status: 'failed',
        provider: 'mock',
        model: 'mock-v1',
        latencyMs: 300,
        costEstimateMicros: 0,
      },
    ]);

    await request(app)
      .get('/api/staff/ai/usage')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(403);

    const usageRes = await request(app)
      .get('/api/staff/ai/usage')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);

    expect(usageRes.body.usage.total).toBe(2);
    expect(usageRes.body.usage.succeeded).toBe(1);
    expect(usageRes.body.usage.failed).toBe(1);
    expect(usageRes.body.usage.failureRate).toBe(0.5);
    expect(usageRes.body.usage.p95LatencyMs).toBe(300);

    const jobsRes = await request(app)
      .get('/api/staff/ai/jobs?status=failed')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);

    expect(jobsRes.body.jobs).toHaveLength(1);
    expect(jobsRes.body.jobs[0].status).toBe('failed');
  });

  it('allows admins to update AI settings and toggle kill switch with audit logs', async () => {
    await request(app)
      .post('/api/admin/ai/kill-switch')
      .set('Authorization', `Bearer ${modToken}`)
      .send({ enabled: false, reason: 'Mod cannot toggle' })
      .expect(403);

    const settingsRes = await request(app)
      .post('/api/admin/ai/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        dailyQuotaApproved: 35,
        showAiBadgeToBuyers: true,
      })
      .expect(200);

    expect(settingsRes.body.ai.dailyQuotaApproved).toBe(35);
    expect(settingsRes.body.ai.showAiBadgeToBuyers).toBe(true);

    const ksRes = await request(app)
      .post('/api/admin/ai/kill-switch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: false, reason: 'Provider incident' })
      .expect(200);

    expect(ksRes.body.ai.enabled).toBe(false);
    expect(ksRes.body.ai.killSwitchReason).toBe('Provider incident');

    const logs = await AuditLog.find({ action: { $in: ['ai.settings_updated', 'ai.kill_switch'] } }).lean();
    expect(logs).toHaveLength(2);
  });

  it('controls buyer-facing AI disclosure badge via PlatformSettings.ai.showAiBadgeToBuyers', async () => {
    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Vintage Camera',
      description: 'Clean body',
      category: 'Cameras',
      startPrice: 100,
      currentPrice: 100,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 86400000),
      status: 'live',
      aiAssist: { accepted: true, provider: 'mock', model: 'mock-v1', promptVersion: 'listing.v1' },
    });

    await PlatformSettings.create({ key: 'global', ai: { showAiBadgeToBuyers: false } });
    const hiddenRes = await request(app).get(`/api/auctions/${auction._id}`).expect(200);
    expect(hiddenRes.body.showAiBadgeToBuyers).toBe(false);
    expect(hiddenRes.body.auction.aiAssist).toBeUndefined();

    await PlatformSettings.updateOne({ key: 'global' }, { $set: { 'ai.showAiBadgeToBuyers': true } });
    const shownRes = await request(app).get(`/api/auctions/${auction._id}`).expect(200);
    expect(shownRes.body.showAiBadgeToBuyers).toBe(true);
    expect(shownRes.body.auction.aiAssist.accepted).toBe(true);
  });

  it('persists seller AI preferences and cleans up AIJob records older than 30 days', async () => {
    const patchRes = await request(app)
      .patch('/api/me/settings/seller')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        aiAssistDefault: false,
        aiDefaultTone: 'friendly',
        aiDefaultLanguage: 'es',
      })
      .expect(200);

    expect(patchRes.body.settings.seller.aiAssistDefault).toBe(false);
    expect(patchRes.body.settings.seller.aiDefaultTone).toBe('friendly');
    expect(patchRes.body.settings.seller.aiDefaultLanguage).toBe('es');

    const oldDate = new Date(Date.now() - 35 * 86400000);
    const oldJob = await AIJob.create({ userId: seller._id, status: 'succeeded' });
    await AIJob.collection.updateOne({ _id: oldJob._id }, { $set: { createdAt: oldDate } });
    const recentJob = await AIJob.create({ userId: seller._id, status: 'succeeded' });

    const cleanup = await cleanupExpiredAiJobs({ retentionDays: 30 });
    expect(cleanup.deletedCount).toBe(1);
    expect(await AIJob.findById(oldJob._id)).toBeNull();
    expect(await AIJob.findById(recentJob._id)).toBeTruthy();
  });
});
