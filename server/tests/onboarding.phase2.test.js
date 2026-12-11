const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');

describe('Phase 2: Account Types, Email Verification & Mass-Assignment Protection', () => {
  it('registers buyer by default and seller with sellerStatus unverified', async () => {
    const buyerRes = await request(app).post('/api/auth/register').send({
      name: 'Buyer One',
      email: 'buyer1-p2@example.com',
      password: 'password123',
    });
    expect(buyerRes.status).toBe(201);
    expect(buyerRes.body.user.accountType).toBe('buyer');
    expect(buyerRes.body.user.sellerStatus).toBeNull();
    expect(buyerRes.body.user.emailVerified).toBe(false);

    const sellerRes = await request(app).post('/api/auth/register').send({
      name: 'Seller One',
      email: 'seller1-p2@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    expect(sellerRes.status).toBe(201);
    expect(sellerRes.body.user.accountType).toBe('seller');
    expect(sellerRes.body.user.sellerStatus).toBe('unverified');
    expect(sellerRes.body.permissions['listing:draft']).toBe(true);
    expect(sellerRes.body.permissions['listing:publish']).toBe(false);
  });

  it('rejects mass-assignment attempts on signup (role, sellerStatus, emailVerified)', async () => {
    const res1 = await request(app).post('/api/auth/register').send({
      name: 'Hacker',
      email: 'hacker@example.com',
      password: 'password123',
      role: 'admin',
    });
    expect(res1.status).toBe(400);
    expect(res1.body.error.code).toBe('VALIDATION_ERROR');

    const res2 = await request(app).post('/api/auth/register').send({
      name: 'Hacker 2',
      email: 'hacker2@example.com',
      password: 'password123',
      accountType: 'seller',
      sellerStatus: 'approved',
      emailVerified: true,
    });
    expect(res2.status).toBe(400);
    expect(res2.body.error.code).toBe('VALIDATION_ERROR');

    const exists = await User.exists({ email: 'hacker@example.com' });
    expect(exists).toBeNull();
  });

  it('verifies email with single-use token and enforces resend cooldown', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Verify User',
      email: 'verify-p2@example.com',
      password: 'password123',
      accountType: 'seller',
    });

    // Immediate resend hits 60s cooldown
    const resendCooldown = await request(app)
      .post('/api/auth/resend-verification')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(resendCooldown.status).toBe(429);
    expect(resendCooldown.body.error.code).toBe('VERIFICATION_COOLDOWN');

    // Clear last sent and test single-use verification token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await User.findByIdAndUpdate(reg.body.user._id, {
      emailVerifyTokenHash: hash,
      emailVerifyExpiresAt: new Date(Date.now() + 3600_000),
    });

    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: rawToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.user.emailVerified).toBe(true);
    expect(verifyRes.body.permissions['seller:apply']).toBe(true);

    // Reusing the same token fails
    const reuseRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: rawToken });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.error.code).toBe('INVALID_TOKEN');
  });

  it('upgrades buyer to seller via POST /api/me/become-seller and writes AuditLog', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Upgrade Buyer',
      email: 'upgrade-p2@example.com',
      password: 'password123',
      accountType: 'buyer',
    });

    const res = await request(app)
      .post('/api/me/become-seller')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.user.accountType).toBe('seller');
    expect(res.body.user.sellerStatus).toBe('unverified');

    const logs = await AuditLog.find({
      targetId: reg.body.user._id,
      action: 'account.become_seller',
    });
    expect(logs).toHaveLength(1);

    // Idempotent second call
    const second = await request(app)
      .post('/api/me/become-seller')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(second.status).toBe(200);
    expect(second.body.user.accountType).toBe('seller');
  });
});
