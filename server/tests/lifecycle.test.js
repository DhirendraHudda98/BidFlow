const bcrypt = require('bcrypt');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Notification = require('../src/models/Notification');
const Watchlist = require('../src/models/Watchlist');
const bidService = require('../src/services/bid.service');
const lifecycleService = require('../src/services/lifecycle.service');

async function makeUser(name, email) {
  const passwordHash = await bcrypt.hash('password123', 4);
  return User.create({ name, email, passwordHash, role: 'user' });
}

describe('Auction Lifecycle, Anti-Sniping & Reserve Logic', () => {
  it('extends endsAt by 60s on late bid and caps extensions at 20', async () => {
    const seller = await makeUser('Seller', 'seller-snipe@example.com');
    const buyer1 = await makeUser('Buyer 1', 'buyer1-snipe@example.com');
    const buyer2 = await makeUser('Buyer 2', 'buyer2-snipe@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Anti-Snipe Watch',
      description: 'Testing anti-sniping extension.',
      category: 'Watches',
      startPrice: 100,
      minIncrement: 5,
      currentPrice: 100,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 20_000),
      status: 'live',
    });

    const before = Date.now();
    const res = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer1._id.toString(),
      amount: 105,
    });

    expect(res.extended).toBe(true);
    expect(res.auction.extensionCount).toBe(1);
    expect(res.endsAt.getTime()).toBeGreaterThanOrEqual(before + 59_000);

    // At extensionCount = 20, no further extension occurs
    await Auction.findByIdAndUpdate(auction._id, {
      extensionCount: 20,
      endsAt: new Date(Date.now() + 10_000),
    });

    const cappedRes = await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: buyer2._id.toString(),
      amount: 110,
    });

    expect(cappedRes.extended).toBe(false);
    expect(cappedRes.auction.extensionCount).toBe(20);
  });

  it('re-checks endsAt before closing, is idempotent, and handles reserveMet notifications', async () => {
    const seller = await makeUser('Seller', 'seller-close@example.com');
    const winner = await makeUser('Winner', 'winner-close@example.com');
    const loser = await makeUser('Loser', 'loser-close@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'Reserve Camera',
      description: 'Testing reserve price and idempotent close.',
      category: 'Electronics',
      startPrice: 100,
      minIncrement: 10,
      currentPrice: 100,
      reservePrice: 150,
      startsAt: new Date(Date.now() - 120_000),
      endsAt: new Date(Date.now() + 300_000),
      status: 'live',
    });

    await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: loser._id.toString(),
      amount: 120,
    });
    await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: winner._id.toString(),
      amount: 160,
    });

    // Not yet due: closeAuction should reschedule, not close
    const earlyClose = await lifecycleService.closeAuction(auction._id);
    expect(earlyClose.closed).toBe(false);
    expect(earlyClose.rescheduled).toBe(true);

    // Move endsAt into the past and close
    await Auction.findByIdAndUpdate(auction._id, { endsAt: new Date(Date.now() - 1000) });
    const firstClose = await lifecycleService.closeAuction(auction._id);
    expect(firstClose.closed).toBe(true);
    expect(firstClose.reserveMet).toBe(true);
    expect(firstClose.winner.id).toBe(winner._id.toString());

    // Second close call is idempotent
    const secondClose = await lifecycleService.closeAuction(auction._id);
    expect(secondClose.closed).toBe(false);
    expect(secondClose.reason).toBe('not_live');

    const notifs = await Notification.find({ auctionId: auction._id });
    const types = notifs.map((n) => n.type).sort();
    expect(types).toEqual(['lost', 'sold', 'won']);
  });

  it('marks auction unsold when reservePrice is not met', async () => {
    const seller = await makeUser('Seller', 'seller-unsold@example.com');
    const bidder = await makeUser('Bidder', 'bidder-unsold@example.com');

    const auction = await Auction.create({
      sellerId: seller._id,
      title: 'High Reserve Painting',
      description: 'Testing unmet reserve.',
      category: 'Art',
      startPrice: 100,
      minIncrement: 10,
      currentPrice: 100,
      reservePrice: 1000,
      startsAt: new Date(Date.now() - 120_000),
      endsAt: new Date(Date.now() + 300_000),
      status: 'live',
    });

    await bidService.placeBid({
      auctionId: auction._id.toString(),
      userId: bidder._id.toString(),
      amount: 150,
    });

    await Auction.findByIdAndUpdate(auction._id, { endsAt: new Date(Date.now() - 1000) });
    const result = await lifecycleService.closeAuction(auction._id);

    expect(result.closed).toBe(true);
    expect(result.reserveMet).toBe(false);
    expect(result.winner).toBeNull();

    const notifs = await Notification.find({ auctionId: auction._id });
    const types = notifs.map((n) => n.type).sort();
    expect(types).toEqual(['lost', 'unsold']);
  });

  it('notifies ending soon and recovers overdue auctions on boot', async () => {
    const seller = await makeUser('Seller', 'seller-rec@example.com');
    const watcher = await makeUser('Watcher', 'watcher-rec@example.com');

    const overdueLive = await Auction.create({
      sellerId: seller._id,
      title: 'Overdue Live',
      description: 'Should be closed on boot.',
      category: 'Other',
      startPrice: 20,
      currentPrice: 20,
      startsAt: new Date(Date.now() - 7200_000),
      endsAt: new Date(Date.now() - 60_000),
      status: 'live',
    });

    const dueScheduled = await Auction.create({
      sellerId: seller._id,
      title: 'Due Scheduled',
      description: 'Should become live on boot.',
      category: 'Other',
      startPrice: 30,
      currentPrice: 30,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'scheduled',
    });

    await Watchlist.create({ userId: watcher._id, auctionId: dueScheduled._id });

    await lifecycleService.recoverAuctions();

    const liveCheck = await Auction.findById(overdueLive._id);
    const schedCheck = await Auction.findById(dueScheduled._id);
    expect(liveCheck.status).toBe('ended');
    expect(schedCheck.status).toBe('live');

    const count = await lifecycleService.notifyEndingSoon(dueScheduled._id);
    expect(count).toBe(1);
  });
});
