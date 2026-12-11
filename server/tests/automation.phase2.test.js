const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const ImportBatch = require('../src/models/ImportBatch');
const AuditLog = require('../src/models/AuditLog');
const { ensureDefaultTemplates } = require('../src/services/categoryTemplate.service');
const { resetMemoryQuota } = require('../src/automation/ingestion.service');
const { escapeCsvCell, parseCsvRecords } = require('../src/automation/importParser');

async function registerTierSeller(email, tier = 1) {
  const res = await request(app).post('/api/auth/register').send({
    name: `Seller ${email.split('@')[0]}`,
    email,
    password: 'Password123!',
    accountType: 'seller',
  });
  await User.findByIdAndUpdate(res.body.user._id, {
    $set: { emailVerified: true, sellerStatus: 'approved', automationTier: tier },
  });
  const login = await request(app).post('/api/auth/login').send({
    email,
    password: 'Password123!',
  });
  return { user: res.body.user, token: login.body.accessToken };
}

beforeEach(async () => {
  resetMemoryQuota();
  await ensureDefaultTemplates();
});

describe('Automation Phase 2 — Bulk Import, CSV Edge Cases & Rollback', () => {
  it('handles BOM, semicolons, quoted newlines, duplicate headers, and formula escaping', () => {
    const csvWithBom =
      '\uFEFFsku;title;description\n' +
      'SKU-1;"Vintage ""Leica""\nCamera";"Line 1\nLine 2 description"\n' +
      ';;\n';

    const parsed = parseCsvRecords(csvWithBom);
    expect(parsed.headers).toEqual(['sku', 'title', 'description']);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].title).toBe('Vintage "Leica"\nCamera');

    expect(() => parseCsvRecords('sku,SKU\n1,2')).toThrow(/Duplicate CSV header/i);
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+123')).toBe(`'+123`);
    expect(escapeCsvCell('-123')).toBe(`'-123`);
    expect(escapeCsvCell('@SUM(A1)')).toBe(`'@SUM(A1)`);
  });

  it('downloads category CSV templates, validates, fixes inline, processes, and rolls back', async () => {
    const { user, token } = await registerTierSeller('p2import@test.com', 1);

    const tplRes = await request(app)
      .get('/api/automation/templates/Cameras/csv')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(tplRes.headers['content-type']).toContain('text/csv');
    expect(tplRes.text).toContain('externalId,title,description,category');

    const csvPayload =
      'sku,title,description,category,start_price,images\n' +
      'SKU-100,Rangefinder Camera 35mm,Clean vintage rangefinder camera with 50mm lens.,Cameras,150,https://example.com/a.jpg\n' +
      '=SKU-BAD,Bad,Too short,Cameras,50,https://example.com/b.jpg\n';

    const upRes = await request(app)
      .post('/api/automation/imports')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(csvPayload, 'utf8'), 'items.csv')
      .expect(201);

    const batchId = upRes.body.batch._id;
    expect(upRes.body.batch.stats.total).toBe(2);
    expect(upRes.body.batch.stats.valid).toBe(1);
    expect(upRes.body.batch.stats.invalid).toBe(1);

    const errCsvRes = await request(app)
      .get(`/api/automation/imports/${batchId}/errors.csv`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(errCsvRes.text).toContain("'=SKU-BAD");

    const rowsRes = await request(app)
      .get(`/api/automation/imports/${batchId}/rows?status=invalid`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const badRowId = rowsRes.body.rows[0]._id;

    const patchRes = await request(app)
      .patch(`/api/automation/imports/${batchId}/rows/${badRowId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        raw: {
          sku: 'SKU-101',
          title: 'Fixed Camera Title',
          description: 'Clean vintage rangefinder camera body with sharp optics.',
        },
      })
      .expect(200);
    expect(patchRes.body.stats.valid).toBe(2);
    expect(patchRes.body.stats.invalid).toBe(0);

    const procRes = await request(app)
      .post(`/api/automation/imports/${batchId}/process`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(procRes.body.batch.status).toBe('completed');
    expect(procRes.body.batch.stats.created).toBe(2);
    expect(await Auction.countDocuments({ sellerId: user._id })).toBe(2);

    const rbRes = await request(app)
      .post(`/api/automation/imports/${batchId}/rollback`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(rbRes.body.rolledBackCount).toBe(2);
    expect(rbRes.body.batch.status).toBe('rolled_back');

    const logs = await AuditLog.find({ targetId: batchId }).lean();
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['automation.batch_completed', 'automation.batch_rolled_back'])
    );
  });

  it('rejects rollback after the configured rollback window expires', async () => {
    const { user, token } = await registerTierSeller('p2expired@test.com', 1);
    const batch = await ImportBatch.create({
      sellerId: user._id,
      createdBy: user._id,
      source: 'json',
      status: 'completed',
      completedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    });

    const res = await request(app)
      .post(`/api/automation/imports/${batch._id}/rollback`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(res.body.error.code).toBe('ROLLBACK_WINDOW_EXPIRED');
  });
});
