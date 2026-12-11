const request = require('supertest');
const { generateSync } = require('../src/utils/totp');

jest.mock('../src/services/notify.service', () => {
  const actual = jest.requireActual('../src/services/notify.service');
  return {
    ...actual,
    sendEmail: jest.fn(async () => true),
    sendVerificationEmail: jest.fn(async () => true),
    sendSecurityEmail: jest.fn(async () => true),
    sendEmailChangeConfirmEmail: jest.fn(async () => true),
    sendEmailChangeNoticeEmail: jest.fn(async () => true),
  };
});

const app = require('../src/app');
const User = require('../src/models/User');
const Session = require('../src/models/Session');
const AuditLog = require('../src/models/AuditLog');
const PlatformSettings = require('../src/models/PlatformSettings');
const notifyService = require('../src/services/notify.service');

beforeEach(() => {
  jest.clearAllMocks();
});

async function registerUser(email = 'alice@example.com', password = 'Password123!') {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Alice Tester', email, password, accountType: 'buyer' });
  return {
    user: res.body.user,
    token: res.body.accessToken,
    cookies: res.headers['set-cookie'],
  };
}

describe('Phase 2: Profile & Security Settings', () => {
  test('PATCH /api/me/profile updates profile fields and rejects unknown keys', async () => {
    const { token } = await registerUser();

    const badRes = await request(app)
      .patch('/api/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alice', role: 'admin' });
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .patch('/api/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alice Updated', bio: 'Collector of vintage cameras', location: 'Seattle, WA' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.user.name).toBe('Alice Updated');
    expect(okRes.body.user.bio).toBe('Collector of vintage cameras');
    expect(okRes.body.user.location).toBe('Seattle, WA');
  });

  test('POST /api/me/avatar validates magic bytes, strips EXIF, and serves image', async () => {
    const { token } = await registerUser();

    const fakeExe = Buffer.from('MZ\x90\x00ThisIsNotAnImage');
    const badRes = await request(app)
      .post('/api/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('avatar', fakeExe, 'evil.png');
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_FILE_TYPE');

    // Minimal valid JPEG with APP1 EXIF segment: FF D8 FF E1 00 08 'Exif' 00 00 FF D9
    const jpegWithExif = Buffer.from([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0xff, 0xd9,
    ]);
    const okRes = await request(app)
      .post('/api/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('avatar', jpegWithExif, 'avatar.jpg');
    expect(okRes.status).toBe(200);
    expect(okRes.body.avatarUrl).toMatch(/^\/api\/me\/avatars\/[a-f0-9-]+\.jpg$/);

    const getRes = await request(app).get(okRes.body.avatarUrl);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['content-type']).toBe('image/jpeg');
    expect(getRes.body.includes(Buffer.from('Exif'))).toBe(false);
  });

  test('POST /api/me/password rejects last 3 passwords, revokes other sessions, and logs AuditLog', async () => {
    const { user, token } = await registerUser('pwd@example.com', 'Password111!');

    // Create a second session via login
    const agent2 = request.agent(app);
    const login2 = await agent2
      .post('/api/auth/login')
      .send({ email: 'pwd@example.com', password: 'Password111!' });
    expect(login2.status).toBe(200);

    // Reject reusing current password
    const reuseCurr = await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password111!', newPassword: 'Password111!' });
    expect(reuseCurr.status).toBe(400);
    expect(reuseCurr.body.error.code).toBe('PASSWORD_REUSED');

    // Change password to #2, #3, #4
    await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password111!', newPassword: 'Password222!' })
      .expect(200);

    // Second session's refresh token must now be revoked
    const refresh2 = await agent2.post('/api/auth/refresh');
    expect(refresh2.status).toBe(401);

    await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password222!', newPassword: 'Password333!' })
      .expect(200);

    // Reusing Password111! (within last 3) must fail
    const reuseOld = await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password333!', newPassword: 'Password111!' });
    expect(reuseOld.status).toBe(400);
    expect(reuseOld.body.error.code).toBe('PASSWORD_REUSED');

    const logs = await AuditLog.find({ actorId: user._id, action: 'security.password_changed' });
    expect(logs.length).toBe(2);
  });

  test('Email change requires re-auth, supports confirm and old-email cancel', async () => {
    const { user, token } = await registerUser('old@example.com', 'Password123!');

    // Without reauth -> 403 REAUTH_REQUIRED
    const noReauth = await request(app)
      .post('/api/me/email/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ newEmail: 'new@example.com' });
    expect(noReauth.status).toBe(403);
    expect(noReauth.body.error.code).toBe('REAUTH_REQUIRED');

    // Reauth first
    await request(app)
      .post('/api/me/reauth')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'Password123!' })
      .expect(200);

    const reqRes = await request(app)
      .post('/api/me/email/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ newEmail: 'new@example.com' });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.pendingEmail).toBe('new@example.com');

    expect(notifyService.sendEmailChangeConfirmEmail).toHaveBeenCalledTimes(1);
    expect(notifyService.sendEmailChangeNoticeEmail).toHaveBeenCalledTimes(1);

    const confirmToken = notifyService.sendEmailChangeConfirmEmail.mock.calls[0][0].token;
    const confirmRes = await request(app)
      .post('/api/me/email/confirm')
      .set('Authorization', `Bearer ${token}`)
      .send({ token: confirmToken });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.user.email).toBe('new@example.com');

    // Now test old-email cancel flow
    await request(app)
      .post('/api/me/email/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ newEmail: 'hijack@example.com' })
      .expect(200);

    const cancelToken = notifyService.sendEmailChangeNoticeEmail.mock.calls[1][0].cancelToken;
    const cancelRes = await request(app)
      .post('/api/me/email/cancel')
      .send({ token: cancelToken });
    expect(cancelRes.status).toBe(200);

    const updated = await User.findById(user._id);
    expect(updated.email).toBe('new@example.com');
    expect(updated.pendingEmail).toBeNull();
    expect(updated.tokenVersion).toBe(1);

    const activeSessions = await Session.countDocuments({ userId: user._id, revokedAt: null });
    expect(activeSessions).toBe(0);
  });

  test('Sessions list, revoke single, and revoke-others work with refresh check', async () => {
    const { token } = await registerUser('sess@example.com', 'Password123!');
    const agent2 = request.agent(app);
    await agent2
      .post('/api/auth/login')
      .set('User-Agent', 'Mozilla/5.0 Chrome/120.0 Windows')
      .send({ email: 'sess@example.com', password: 'Password123!' })
      .expect(200);

    const listRes = await request(app)
      .get('/api/me/sessions')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.sessions.length).toBe(2);
    const other = listRes.body.sessions.find((s) => !s.isCurrent);
    expect(other).toBeTruthy();

    await request(app)
      .delete(`/api/me/sessions/${other.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const refreshRes = await agent2.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(401);
  });

  test('2FA setup, enable, backup codes, and staff2FA disable guard', async () => {
    const { user, token } = await registerUser('2fa@example.com', 'Password123!');

    // Setup requires reauth
    await request(app)
      .post('/api/me/2fa/setup')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(403);

    const setupRes = await request(app)
      .post('/api/me/2fa/setup')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'Password123!' })
      .expect(200);
    expect(setupRes.body.otpauthUrl).toContain('otpauth://totp/');
    expect(setupRes.body.manualKey).toBeTruthy();

    const code = generateSync({ secret: setupRes.body.manualKey });
    const enableRes = await request(app)
      .post('/api/me/2fa/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpCode: code })
      .expect(200);
    expect(enableRes.body.enabled).toBe(true);
    expect(enableRes.body.backupCodes).toHaveLength(10);

    // Ensure User.toJSON never leaks secrets
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meRes.body.user.totpEnabled).toBe(true);
    expect(meRes.body.user.totpSecretEnc).toBeUndefined();
    expect(meRes.body.user.backupCodeHashes).toBeUndefined();

    // Promote to admin and enable staff2FA policy -> disable must be blocked
    await User.updateOne({ _id: user._id }, { $set: { role: 'admin' } });
    await PlatformSettings.create({ key: 'global', featureFlags: { staff2FA: true } });

    const blockedDisable = await request(app)
      .post('/api/me/2fa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpCode: enableRes.body.backupCodes[0], currentPassword: 'Password123!' });
    expect(blockedDisable.status).toBe(403);
    expect(blockedDisable.body.error.code).toBe('STAFF_2FA_REQUIRED');

    // Turn off staff2FA policy -> disable with backup code succeeds
    await PlatformSettings.updateOne({ key: 'global' }, { $set: { 'featureFlags.staff2FA': false } });
    const okDisable = await request(app)
      .post('/api/me/2fa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpCode: enableRes.body.backupCodes[0], currentPassword: 'Password123!' });
    expect(okDisable.status).toBe(200);
    expect(okDisable.body.enabled).toBe(false);
  });
});
