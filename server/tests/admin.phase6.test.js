const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');

async function createAdmin() {
  const reg = await request(app).post('/api/auth/register').send({
    name: 'Super Admin',
    email: 'superadmin-p6@example.com',
    password: 'password123',
  });
  await User.findByIdAndUpdate(reg.body.user._id, {
    role: 'admin',
    emailVerified: true,
  });
  return { user: reg.body.user, token: reg.body.accessToken };
}

describe('Phase 6: Admin Staff Management, Roles, Audit Log & Stats', () => {
  it('invites staff, assigns roles with tokenVersion increment, and exposes audit log & stats', async () => {
    const admin = await createAdmin();

    // Invite new moderator
    const invRes = await request(app)
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: 'newmod@example.com', name: 'New Mod', role: 'moderator' });

    expect(invRes.status).toBe(201);
    expect(invRes.body.user.role).toBe('moderator');

    // List staff
    const staffRes = await request(app)
      .get('/api/admin/staff')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(staffRes.status).toBe(200);
    expect(staffRes.body.items.length).toBe(2);

    // Promote/demote role
    const modId = invRes.body.user._id;
    const roleRes = await request(app)
      .patch(`/api/admin/users/${modId}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'user' });
    expect(roleRes.status).toBe(200);
    expect(roleRes.body.user.role).toBe('user');
    expect(roleRes.body.user.tokenVersion).toBe(1);

    // Admin cannot demote themselves
    const selfDemote = await request(app)
      .patch(`/api/admin/users/${admin.user._id}/role`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'user' });
    expect(selfDemote.status).toBe(400);
    expect(selfDemote.body.error.code).toBe('SELF_ROLE_FORBIDDEN');

    // Audit log
    const auditRes = await request(app)
      .get('/api/admin/audit-log')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.items.length).toBeGreaterThanOrEqual(2);

    // Stats
    const statsRes = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.totalUsers).toBe(2);
  });
});
