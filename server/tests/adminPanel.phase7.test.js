const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const AuditLog = require('../src/models/AuditLog');
const { sanitizeCsvCell } = require('../src/controllers/adminExports.controller');

async function registerUser({ email, role = 'user', accountType = 'buyer', name }) {
  const res = await request(app).post('/api/auth/register').send({
    name: name || `User ${email.split('@')[0]}`,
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

describe('Admin Panel Phase 7: System Health, Consistency, Audit & CSV Exports', () => {
  it('detects overdue live auctions in consistency checks and fixes them with audit', async () => {
    const admin = await registerUser({ email: 'sys7-admin@example.com', role: 'admin' });
    const seller = await registerUser({ email: 'sys7-sel@example.com', accountType: 'seller' });

    const overdue = await Auction.create({
      title: 'Overdue Item',
      description: 'Desc',
      category: 'Other',
      sellerId: seller.user._id,
      startPrice: 100,
      currentPrice: 100,
      minIncrement: 5,
      status: 'live',
      startsAt: new Date(Date.now() - 7200_000),
      endsAt: new Date(Date.now() - 60_000),
    });

    const healthRes = await request(app)
      .get('/api/admin/system/health')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(healthRes.body.mongoState).toBe('connected');

    const checkRes = await request(app)
      .post('/api/admin/system/consistency')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(checkRes.body.findings.overdueLiveAuctions.length).toBe(1);

    await request(app)
      .post('/api/admin/system/consistency/fix')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        type: 'overdue_live',
        targetId: overdue._id,
        reason: 'Close overdue auction',
        currentPassword: 'Password123!',
      })
      .expect(200);

    const fixed = await Auction.findById(overdue._id).lean();
    expect(fixed.status).toBe('ended');
  });

  it('scopes /api/admin/audit to own actions for moderators and all for admins', async () => {
    const mod = await registerUser({ email: 'aud7-mod@example.com', role: 'moderator' });
    const admin = await registerUser({ email: 'aud7-admin@example.com', role: 'admin' });

    await AuditLog.create([
      {
        actorId: mod.user._id,
        actorRole: 'moderator',
        action: 'report.dismiss',
        targetType: 'Report',
        targetId: '1',
        reason: 'Mod action',
      },
      {
        actorId: admin.user._id,
        actorRole: 'admin',
        action: 'user.banned',
        targetType: 'User',
        targetId: '2',
        reason: 'Admin action',
      },
    ]);

    const modRes = await request(app)
      .get('/api/admin/audit')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(200);
    expect(modRes.body.items).toHaveLength(1);
    expect(modRes.body.items[0].action).toBe('report.dismiss');

    const adminRes = await request(app)
      .get('/api/admin/audit?q=Admin')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(adminRes.body.items).toHaveLength(1);
    expect(adminRes.body.items[0].action).toBe('user.banned');
  });

  it('neutralizes CSV formula injection, enforces re-auth for PII exports, and downloads with signed token', async () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+123')).toBe("'+123");
    expect(sanitizeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");

    const admin = await registerUser({ email: 'exp7-admin@example.com', role: 'admin' });
    await registerUser({ email: 'formula@example.com', name: '=HYPERLINK("http://evil")' });

    // Missing reauth on users export -> 403
    await request(app)
      .post('/api/admin/exports')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ type: 'users' })
      .expect(403);

    const expRes = await request(app)
      .post('/api/admin/exports')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ type: 'users', currentPassword: 'Password123!' })
      .expect(201);

    const dlRes = await request(app)
      .get(`/api/admin/exports/${expRes.body.job._id}/download?token=${expRes.body.downloadToken}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    expect(dlRes.text).toContain("'=HYPERLINK");
  });
});
