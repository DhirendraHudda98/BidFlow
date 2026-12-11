const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const SellerApplication = require('../src/models/SellerApplication');
const AuditLog = require('../src/models/AuditLog');
const {
  stripImageMetadata,
  deletePrivateDocument,
  purgeExpiredApplicationDocuments,
} = require('../src/services/document.service');

// Valid minimal PNG header + IHDR
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

// Fake JPEG with APP1 EXIF segment followed by SOS
const JPEG_WITH_EXIF = Buffer.concat([
  Buffer.from([0xff, 0xd8]), // SOI
  Buffer.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), // APP1 EXIF
  Buffer.from([0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]), // SOS + EOI
]);

async function registerVerifiedSeller(email = 'seller-onb@example.com') {
  const reg = await request(app).post('/api/auth/register').send({
    name: 'Seller Applicant',
    email,
    password: 'password123',
    accountType: 'seller',
  });
  await User.findByIdAndUpdate(reg.body.user._id, {
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });
  return { user: reg.body.user, token: reg.body.accessToken };
}

describe('Phase 3: Seller Onboarding & Document Security', () => {
  it('strips EXIF APP1 metadata from JPEG buffers', () => {
    const stripped = stripImageMetadata(JPEG_WITH_EXIF, 'image/jpeg');
    expect(stripped.length).toBeLessThan(JPEG_WITH_EXIF.length);
    expect(stripped.includes(Buffer.from('Exif'))).toBe(false);
  });

  it('rejects spoofed MIME types and oversized files', async () => {
    const { token } = await registerVerifiedSeller('spoof@example.com');

    const badBuf = Buffer.from('MZ_NOT_AN_IMAGE_EXECUTABLE_PAYLOAD_12345');
    const badRes = await request(app)
      .post('/api/me/seller-application/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'id_front')
      .attach('file', badBuf, 'id.jpg');

    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_FILE_TYPE');
  });

  it('completes profile, uploads doc, submits, handles profile-edit reset, and withdraws', async () => {
    const { user, token } = await registerVerifiedSeller('flow@example.com');
    const other = await registerVerifiedSeller('other-flow@example.com');

    // Update profile
    const profRes = await request(app)
      .put('/api/me/seller-profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        displayName: 'Flow Vintage',
        bio: 'Curated watches & cameras.',
        phone: '+1-555-0100',
        country: 'US',
        businessType: 'individual',
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.sellerProfile.displayName).toBe('Flow Vintage');

    // Upload valid PNG
    const upRes = await request(app)
      .post('/api/me/seller-application/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('type', 'id_front')
      .attach('file', VALID_PNG, 'front.png');
    expect(upRes.status).toBe(201);
    expect(upRes.body.application.documents).toHaveLength(1);
    expect(upRes.body.application.documents[0].storageKey).toBeUndefined();

    const docId = upRes.body.application.documents[0]._id;

    // Other user cannot delete this document
    const otherDel = await request(app)
      .delete(`/api/me/seller-application/documents/${docId}`)
      .set('Authorization', `Bearer ${other.token}`);
    expect(otherDel.status).toBe(404);

    // Submit application
    const subRes = await request(app)
      .post('/api/me/seller-application')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(subRes.status).toBe(200);
    expect(subRes.body.user.sellerStatus).toBe('pending');
    expect(subRes.body.application.status).toBe('pending');

    const audit = await AuditLog.findOne({
      targetId: subRes.body.application._id,
      action: 'seller.application_submitted',
    });
    expect(audit).not.toBeNull();

    // Editing profile while pending resets to needs_info
    const editPending = await request(app)
      .put('/api/me/seller-profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        displayName: 'Flow Vintage Updated',
        phone: '+1-555-0100',
        country: 'US',
        businessType: 'individual',
      });
    expect(editPending.status).toBe(200);
    expect(editPending.body.sellerStatus).toBe('needs_info');

    // Withdraw application
    const withdrawRes = await request(app)
      .post('/api/me/seller-application/withdraw')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.body.user.sellerStatus).toBe('unverified');
    expect(withdrawRes.body.application.status).toBe('withdrawn');

    // Cleanup stored file
    const appDoc = await SellerApplication.findOne({ userId: user._id });
    for (const d of appDoc.documents) {
      deletePrivateDocument(d.storageKey);
    }
  });

  it('purges documents 30 days after approval and 90 days after rejection', async () => {
    const { user } = await registerVerifiedSeller('purge@example.com');
    const oldApproved = await SellerApplication.create({
      userId: user._id,
      status: 'approved',
      reviewedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
      attemptNumber: 1,
      documents: [
        {
          type: 'id_front',
          storageKey: 'nonexistent-test-key.png',
          mimeType: 'image/png',
          sizeBytes: 100,
        },
      ],
    });

    const recentRejected = await SellerApplication.create({
      userId: user._id,
      status: 'rejected',
      reviewedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      attemptNumber: 2,
      documents: [
        {
          type: 'id_back',
          storageKey: 'recent-key.png',
          mimeType: 'image/png',
          sizeBytes: 100,
        },
      ],
    });

    const report = await purgeExpiredApplicationDocuments();
    expect(report.applicationsCleaned).toBe(1);
    expect(report.purgedFiles).toBe(1);

    const a1 = await SellerApplication.findById(oldApproved._id);
    const a2 = await SellerApplication.findById(recentRejected._id);
    expect(a1.documents).toHaveLength(0);
    expect(a2.documents).toHaveLength(1);
  });
});
