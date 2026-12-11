const http = require('http');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const app = require('../src/app');
const { initSocketIO } = require('../src/sockets');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');

function futureISO(ms) {
  return new Date(Date.now() + ms).toISOString();
}

describe('Phase 5: Publish Gating, Suspension Lifecycle & Socket Invalidation', () => {
  it('enforces draft vs publish permissions for buyer, unverified seller, and approved seller', async () => {
    const buyer = await request(app).post('/api/auth/register').send({
      name: 'Buyer',
      email: 'buyer-gate@example.com',
      password: 'password123',
      accountType: 'buyer',
    });
    await User.findByIdAndUpdate(buyer.body.user._id, { emailVerified: true });

    // Buyer cannot draft or publish
    const buyerDraft = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${buyer.body.accessToken}`)
      .send({
        title: 'Buyer Item',
        description: 'Should be rejected for buyers.',
        category: 'Other',
        startPrice: 20,
        startsAt: futureISO(-1000),
        endsAt: futureISO(3600_000),
        isDraft: true,
      });
    expect(buyerDraft.status).toBe(403);

    // Unverified seller can draft, cannot publish
    const seller = await request(app).post('/api/auth/register').send({
      name: 'Seller Gate',
      email: 'seller-gate@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    await User.findByIdAndUpdate(seller.body.user._id, { emailVerified: true });

    const unverifiedPub = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.body.accessToken}`)
      .send({
        title: 'Direct Publish Fail',
        description: 'Should be rejected for unverified seller.',
        category: 'Other',
        startPrice: 20,
        startsAt: futureISO(-1000),
        endsAt: futureISO(3600_000),
      });
    expect(unverifiedPub.status).toBe(403);

    const draftRes = await request(app)
      .post('/api/auctions')
      .set('Authorization', `Bearer ${seller.body.accessToken}`)
      .send({
        title: 'Seller Draft Item',
        description: 'Draft created while unverified.',
        category: 'Other',
        startPrice: 50,
        startsAt: futureISO(-1000),
        endsAt: futureISO(3600_000),
        isDraft: true,
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.auction.status).toBe('draft');

    // Approve seller -> can publish the draft
    await User.findByIdAndUpdate(seller.body.user._id, { sellerStatus: 'approved' });
    const pubRes = await request(app)
      .post(`/api/auctions/${draftRes.body.auction._id}/publish`)
      .set('Authorization', `Bearer ${seller.body.accessToken}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.auction.status).toBe('live');
  });

  it('rejects unverified email bids over Socket.IO and disconnects on ban', async () => {
    const adminReg = await request(app).post('/api/auth/register').send({
      name: 'Admin',
      email: 'admin-p5@example.com',
      password: 'password123',
    });
    await User.findByIdAndUpdate(adminReg.body.user._id, { role: 'admin', emailVerified: true });

    const sellerReg = await request(app).post('/api/auth/register').send({
      name: 'Seller',
      email: 'seller-p5@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    await User.findByIdAndUpdate(sellerReg.body.user._id, {
      emailVerified: true,
      sellerStatus: 'approved',
    });

    const unverifiedBuyer = await request(app).post('/api/auth/register').send({
      name: 'Unverified Buyer',
      email: 'unv-buyer@example.com',
      password: 'password123',
    });

    const auction = await Auction.create({
      sellerId: sellerReg.body.user._id,
      title: 'Socket Gate Item',
      description: 'Testing socket permission enforcement.',
      category: 'Electronics',
      startPrice: 50,
      currentPrice: 50,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    const server = http.createServer(app);
    const io = initSocketIO(server, app);
    await new Promise((r) => server.listen(0, r));
    const port = server.address().port;

    const buyerSocket = ioClient(`http://localhost:${port}`, {
      transports: ['websocket'],
      auth: { token: unverifiedBuyer.body.accessToken },
    });

    try {
      await new Promise((r) => buyerSocket.on('connect', r));

      const ack = await new Promise((resolve) =>
        buyerSocket.emit('bid:place', { auctionId: auction._id.toString(), amount: 60 }, resolve)
      );
      expect(ack.ok).toBe(false);
      expect(ack.error.code).toBe('FORBIDDEN');

      // Banning user emits session:invalidate and disconnects socket
      const invalidated = new Promise((resolve) => buyerSocket.once('session:invalidate', resolve));
      const banRes = await request(app)
        .post(`/api/admin/users/${unverifiedBuyer.body.user._id}/ban`)
        .set('Authorization', `Bearer ${adminReg.body.accessToken}`)
        .send({ reason: 'Policy violation' });
      expect(banRes.status).toBe(200);
      expect(banRes.body.user.accountStatus).toBe('banned');

      const invPayload = await invalidated;
      expect(invPayload.reason).toBeDefined();
    } finally {
      buyerSocket.disconnect();
      io.close();
      server.close();
    }
  });

  it('safely handles scheduled, zero-bid live, and active-bid live auctions on seller suspension', async () => {
    const modReg = await request(app).post('/api/auth/register').send({
      name: 'Moderator',
      email: 'mod-susp@example.com',
      password: 'password123',
    });
    await User.findByIdAndUpdate(modReg.body.user._id, { role: 'moderator', emailVerified: true });

    const sellerReg = await request(app).post('/api/auth/register').send({
      name: 'Bad Seller',
      email: 'badseller@example.com',
      password: 'password123',
      accountType: 'seller',
    });
    await User.findByIdAndUpdate(sellerReg.body.user._id, {
      emailVerified: true,
      sellerStatus: 'approved',
    });

    const scheduled = await Auction.create({
      sellerId: sellerReg.body.user._id,
      title: 'Scheduled Lot',
      description: 'Should be hidden on suspension.',
      category: 'Other',
      startPrice: 10,
      currentPrice: 10,
      startsAt: new Date(Date.now() + 3600_000),
      endsAt: new Date(Date.now() + 7200_000),
      status: 'scheduled',
    });

    const zeroBidLive = await Auction.create({
      sellerId: sellerReg.body.user._id,
      title: 'Zero Bid Live Lot',
      description: 'Should be cancelled on suspension.',
      category: 'Other',
      startPrice: 10,
      currentPrice: 10,
      bidCount: 0,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    const activeBidLive = await Auction.create({
      sellerId: sellerReg.body.user._id,
      title: 'Active Bid Live Lot',
      description: 'Should keep running to completion.',
      category: 'Other',
      startPrice: 10,
      currentPrice: 50,
      bidCount: 3,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    // Moderator cannot permanent-suspend
    const permFail = await request(app)
      .post(`/api/staff/sellers/${sellerReg.body.user._id}/suspend`)
      .set('Authorization', `Bearer ${modReg.body.accessToken}`)
      .send({ permanent: true, reason: 'Testing guard' });
    expect(permFail.status).toBe(403);

    // Moderator applies 5-day temp suspension
    const suspOk = await request(app)
      .post(`/api/staff/sellers/${sellerReg.body.user._id}/suspend`)
      .set('Authorization', `Bearer ${modReg.body.accessToken}`)
      .send({ days: 5, reason: 'Suspicious listing' });
    expect(suspOk.status).toBe(200);
    expect(suspOk.body.user.sellerStatus).toBe('suspended');

    const sCheck = await Auction.findById(scheduled._id);
    const zCheck = await Auction.findById(zeroBidLive._id);
    const aCheck = await Auction.findById(activeBidLive._id);

    expect(sCheck.moderationStatus).toBe('hidden');
    expect(zCheck.status).toBe('cancelled');
    expect(aCheck.status).toBe('live');
  });
});
