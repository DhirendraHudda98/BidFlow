const request = require('supertest');
const bcrypt = require('bcrypt');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const { can } = require('../src/auth/permissions');
const { runMigration } = require('../src/scripts/migrateUsersAndAuctions');

describe('Permission Matrix, Token Versioning & Migration', () => {
  describe('can() permission matrix', () => {
    const baseUser = {
      _id: 'user-1',
      role: 'user',
      accountType: 'buyer',
      sellerStatus: null,
      emailVerified: true,
      accountStatus: 'active',
    };

    it.each([
      // [label, userOverrides, permission, resource, expected]
      ['anonymous can view auctions', null, 'auction:view', undefined, true],
      ['anonymous cannot bid', null, 'bid:place', undefined, false],
      ['unverified buyer cannot bid', { emailVerified: false }, 'bid:place', undefined, false],
      ['verified buyer can bid on others', {}, 'bid:place', { sellerId: 'other-1' }, true],
      ['seller cannot bid on own auction', { accountType: 'seller', sellerStatus: 'approved' }, 'bid:place', { sellerId: 'user-1' }, false],
      ['seller can bid on another seller auction', { accountType: 'seller', sellerStatus: 'approved' }, 'bid:place', { sellerId: 'other-1' }, true],
      ['banned user cannot bid', { accountStatus: 'banned' }, 'bid:place', { sellerId: 'other-1' }, false],
      ['buyer cannot draft listing', {}, 'listing:draft', undefined, false],
      ['unverified seller can draft listing', { accountType: 'seller', sellerStatus: 'unverified' }, 'listing:draft', undefined, true],
      ['suspended seller cannot draft listing', { accountType: 'seller', sellerStatus: 'suspended' }, 'listing:draft', undefined, false],
      ['unverified seller cannot publish', { accountType: 'seller', sellerStatus: 'unverified' }, 'listing:publish', undefined, false],
      ['pending seller cannot publish', { accountType: 'seller', sellerStatus: 'pending' }, 'listing:publish', undefined, false],
      ['approved unverified-email seller cannot publish', { accountType: 'seller', sellerStatus: 'approved', emailVerified: false }, 'listing:publish', undefined, false],
      ['approved verified seller can publish', { accountType: 'seller', sellerStatus: 'approved' }, 'listing:publish', undefined, true],
      ['unverified seller with verified email can apply', { accountType: 'seller', sellerStatus: 'unverified' }, 'seller:apply', undefined, true],
      ['rejected seller in cooldown cannot apply', { accountType: 'seller', sellerStatus: 'rejected', sellerCooldownUntil: new Date(Date.now() + 86400_000) }, 'seller:apply', undefined, false],
      ['rejected seller past cooldown can apply', { accountType: 'seller', sellerStatus: 'rejected', sellerCooldownUntil: new Date(Date.now() - 1000) }, 'seller:apply', undefined, true],
      ['regular user cannot review sellers', {}, 'seller:review', undefined, false],
      ['moderator can review sellers', { role: 'moderator' }, 'seller:review', undefined, true],
      ['moderator can temp-suspend up to 7 days', { role: 'moderator' }, 'seller:suspend', { days: 7 }, true],
      ['moderator cannot permanent-suspend', { role: 'moderator' }, 'seller:suspend', { permanent: true }, false],
      ['moderator cannot revoke seller', { role: 'moderator' }, 'seller:revoke', undefined, false],
      ['admin can revoke seller', { role: 'admin' }, 'seller:revoke', undefined, true],
      ['moderator can moderate listing', { role: 'moderator' }, 'listing:moderate', undefined, true],
      ['moderator cannot ban user', { role: 'moderator' }, 'user:ban', undefined, false],
      ['admin can ban user', { role: 'admin' }, 'user:ban', undefined, true],
      ['admin can assign role', { role: 'admin' }, 'role:assign', undefined, true],
      ['admin can view all audit logs', { role: 'admin' }, 'audit:viewAll', undefined, true],
    ])('%s', (_label, overrides, permission, resource, expected) => {
      const user = overrides === null ? null : { ...baseUser, ...overrides };
      expect(can(user, permission, resource)).toBe(expected);
    });
  });

  describe('Token versioning & banned user enforcement', () => {
    it('invalidates existing JWT when tokenVersion is incremented or user is banned', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        name: 'Session User',
        email: 'session@example.com',
        password: 'password123',
      });

      const token = reg.body.accessToken;
      const userId = reg.body.user._id;

      const meOk = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meOk.status).toBe(200);
      expect(meOk.body.permissions).toBeDefined();
      expect(meOk.body.permissions['watchlist:manage']).toBe(true);

      // Increment tokenVersion -> old JWT rejected
      await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
      const meRevoked = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meRevoked.status).toBe(401);
      expect(meRevoked.body.error.code).toBe('TOKEN_REVOKED');

      // Re-login then ban -> token rejected & login rejected
      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'session@example.com',
        password: 'password123',
      });
      expect(loginRes.status).toBe(200);

      await User.findByIdAndUpdate(userId, { accountStatus: 'banned' });
      const meBanned = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`);
      expect(meBanned.status).toBe(401);
      expect(meBanned.body.error.code).toBe('ACCOUNT_BANNED');

      const loginBanned = await request(app).post('/api/auth/login').send({
        email: 'session@example.com',
        password: 'password123',
      });
      expect(loginBanned.status).toBe(401);
      expect(loginBanned.body.error.code).toBe('ACCOUNT_BANNED');
    });
  });

  describe('Idempotent migration script', () => {
    it('supports dry-run and upgrades legacy sellers idempotently', async () => {
      const passwordHash = await bcrypt.hash('password123', 4);
      const seller = await User.create({
        name: 'Legacy Seller',
        email: 'legacy-seller@example.com',
        passwordHash,
      });
      const buyer = await User.create({
        name: 'Legacy Buyer',
        email: 'legacy-buyer@example.com',
        passwordHash,
      });

      await Auction.collection.insertOne({
        sellerId: seller._id,
        title: 'Legacy Auction',
        description: 'Existing auction before migration',
        category: 'Other',
        startPrice: 100,
        currentPrice: 100,
        startsAt: new Date(Date.now() - 1000),
        endsAt: new Date(Date.now() + 3600_000),
        status: 'live',
      });

      const dryReport = await runMigration({ dryRun: true });
      expect(dryReport.sellersUpgraded).toBe(1);
      expect(dryReport.auctionsUpdated).toBe(1);

      const sellerBefore = await User.findById(seller._id);
      expect(sellerBefore.accountType).toBe('buyer');

      const realReport = await runMigration({ dryRun: false });
      expect(realReport.sellersUpgraded).toBe(1);
      expect(realReport.auctionsUpdated).toBe(1);

      const sellerAfter = await User.findById(seller._id);
      expect(sellerAfter.accountType).toBe('seller');
      expect(sellerAfter.sellerStatus).toBe('approved');
      expect(sellerAfter.legacyApproved).toBe(true);
      expect(sellerAfter.emailVerified).toBe(true);

      const buyerAfter = await User.findById(buyer._id);
      expect(buyerAfter.accountType).toBe('buyer');
      expect(buyerAfter.sellerStatus).toBeNull();

      // Second run is idempotent
      const secondRun = await runMigration({ dryRun: false });
      expect(secondRun.sellersUpgraded).toBe(0);
      expect(secondRun.auctionsUpdated).toBe(0);
    });
  });
});
