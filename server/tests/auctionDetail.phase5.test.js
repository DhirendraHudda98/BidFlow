const http = require('http');
const bcrypt = require('bcrypt');
const { io: ioClient } = require('socket.io-client');
const app = require('../src/app');
const { initSocketIO } = require('../src/sockets');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Bid = require('../src/models/Bid');
const bidService = require('../src/services/bid.service');
const {
  getTieredIncrement,
  getMinNextBid,
  getReserveStatus,
} = require('../src/utils/bidRules');

async function createUser(name, email) {
  const passwordHash = await bcrypt.hash('password123', 4);
  return User.create({ name, email, passwordHash, role: 'user', emailVerified: true });
}

describe('Phase 5: Auction Detail Rules, Proxy Bids, Concurrency & Sockets', () => {
  it('computes tiered increments and minNextBid accurately', () => {
    expect(getTieredIncrement(50)).toBe(5);
    expect(getTieredIncrement(150)).toBe(10);
    expect(getTieredIncrement(600)).toBe(25);
    expect(getTieredIncrement(1500)).toBe(50);

    expect(getMinNextBid({ useTieredIncrement: true, bidCount: 0, startPrice: 80 })).toBe(80);
    expect(
      getMinNextBid({ useTieredIncrement: true, bidCount: 1, startPrice: 80, currentPrice: 120 })
    ).toBe(130);
  });

  it('computes reserveStatus privately without leaking reservePrice', () => {
    expect(getReserveStatus({ reservePrice: null, bidCount: 0, currentPrice: 50 })).toBe('none');
    expect(getReserveStatus({ reservePrice: 200, bidCount: 0, currentPrice: 50 })).toBe(
      'has_reserve'
    );
    expect(getReserveStatus({ reservePrice: 200, bidCount: 1, currentPrice: 150 })).toBe('not_met');
    expect(getReserveStatus({ reservePrice: 200, bidCount: 2, currentPrice: 200 })).toBe('met');
  });

  it('resolves proxy-vs-proxy auto-bids fairly (earlier max wins ties)', async () => {
    const seller = await createUser('Seller Proxy', 'seller-proxy@example.com');
    const alice = await createUser('Alice Proxy', 'alice-proxy@example.com');
    const bob = await createUser('Bob Proxy', 'bob-proxy@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Consoles Lot #10',
      description: 'Mint retro console lot',
      category: 'Consoles/Games',
      startPrice: 100,
      currentPrice: 100,
      useTieredIncrement: true,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    // Alice places bid at $100 with max $200
    await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: alice._id.toString(),
      amount: 100,
      maxBid: 200,
    });

    // Bob bids $150 (less than Alice's $200) -> Alice auto-defends at $160
    const bobRes = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: bob._id.toString(),
      amount: 150,
    });

    expect(bobRes.proxyDefended).toBe(true);
    expect(bobRes.auction.currentPrice).toBe(160);
    expect(bobRes.auction.currentWinnerId.toString()).toBe(alice._id.toString());
    expect(bobRes.bid.type).toBe('auto');
  });

  it('extends endsAt by 2 minutes on anti-sniping bid within last 2 minutes', async () => {
    const seller = await createUser('Seller Snipe', 'seller-snipe@example.com');
    const buyer = await createUser('Buyer Snipe', 'buyer-snipe@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Anti-snipe Camera',
      description: 'Rangefinder camera',
      category: 'Cameras',
      startPrice: 100,
      currentPrice: 100,
      useTieredIncrement: true,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 30_000),
      status: 'live',
    });

    const res = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer._id.toString(),
      amount: 100,
    });

    expect(res.extended).toBe(true);
    expect(res.endsAt.getTime()).toBeGreaterThan(Date.now() + 90_000);
  });

  it('handles 50 parallel bids safely with strictly increasing sequence', async () => {
    const seller = await createUser('Seller 50', 'seller-50@example.com');
    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Parallel 50 Lot',
      description: 'Concurrency stress test lot',
      category: 'Electronics',
      startPrice: 100,
      minIncrement: 1,
      currentPrice: 100,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    const passwordHash = await bcrypt.hash('password123', 4);
    const bidders = await User.insertMany(
      Array.from({ length: 50 }, (_, i) => ({
        name: `Parallel ${i}`,
        email: `parallel-${i}-${Date.now()}@example.com`,
        passwordHash,
        role: 'user',
        emailVerified: true,
      }))
    );

    const results = await Promise.allSettled(
      bidders.map((u, i) =>
        bidService.placeBid({
          auctionId: auction._id.toString(),
          userId: u._id.toString(),
          amount: 101 + i,
        })
      )
    );

    const accepted = results.filter((r) => r.status === 'fulfilled').map((r) => r.value.bid.amount);
    const stored = await Bid.find({ auctionId: auction._id }).sort({ amount: 1 });
    const finalAuction = await Auction.findById(auction._id);

    expect(accepted.length).toBeGreaterThanOrEqual(1);
    expect(finalAuction.currentPrice).toBe(150);
    for (let i = 1; i < stored.length; i += 1) {
      expect(stored[i].amount).toBeGreaterThan(stored[i - 1].amount);
    }
  });

  it('emits bid:new and bid:outbid across two connected socket clients', async () => {
    const seller = await createUser('Seller Sock', 'seller-sock@example.com');
    await createUser('Bidder One', 'sock1@example.com');
    await createUser('Bidder Two', 'sock2@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Socket Live Lot',
      description: 'Testing socket events',
      category: 'Watches',
      startPrice: 100,
      currentPrice: 100,
      useTieredIncrement: true,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    const server = http.createServer(app);
    initSocketIO(server);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    const request = require('supertest');
    const login1 = await request(app)
      .post('/api/auth/login')
      .send({ email: 'sock1@example.com', password: 'password123' });
    const login2 = await request(app)
      .post('/api/auth/login')
      .send({ email: 'sock2@example.com', password: 'password123' });

    const c1 = ioClient(`http://localhost:${port}`, { auth: { token: login1.body.accessToken } });
    const c2 = ioClient(`http://localhost:${port}`, { auth: { token: login2.body.accessToken } });

    await Promise.all([
      new Promise((r) => c1.on('connect', r)),
      new Promise((r) => c2.on('connect', r)),
    ]);

    c1.emit('auction:join', { auctionId: auction._id.toString() });
    c2.emit('auction:join', { auctionId: auction._id.toString() });
    await new Promise((r) => setTimeout(r, 150));

    await new Promise((resolve) => {
      c1.emit('bid:place', { auctionId: auction._id.toString(), amount: 100 }, () => resolve());
    });

    const gotBidNew = new Promise((resolve) => c1.once('bid:new', resolve));
    const gotOutbid = new Promise((resolve) => c1.once('bid:outbid', resolve));

    await new Promise((resolve) => {
      c2.emit('bid:place', { auctionId: auction._id.toString(), amount: 120 }, () => resolve());
    });

    const [newPayload, outbidPayload] = await Promise.all([gotBidNew, gotOutbid]);
    expect(newPayload.currentPrice).toBe(120);
    expect(outbidPayload.newPrice).toBe(120);

    c1.disconnect();
    c2.disconnect();
    await new Promise((resolve) => server.close(resolve));
  });
});
