const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Bid = require('../src/models/Bid');

async function registerUser(name, email) {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'password123',
    accountType: 'seller',
  });
  await User.findByIdAndUpdate(res.body.user._id, {
    emailVerified: true,
    emailVerifiedAt: new Date(),
    sellerStatus: 'approved',
  });
  return { user: res.body.user, token: res.body.accessToken };
}

function futureISO(offsetMs) {
  return new Date(Date.now() + offsetMs).toISOString();
}

describe('Auctions, Watchlist & Uploads API', () => {
  describe('Auction CRUD & Permissions', () => {
    it('creates a live auction, hides reservePrice, and exposes reserveMet', async () => {
      const { token } = await registerUser('Seller One', 'seller1@example.com');

      const res = await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Vintage Leica M6 Camera',
          description: 'Clean 35mm rangefinder camera in great condition.',
          category: 'Electronics',
          images: ['https://example.com/leica.jpg'],
          startPrice: 100,
          minIncrement: 10,
          reservePrice: 500,
          startsAt: futureISO(-60 * 1000),
          endsAt: futureISO(60 * 60 * 1000),
        });

      expect(res.status).toBe(201);
      expect(res.body.auction.status).toBe('live');
      expect(res.body.auction.currentPrice).toBe(100);
      expect(res.body.auction.reservePrice).toBeUndefined();
      expect(res.body.auction.reserveMet).toBe(false);
    });

    it('allows owner to edit a scheduled auction before it starts, but rejects non-owner or live auction', async () => {
      const seller = await registerUser('Seller', 'seller2@example.com');
      const other = await registerUser('Other', 'other2@example.com');

      const createRes = await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${seller.token}`)
        .send({
          title: 'Scheduled Watch',
          description: 'Automatic mechanical wristwatch.',
          category: 'Watches',
          startPrice: 200,
          startsAt: futureISO(60 * 60 * 1000),
          endsAt: futureISO(2 * 60 * 60 * 1000),
        });

      const auctionId = createRes.body.auction._id;

      // Non-owner rejected
      const forbiddenRes = await request(app)
        .patch(`/api/auctions/${auctionId}`)
        .set('Authorization', `Bearer ${other.token}`)
        .send({ title: 'Hacked Title' });
      expect(forbiddenRes.status).toBe(403);

      // Owner allowed
      const editRes = await request(app)
        .patch(`/api/auctions/${auctionId}`)
        .set('Authorization', `Bearer ${seller.token}`)
        .send({ title: 'Updated Scheduled Watch', startPrice: 250 });
      expect(editRes.status).toBe(200);
      expect(editRes.body.auction.title).toBe('Updated Scheduled Watch');
      expect(editRes.body.auction.currentPrice).toBe(250);

      // Move to live and verify edit is rejected
      await Auction.findByIdAndUpdate(auctionId, {
        status: 'live',
        startsAt: new Date(Date.now() - 1000),
      });

      const afterStartRes = await request(app)
        .patch(`/api/auctions/${auctionId}`)
        .set('Authorization', `Bearer ${seller.token}`)
        .send({ title: 'Too Late' });
      expect(afterStartRes.status).toBe(409);
      expect(afterStartRes.body.error.code).toBe('AUCTION_STARTED');
    });

    it('cancels auction with 0 bids, but rejects cancel when bidCount > 0', async () => {
      const seller = await registerUser('Seller', 'seller3@example.com');

      const createRes = await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${seller.token}`)
        .send({
          title: 'Cancelable Item',
          description: 'Item to test cancellation rules.',
          category: 'Collectibles',
          startPrice: 50,
          startsAt: futureISO(-1000),
          endsAt: futureISO(60 * 60 * 1000),
        });

      const auctionId = createRes.body.auction._id;

      // Simulate bidCount > 0
      await Auction.findByIdAndUpdate(auctionId, { bidCount: 1 });
      const failCancel = await request(app)
        .delete(`/api/auctions/${auctionId}`)
        .set('Authorization', `Bearer ${seller.token}`);
      expect(failCancel.status).toBe(409);
      expect(failCancel.body.error.code).toBe('AUCTION_HAS_BIDS');

      // Reset bidCount to 0 and cancel
      await Auction.findByIdAndUpdate(auctionId, { bidCount: 0 });
      const okCancel = await request(app)
        .delete(`/api/auctions/${auctionId}`)
        .set('Authorization', `Bearer ${seller.token}`);
      expect(okCancel.status).toBe(200);
      expect(okCancel.body.auction.status).toBe('cancelled');
    });
  });

  describe('Listing, Filtering, Pagination & Detail Masking', () => {
    it('filters by status, category, q, sorts, and paginates', async () => {
      const { token } = await registerUser('Seller', 'seller4@example.com');

      await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Apple MacBook Pro M3',
          description: 'Laptop in mint condition.',
          category: 'Electronics',
          startPrice: 1200,
          startsAt: futureISO(-1000),
          endsAt: futureISO(3600 * 1000),
        });

      await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Herman Miller Aeron Chair',
          description: 'Ergonomic office chair.',
          category: 'Furniture',
          startPrice: 400,
          startsAt: futureISO(-1000),
          endsAt: futureISO(1800 * 1000),
        });

      await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Sony Alpha A7 IV',
          description: 'Mirrorless full-frame camera.',
          category: 'Electronics',
          startPrice: 1800,
          startsAt: futureISO(3600 * 1000),
          endsAt: futureISO(7200 * 1000),
        });

      const electronicsLive = await request(app).get(
        '/api/auctions?status=live&category=Electronics'
      );
      expect(electronicsLive.status).toBe(200);
      expect(electronicsLive.body.total).toBe(1);
      expect(electronicsLive.body.items[0].title).toBe('Apple MacBook Pro M3');

      const searchRes = await request(app).get('/api/auctions?q=aeron');
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.total).toBe(1);
      expect(searchRes.body.items[0].title).toBe('Herman Miller Aeron Chair');

      const sortedDesc = await request(app).get('/api/auctions?sort=priceDesc&page=1&limit=2');
      expect(sortedDesc.status).toBe(200);
      expect(sortedDesc.body.total).toBe(3);
      expect(sortedDesc.body.items).toHaveLength(2);
      expect(sortedDesc.body.items[0].currentPrice).toBe(1800);
      expect(sortedDesc.body.items[1].currentPrice).toBe(1200);
    });

    it('masks bidder names on GET /api/auctions/:id', async () => {
      const seller = await registerUser('Seller', 'seller5@example.com');
      const bidder = await registerUser('Dhiraj Sharma', 'bidder5@example.com');

      const createRes = await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${seller.token}`)
        .send({
          title: 'Masked Bid Test',
          description: 'Testing masked bidder names.',
          category: 'Art',
          startPrice: 50,
          startsAt: futureISO(-1000),
          endsAt: futureISO(3600 * 1000),
        });

      const auctionId = createRes.body.auction._id;
      await Bid.create({
        auctionId,
        bidderId: bidder.user._id,
        amount: 60,
      });

      const detailRes = await request(app).get(`/api/auctions/${auctionId}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.serverTime).toBeDefined();
      expect(detailRes.body.bids).toHaveLength(1);
      expect(detailRes.body.bids[0].bidderName).toBe('Dh****a');
    });
  });

  describe('Watchlist & Upload Signing', () => {
    it('adds, lists, and removes auctions from watchlist', async () => {
      const seller = await registerUser('Seller', 'seller6@example.com');
      const buyer = await registerUser('Buyer', 'buyer6@example.com');

      const createRes = await request(app)
        .post('/api/auctions')
        .set('Authorization', `Bearer ${seller.token}`)
        .send({
          title: 'Watchlisted Item',
          description: 'Item for watchlist testing.',
          category: 'Books',
          startPrice: 25,
          startsAt: futureISO(-1000),
          endsAt: futureISO(3600 * 1000),
        });

      const auctionId = createRes.body.auction._id;

      const addRes = await request(app)
        .post(`/api/watchlist/${auctionId}`)
        .set('Authorization', `Bearer ${buyer.token}`);
      expect(addRes.status).toBe(201);
      expect(addRes.body.watchlisted).toBe(true);

      // Idempotent duplicate add
      const dupRes = await request(app)
        .post(`/api/watchlist/${auctionId}`)
        .set('Authorization', `Bearer ${buyer.token}`);
      expect(dupRes.status).toBe(201);

      const listRes = await request(app)
        .get('/api/watchlist')
        .set('Authorization', `Bearer ${buyer.token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.total).toBe(1);
      expect(listRes.body.items[0]._id).toBe(auctionId);

      const delRes = await request(app)
        .delete(`/api/watchlist/${auctionId}`)
        .set('Authorization', `Bearer ${buyer.token}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.watchlisted).toBe(false);

      const listAfter = await request(app)
        .get('/api/watchlist')
        .set('Authorization', `Bearer ${buyer.token}`);
      expect(listAfter.body.total).toBe(0);
    });

    it('returns 503 for upload signing when Cloudinary is not configured', async () => {
      const { token } = await registerUser('User', 'user7@example.com');
      const res = await request(app)
        .post('/api/uploads/sign')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('CLOUDINARY_NOT_CONFIGURED');
    });
  });
});
