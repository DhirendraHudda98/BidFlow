const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const SellerApplication = require('../src/models/SellerApplication');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const { deletePrivateDocument } = require('../src/services/document.service');

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

async function createStaffUser(name, email, role = 'moderator') {
  const reg = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'password123',
  });
  await User.findByIdAndUpdate(reg.body.user._id, { role, emailVerified: true });
  return { user: reg.body.user, token: reg.body.accessToken };
}

async function createPendingApplication(email = 'applicant-s4@example.com') {
  const reg = await request(app).post('/api/auth/register').send({
    name: 'Applicant User',
    email,
    password: 'password123',
    accountType: 'seller',
  });
  await User.findByIdAndUpdate(reg.body.user._id, { emailVerified: true });

  await request(app)
    .put('/api/me/seller-profile')
    .set('Authorization', `Bearer ${reg.body.accessToken}`)
    .send({
      displayName: 'Applicant Shop',
      phone: '+1-555-0199',
      country: 'US',
      businessType: 'individual',
    });

  await request(app)
    .post('/api/me/seller-application/documents')
    .set('Authorization', `Bearer ${reg.body.accessToken}`)
    .field('type', 'id_front')
    .attach('file', VALID_PNG, 'id.png');

  const sub = await request(app)
    .post('/api/me/seller-application')
    .set('Authorization', `Bearer ${reg.body.accessToken}`)
    .send({});

  return {
    applicant: reg.body.user,
    token: reg.body.accessToken,
    application: sub.body.application,
  };
}

describe('Phase 4: Staff Review Queue, Optimistic Locking & Document Audit', () => {
  it('blocks non-staff from /api/staff routes', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Regular',
      email: 'reg-staff@example.com',
      password: 'password123',
    });
    const res = await request(app)
      .get('/api/staff/applications')
      .set('Authorization', `Bearer ${reg.body.accessToken}`);
    expect(res.status).toBe(403);
  });

  it('prevents conflict of interest and supports claiming & internal notes', async () => {
    const mod = await createStaffUser('Mod One', 'mod1@example.com', 'moderator');
    const { application } = await createPendingApplication('app-claim@example.com');

    // Mod claims application
    const claimRes = await request(app)
      .post(`/api/staff/applications/${application._id}/claim`)
      .set('Authorization', `Bearer ${mod.token}`);
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.application.assignedTo._id).toBe(mod.user._id);

    // Add internal note
    const noteRes = await request(app)
      .post(`/api/staff/applications/${application._id}/notes`)
      .set('Authorization', `Bearer ${mod.token}`)
      .send({ note: 'ID looks clear, verifying address.' });
    expect(noteRes.status).toBe(201);
    expect(noteRes.body.application.internalNotes).toHaveLength(1);

    // Self-review conflict of interest
    await User.findByIdAndUpdate(mod.user._id, {
      accountType: 'seller',
      sellerStatus: 'unverified',
    });
    const selfApp = await SellerApplication.create({
      userId: mod.user._id,
      status: 'pending',
      attemptNumber: 1,
    });
    const coiRes = await request(app)
      .post(`/api/staff/applications/${selfApp._id}/claim`)
      .set('Authorization', `Bearer ${mod.token}`);
    expect(coiRes.status).toBe(403);
    expect(coiRes.body.error.code).toBe('CONFLICT_OF_INTEREST');

    const stored = await SellerApplication.findById(application._id);
    for (const d of stored.documents) deletePrivateDocument(d.storageKey);
  });

  it('allows only one of two simultaneous staff decisions (optimistic locking)', async () => {
    const mod1 = await createStaffUser('Mod A', 'moda@example.com', 'moderator');
    const mod2 = await createStaffUser('Mod B', 'modb@example.com', 'moderator');
    const { applicant, application } = await createPendingApplication('race-app@example.com');

    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/staff/applications/${application._id}/decision`)
        .set('Authorization', `Bearer ${mod1.token}`)
        .send({ decision: 'approved', version: application.version }),
      request(app)
        .post(`/api/staff/applications/${application._id}/decision`)
        .set('Authorization', `Bearer ${mod2.token}`)
        .send({ decision: 'rejected', reason: 'Blurry photo', version: application.version }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const rejected = r1.status === 409 ? r1 : r2;
    expect(rejected.body.error.code).toBe('ALREADY_DECIDED');

    const notifs = await Notification.find({ userId: applicant._id });
    expect(notifs.length).toBeGreaterThanOrEqual(2);

    const stored = await SellerApplication.findById(application._id);
    for (const d of stored.documents) deletePrivateDocument(d.storageKey);
  });

  it('audits document views and enforces signed URL verification', async () => {
    const mod = await createStaffUser('Mod Doc', 'moddoc@example.com', 'moderator');
    const { application } = await createPendingApplication('doc-audit@example.com');
    const docId = application.documents[0]._id;

    const signRes = await request(app)
      .get(`/api/staff/documents/${docId}/signed-url`)
      .set('Authorization', `Bearer ${mod.token}`);
    expect(signRes.status).toBe(200);
    expect(signRes.body.expiresIn).toBe(60);

    const audit = await AuditLog.findOne({
      actorId: mod.user._id,
      action: 'document.viewed',
      targetId: docId.toString(),
    });
    expect(audit).not.toBeNull();

    // Valid signed stream works
    const streamOk = await request(app).get(signRes.body.url);
    expect(streamOk.status).toBe(200);
    expect(streamOk.headers['content-type']).toMatch(/image\/png/);

    // Tampered signature rejected
    const streamBad = await request(app).get(`${signRes.body.url}tampered`);
    expect(streamBad.status).toBe(401);

    const stored = await SellerApplication.findById(application._id);
    for (const d of stored.documents) deletePrivateDocument(d.storageKey);
  });
});
