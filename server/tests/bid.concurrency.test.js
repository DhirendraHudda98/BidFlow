const http = require('http');
const request = require('supertest');
const bcrypt = require('bcrypt');
const { io: ioClient } = require('socket.io-client');
const app = require('../src/app');
const { initSocketIO } = require('../src/sockets');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Bid = require('../src/models/Bid');
const bidService = require('../src/services/bid.service');

async function createTestUser(name, email) {
  const passwordHash = await bcrypt.hash('password123', 4);
  return User.create({ name, email, passwordHash, role: 'user' });
}

async function createLiveAuction(sellerId, overrides = {}) {
  return Auction.create({
    sellerId,
    title: 'Concurrency Test Item',
    description: 'Testing atomic concurrency-safe bidding.',
    category: 'Electronics',
    startPrice: 100,
    minIncrement: 1,
    currentPrice: 100,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 3600_000),
    status: 'live',
    ...overrides,
  });
}

describe('Atomic Bidding & Concurrency', () => {
  it('handles 100 simultaneous placeBid calls safely with strictly increasing accepted bids', async () => {
    const seller = await createTestUser('Seller', 'seller-conc@example.com');
    const auction = await createLiveAuction(seller._id);

    const passwordHash = await bcrypt.hash('password123', 4);
    const users = await User.insertMany(
      Array.from({ length: 100 }, (_, i) => ({
        name: `Bidder ${i + 1}`,
        email: `bidder-${i + 1}@example.com`,
        passwordHash,
        role: 'user',
      }))
    );

    const results = await Promise.allSettled(
      users.map((user, i) =>
        bidService.placeBid({
          auctionId: auction._id.toString(),
          userId: user._id.toString(),
          amount: 101 + i,
          idempotencyKey: `conc-${i}-${Date.now()}`,
        })
      )
    );

    const accepted = results
      .filter((r) => r.status === 'fulfilled')
      .map((r) => r.value.bid.amount);

    const finalAuction = await Auction.findById(auction._id);
    const storedBids = await Bid.find({ auctionId: auction._id }).sort({ amount: 1 });

    expect(accepted.length).toBeGreaterThanOrEqual(1);
    expect(finalAuction.bidCount).toBe(accepted.length);
    expect(storedBids.length).toBe(accepted.length);
    expect(finalAuction.currentPrice).toBe(Math.max(...accepted));
    expect(finalAuction.currentPrice).toBe(200);

    // Every accepted bid must be unique and strictly increasing
    for (let i = 1; i < storedBids.length; i++) {
      expect(storedBids[i].amount).toBeGreaterThan(storedBids[i - 1].amount);
    }
  });

  it('enforces idempotencyKey without double-applying', async () => {
    const seller = await createTestUser('Seller', 'seller-idem@example.com');
    const buyer = await createTestUser('Buyer', 'buyer-idem@example.com');
    const auction = await createLiveAuction(seller._id);

    const key = 'unique-idem-key-123';
    const first = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer._id.toString(),
      amount: 110,
      idempotencyKey: key,
    });
    expect(first.idempotentReplay).toBe(false);

    const second = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer._id.toString(),
      amount: 110,
      idempotencyKey: key,
    });
    expect(second.idempotentReplay).toBe(true);
    expect(second.bid._id.toString()).toBe(first.bid._id.toString());

    const updated = await Auction.findById(auction._id);
    expect(updated.bidCount).toBe(1);
    expect(updated.currentPrice).toBe(110);
  });

  it('rejects seller bidding, self-outbidding, low bids, ended auctions, and >2 decimals', async () => {
    const seller = await createTestUser('Seller', 'seller-rules@example.com');
    const buyer1 = await createTestUser('Buyer 1', 'buyer1-rules@example.com');
    const buyer2 = await createTestUser('Buyer 2', 'buyer2-rules@example.com');
    const auction = await createLiveAuction(seller._id, { minIncrement: 5 });

    await expect(
      bidService.placeBid({
        auctionId: auction._id.toString(),
        userId: seller._id.toString(),
        amount: 110,
      })
    ).rejects.toMatchObject({ code: 'SELLER_CANNOT_BID' });

    await expect(
      bidService.placeBid({
        auctionId: auction._id.toString(),
        userId: buyer1._id.toString(),
        amount: 105.123,
      })
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });

    await expect(
      bidService.placeBid({
        auctionId: auction._id.toString(),
        userId: buyer1._id.toString(),
        amount: 104,
      })
    ).rejects.toMatchObject({ code: 'BID_TOO_LOW' });

    await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer1._id.toString(),
      amount: 105,
    });

    await expect(
      bidService.placeBid({
        auctionId: auction._id.toString(),
        userId: buyer1._id.toString(),
        amount: 115,
      })
    ).rejects.toMatchObject({ code: 'ALREADY_HIGHEST_BIDDER' });

    await Auction.findByIdAndUpdate(auction._id, { endsAt: new Date(Date.now() - 1000) });
    await expect(
      bidService.placeBid({
        auctionId: auction._id.toString(),
        userId: buyer2._id.toString(),
        amount: 120,
      })
    ).rejects.toMatchObject({ code: 'AUCTION_ENDED' });
  });

  it('supports HTTP fallback POST /api/auctions/:id/bids', async () => {
    const sellerReg = await request(app).post('/api/auth/register').send({
      name: 'Seller HTTP',
      email: 'seller-http@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Buyer HTTP',
      email: 'buyer-http@example.com',
      password: 'password123',
    });
    await User.updateMany(
      { _id: { $in: [sellerReg.body.user._id, buyerReg.body.user._id] } },
      { $set: { emailVerified: true, emailVerifiedAt: new Date() } }
    );

    const auction = await createLiveAuction(sellerReg.body.user._id);

    const res = await request(app)
      .post(`/api/auctions/${auction._id}/bids`)
      .set('Authorization', `Bearer ${buyerReg.body.accessToken}`)
      .send({ amount: 125, idempotencyKey: 'http-key-1' });

    expect(res.status).toBe(201);
    expect(res.body.currentPrice).toBe(125);
    expect(res.body.bidCount).toBe(1);
  });

  it('broadcasts live bids over Socket.IO with JWT auth and anonymous viewer support', async () => {
    const sellerReg = await request(app).post('/api/auth/register').send({
      name: 'Seller Socket',
      email: 'seller-sock@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    const buyerReg = await request(app).post('/api/auth/register').send({
      name: 'Buyer Socket',
      email: 'buyer-sock@example.com',
      password: 'password123',
    });
    await User.updateMany(
      { _id: { $in: [sellerReg.body.user._id, buyerReg.body.user._id] } },
      { $set: { emailVerified: true, emailVerifiedAt: new Date() } }
    );

    const auction = await createLiveAuction(sellerReg.body.user._id);
    const server = http.createServer(app);
    const io = initSocketIO(server, app);

    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    const url = `http://localhost:${port}`;

    const viewerSocket = ioClient(url, { transports: ['websocket'] });
    const buyerSocket = ioClient(url, {
      transports: ['websocket'],
      auth: { token: buyerReg.body.accessToken },
    });

    try {
      await Promise.all([
        new Promise((resolve) => viewerSocket.on('connect', resolve)),
        new Promise((resolve) => buyerSocket.on('connect', resolve)),
      ]);

      const statePromise = new Promise((resolve) => viewerSocket.once('auction:state', resolve));
      viewerSocket.emit('auction:join', { auctionId: auction._id.toString() });
      const state = await statePromise;
      expect(state.auction._id).toBe(auction._id.toString());

      await new Promise((resolve) =>
        buyerSocket.emit('auction:join', { auctionId: auction._id.toString() }, resolve)
      );

      const bidNewPromise = new Promise((resolve) => viewerSocket.once('bid:new', resolve));
      const ack = await new Promise((resolve) =>
        buyerSocket.emit(
          'bid:place',
          {
            auctionId: auction._id.toString(),
            amount: 150,
            idempotencyKey: 'sock-bid-1',
          },
          resolve
        )
      );

      expect(ack.ok).toBe(true);
      expect(ack.currentPrice).toBe(150);

      const bidNew = await bidNewPromise;
      expect(bidNew.currentPrice).toBe(150);
      expect(bidNew.bidCount).toBe(1);
    } finally {
      viewerSocket.disconnect();
      buyerSocket.disconnect();
      io.close();
      server.close();
    }
  });
});
