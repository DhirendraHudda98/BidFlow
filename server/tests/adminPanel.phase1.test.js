const http = require('http');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const app = require('../src/app');
const { initSocketIO } = require('../src/sockets');
const User = require('../src/models/User');
const Session = require('../src/models/Session');
const ApprovalRequest = require('../src/models/ApprovalRequest');
const { recordAudit } = require('../src/utils/audit');
const { can } = require('../src/auth/permissions');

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
  const loginRes = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: loginRes.body.user, token: loginRes.body.accessToken };
}

describe('Admin Panel Phase 1: Foundation, Security, Four-Eyes & Staff Socket', () => {
  it('enforces permission matrix and permissionGrants/permissionDenies overrides', async () => {
    const buyer = await registerUser({ email: 'buyer-p1@example.com' });
    const mod = await registerUser({ email: 'mod-p1@example.com', role: 'moderator' });
    const admin = await registerUser({ email: 'admin-p1@example.com', role: 'admin' });

    await request(app).get('/api/admin/me').set('Authorization', `Bearer ${buyer.token}`).expect(403);

    const modMe = await request(app)
      .get('/api/admin/me')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(200);
    expect(modMe.headers['x-request-id']).toBeTruthy();
    expect(modMe.body.permissions['admin:overview']).toBe(true);
    expect(modMe.body.permissions['staff:manage']).toBe(false);

    // Moderator blocked from admin-only routes
    await request(app)
      .get('/api/admin/staff')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(403);

    // Explicit deny overrides role default
    await User.findByIdAndUpdate(mod.user._id, { $set: { permissionDenies: ['auction:hide'] } });
    await request(app)
      .get('/api/admin/auctions')
      .set('Authorization', `Bearer ${mod.token}`)
      .expect(403);

    // Explicit grant overrides role default for staff
    const modFresh = await User.findByIdAndUpdate(
      mod.user._id,
      { $set: { permissionGrants: ['export:run'], permissionDenies: [] } },
      { new: true }
    );
    expect(can(modFresh, 'export:run')).toBe(true);

    const adminMe = await request(app)
      .get('/api/admin/me')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(adminMe.body.permissions['staff:manage']).toBe(true);
  });

  it('recordAudit redacts secrets and stores requestId', async () => {
    const admin = await registerUser({ email: 'audit-p1@example.com', role: 'admin' });
    const log = await recordAudit(
      {
        user: admin.user,
        id: 'req-trace-123',
        ip: '127.0.0.1',
        get: () => 'jest-agent',
      },
      {
        action: 'test.redaction',
        targetType: 'User',
        targetId: admin.user._id,
        after: { name: 'Safe', passwordHash: 'secret-hash', totpSecretEnc: 'enc-secret' },
        reason: 'Testing redaction',
      }
    );

    expect(log.requestId).toBe('req-trace-123');
    expect(log.after.name).toBe('Safe');
    expect(log.after.passwordHash).toBe('[REDACTED]');
    expect(log.after.totpSecretEnc).toBe('[REDACTED]');
  });

  it('enforces re-auth, reason, and four-eyes self-approval guard on ApprovalRequest', async () => {
    const admin1 = await registerUser({ email: 'a1-p1@example.com', role: 'admin' });
    const admin2 = await registerUser({ email: 'a2-p1@example.com', role: 'admin' });
    const target = await registerUser({ email: 't-p1@example.com' });

    // Missing reauth -> 403
    const noReauth = await request(app)
      .post('/api/admin/approvals')
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({
        action: 'user:ban',
        targetType: 'User',
        targetId: target.user._id,
        reason: 'Fraudulent activity',
      });
    expect(noReauth.status).toBe(403);
    expect(noReauth.body.error.code).toBe('REAUTH_REQUIRED');

    // Missing reason -> 400
    const noReason = await request(app)
      .post('/api/admin/approvals')
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({
        action: 'user:ban',
        targetType: 'User',
        targetId: target.user._id,
        currentPassword: 'Password123!',
      });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');

    // Valid creation
    const createRes = await request(app)
      .post('/api/admin/approvals')
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({
        action: 'user:ban',
        targetType: 'User',
        targetId: target.user._id,
        reason: 'Confirmed shill ring',
        currentPassword: 'Password123!',
      })
      .expect(201);

    const approvalId = createRes.body.approval._id;

    // Requester cannot approve own request
    const selfApprove = await request(app)
      .post(`/api/admin/approvals/${approvalId}/decide`)
      .set('Authorization', `Bearer ${admin1.token}`)
      .send({ decision: 'approve', currentPassword: 'Password123!' });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.error.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Second admin approves
    const okApprove = await request(app)
      .post(`/api/admin/approvals/${approvalId}/decide`)
      .set('Authorization', `Bearer ${admin2.token}`)
      .send({ decision: 'approve', currentPassword: 'Password123!' })
      .expect(200);
    expect(okApprove.body.approval.status).toBe('approved');

    // Expired request check
    const expired = await ApprovalRequest.create({
      action: 'user:ban',
      targetType: 'User',
      targetId: target.user._id,
      reason: 'Old request',
      requestedBy: admin1.user._id,
      expiresAt: new Date(Date.now() - 1000),
    });
    const expRes = await request(app)
      .post(`/api/admin/approvals/${expired._id}/decide`)
      .set('Authorization', `Bearer ${admin2.token}`)
      .send({ decision: 'approve', currentPassword: 'Password123!' });
    expect(expRes.status).toBe(409);
    expect(expRes.body.error.code).toBe('APPROVAL_EXPIRED');
  });

  it('expires staff session after 30 minutes of idle time', async () => {
    const mod = await registerUser({ email: 'idle-mod@example.com', role: 'moderator' });

    await Session.updateMany(
      { userId: mod.user._id },
      { $set: { lastUsedAt: new Date(Date.now() - 31 * 60 * 1000) } }
    );

    const res = await request(app)
      .get('/api/admin/me')
      .set('Authorization', `Bearer ${mod.token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('STAFF_SESSION_EXPIRED');
  });

  it('authenticates /staff socket namespace and joins permission-scoped rooms', async () => {
    const buyer = await registerUser({ email: 'sock-buyer@example.com' });
    const mod = await registerUser({ email: 'sock-mod@example.com', role: 'moderator' });

    const server = http.createServer(app);
    initSocketIO(server, app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    try {
      // Buyer rejected
      await new Promise((resolve) => {
        const s = ioClient(`http://localhost:${port}/staff`, {
          auth: { token: buyer.token },
          transports: ['websocket'],
        });
        s.on('connect_error', (err) => {
          expect(err.message).toBe('FORBIDDEN');
          s.close();
          resolve();
        });
      });

      // Moderator joins queue rooms, not system
      await new Promise((resolve) => {
        const s = ioClient(`http://localhost:${port}/staff`, {
          auth: { token: mod.token },
          transports: ['websocket'],
        });
        s.on('staff:ready', ({ rooms }) => {
          expect(rooms).toContain('queue:applications');
          expect(rooms).toContain('queue:reports');
          expect(rooms).toContain('queue:risk');
          expect(rooms).not.toContain('system');
          s.close();
          resolve();
        });
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
