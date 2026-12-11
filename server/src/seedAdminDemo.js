const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const User = require('./models/User');
const Auction = require('./models/Auction');
const Bid = require('./models/Bid');
const SellerApplication = require('./models/SellerApplication');
const Report = require('./models/Report');
const Category = require('./models/Category');
const SiteBanner = require('./models/SiteBanner');
const Session = require('./models/Session');
const { evaluateBidRisk } = require('./services/riskEngine.service');
const { rebuildDailyStatsRange } = require('./services/dailyStats.service');

async function upsertUser({
  email,
  name,
  passwordHash,
  role = 'user',
  accountType = 'buyer',
  sellerStatus = null,
  accountStatus = 'active',
  daysOld = 30,
  forceAuth = false,
}) {
  const createdAt = new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000);
  const update = forceAuth
    ? {
      $set: {
        name,
        passwordHash,
        role,
        accountType,
        sellerStatus,
        accountStatus,
        emailVerified: true,
        emailVerifiedAt: createdAt,
      },
      $setOnInsert: { email, createdAt },
    }
    : {
      $setOnInsert: {
        name,
        email,
        passwordHash,
        role,
        accountType,
        sellerStatus,
        accountStatus,
        emailVerified: true,
        emailVerifiedAt: createdAt,
        createdAt,
      },
    };

  return User.findOneAndUpdate({ email }, update, { upsert: true, new: true });
}

async function run() {
  if (env.NODE_ENV === 'production') {
    console.error('Refusing to run seed:admin-demo in production.');
    process.exit(1);
  }

  await connectDB(env.MONGO_URI);

  const adminHash = await bcrypt.hash('AdminDemo123!', 10);
  const modHash = await bcrypt.hash('ModDemo123!', 10);
  const userHash = await bcrypt.hash('UserDemo123!', 10);

  const admin = await upsertUser({
    email: 'admin.demo@bidflow.local',
    name: 'Alex Admin',
    passwordHash: adminHash,
    role: 'admin',
    forceAuth: true,
  });
  await upsertUser({
    email: 'mod1.demo@bidflow.local',
    name: 'Maya Moderator',
    passwordHash: modHash,
    role: 'moderator',
    forceAuth: true,
  });
  await upsertUser({
    email: 'mod2.demo@bidflow.local',
    name: 'Liam Moderator',
    passwordHash: modHash,
    role: 'moderator',
    forceAuth: true,
  });

  const sellers = [];
  const buyers = [];
  for (let i = 1; i <= 10; i += 1) {
    const status = i <= 6 ? 'approved' : i <= 8 ? 'pending' : 'unverified';
    sellers.push(
      await upsertUser({
        email: `seller${i}.demo@bidflow.local`,
        name: `Seller ${i}`,
        passwordHash: userHash,
        accountType: 'seller',
        sellerStatus: status,
      })
    );
  }
  for (let i = 1; i <= 20; i += 1) {
    buyers.push(
      await upsertUser({
        email: `buyer${i}.demo@bidflow.local`,
        name: `Buyer ${i}`,
        passwordHash: userHash,
        accountType: 'buyer',
        accountStatus: i === 20 ? 'banned' : 'active',
        daysOld: i === 1 ? 1 : 45,
      })
    );
  }

  const cats = ['Watches', 'Cameras', 'Sneakers', 'Audio', 'Collectibles'];
  for (let i = 0; i < cats.length; i += 1) {
    const slug = cats[i].toLowerCase();
    await Category.findOneAndUpdate(
      { slug },
      { $setOnInsert: { name: cats[i], slug, order: i, active: true } },
      { upsert: true }
    );
  }
  await SiteBanner.findOneAndUpdate(
    { text: 'Welcome to BidFlow Demo — Live real-time auctions with anti-sniping!' },
    {
      $setOnInsert: {
        text: 'Welcome to BidFlow Demo — Live real-time auctions with anti-sniping!',
        theme: 'info',
        audience: 'all',
        active: true,
        createdBy: admin._id,
      },
    },
    { upsert: true }
  );

  const auctions = [];
  for (let i = 1; i <= 40; i += 1) {
    const title = `Demo Lot #${i} — ${cats[i % cats.length]}`;
    const seller = sellers[i % 6];
    const isEnded = i <= 10;
    const isOverdue = i === 11;
    const isHidden = i === 12;
    const startsAt = new Date(Date.now() - 48 * 3600_000);
    const endsAt = isEnded
      ? new Date(Date.now() - 2 * 3600_000)
      : isOverdue
        ? new Date(Date.now() - 120_000)
        : new Date(Date.now() + (i % 12 + 1) * 3600_000);

    const a = await Auction.findOneAndUpdate(
      { title },
      {
        $setOnInsert: {
          title,
          description: `Curated demo item #${i} in ${cats[i % cats.length]}.`,
          category: cats[i % cats.length],
          sellerId: seller._id,
          startPrice: 100 + i * 10,
          currentPrice: 100 + i * 10,
          minIncrement: 10,
          status: isEnded ? 'ended' : 'live',
          moderationStatus: isHidden ? 'hidden' : 'live_ok',
          featured: i >= 13 && i <= 16,
          startsAt,
          endsAt,
        },
      },
      { upsert: true, new: true }
    );
    auctions.push(a);
  }

  const targetAuction = auctions[14];
  const shillBidder = buyers[0];
  const existingBids = await Bid.countDocuments({ auctionId: targetAuction._id });
  if (existingBids === 0) {
    await Session.findOneAndUpdate(
      { refreshTokenHash: 'demo-shill-session' },
      {
        $setOnInsert: {
          userId: shillBidder._id,
          refreshTokenHash: 'demo-shill-session',
          ip: '198.51.100.77',
        },
      },
      { upsert: true }
    );

    const plantedBids = Array.from({ length: 9 }, (_, idx) => ({
      auctionId: targetAuction._id,
      bidderId: shillBidder._id,
      amount: targetAuction.startPrice + (idx + 1) * 50,
    }));
    await Bid.insertMany(plantedBids);
    await Auction.updateOne(
      { _id: targetAuction._id },
      {
        $set: {
          currentPrice: targetAuction.startPrice + 9 * 50,
          bidCount: 9,
          currentWinnerId: shillBidder._id,
        },
      }
    );
    await evaluateBidRisk({
      auctionId: targetAuction._id,
      userId: shillBidder._id,
      amount: targetAuction.startPrice + 9 * 50,
    });
  }

  for (let i = 6; i < 8; i += 1) {
    await SellerApplication.findOneAndUpdate(
      { userId: sellers[i]._id, attemptNumber: 1 },
      {
        $setOnInsert: {
          userId: sellers[i]._id,
          status: i === 6 ? 'pending' : 'needs_info',
          submittedAt: new Date(Date.now() - 30 * 3600_000),
          attemptNumber: 1,
        },
      },
      { upsert: true }
    );
  }

  await Report.findOneAndUpdate(
    { targetType: 'auction', targetId: auctions[13]._id, reason: 'misleading' },
    {
      $setOnInsert: {
        reporterIds: [buyers[1]._id, buyers[2]._id],
        targetType: 'auction',
        targetId: auctions[13]._id,
        reason: 'misleading',
        description: 'Photos do not match serial number in description.',
        status: 'open',
        priority: 25,
      },
    },
    { upsert: true }
  );

  await rebuildDailyStatsRange(14);
  console.log('Admin demo seed complete.');
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
