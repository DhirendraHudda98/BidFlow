const bcrypt = require('bcrypt');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const User = require('./models/User');
const Auction = require('./models/Auction');
const Bid = require('./models/Bid');
const Notification = require('./models/Notification');
const Watchlist = require('./models/Watchlist');
const logger = require('./utils/logger');

const DEMO_IMAGES = [
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=900&q=80',
  'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80',
];

async function seed() {
  await connectDB(env.MONGO_URI);

  await Promise.all([
    User.deleteMany({}),
    Auction.deleteMany({}),
    Bid.deleteMany({}),
    Notification.deleteMany({}),
    Watchlist.deleteMany({}),
  ]);

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@bidflow.dev';
  const adminPassword = process.env.ADMIN_PASSWORD || 'password123';
  const adminHash = await bcrypt.hash(adminPassword, 10);
  const passwordHash = await bcrypt.hash('password123', 10);
  const verifiedAt = new Date();

  const [admin, , alice, bob, carol] = await User.insertMany([
    {
      name: 'Admin User',
      email: adminEmail,
      passwordHash: adminHash,
      role: 'admin',
      accountType: 'buyer',
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
    },
    {
      name: 'Moderator User',
      email: 'moderator@bidflow.dev',
      passwordHash,
      role: 'moderator',
      accountType: 'buyer',
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
    },
    {
      name: 'Alice Seller',
      email: 'alice@bidflow.dev',
      passwordHash,
      role: 'user',
      accountType: 'seller',
      sellerStatus: 'approved',
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
      sellerProfile: { displayName: 'Alice Curated', country: 'US', businessType: 'individual' },
    },
    {
      name: 'Bob Bidder',
      email: 'bob@bidflow.dev',
      passwordHash,
      role: 'user',
      accountType: 'buyer',
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
    },
    {
      name: 'Carol Collector',
      email: 'carol@bidflow.dev',
      passwordHash,
      role: 'user',
      accountType: 'seller',
      sellerStatus: 'pending',
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
      sellerProfile: { displayName: 'Carol Vintage', country: 'UK', businessType: 'individual' },
    },
  ]);

  const now = Date.now();
  const mins = (m) => new Date(now + m * 60 * 1000);
  const hours = (h) => new Date(now + h * 60 * 60 * 1000);

  const items = [
    // Ending in 2 minutes (great for live anti-sniping demos)
    {
      sellerId: alice._id,
      title: 'Omega Speedmaster Moonwatch (Ending Soon)',
      description: 'Classic mechanical chronograph in collector condition with box and papers.',
      category: 'Watches',
      images: [DEMO_IMAGES[0]],
      startPrice: 3200,
      minIncrement: 50,
      currentPrice: 3250,
      currentWinnerId: bob._id,
      bidCount: 1,
      startsAt: hours(-2),
      endsAt: mins(2),
      status: 'live',
    },
    {
      sellerId: bob._id,
      title: 'Polaroid SX-70 Land Camera (Ending in 2m)',
      description: 'Restored folding SLR instant camera tested with fresh film.',
      category: 'Electronics',
      images: [DEMO_IMAGES[1]],
      startPrice: 180,
      minIncrement: 10,
      currentPrice: 180,
      startsAt: hours(-1),
      endsAt: mins(2),
      status: 'live',
    },
    // Live auctions
    {
      sellerId: alice._id,
      title: 'Sony WH-1000XM5 Wireless Headphones',
      description: 'Industry-leading noise cancelling headphones, barely used.',
      category: 'Electronics',
      images: [DEMO_IMAGES[2]],
      startPrice: 150,
      minIncrement: 10,
      currentPrice: 180,
      currentWinnerId: carol._id,
      bidCount: 2,
      startsAt: hours(-3),
      endsAt: hours(4),
      status: 'live',
    },
    {
      sellerId: carol._id,
      title: 'Nike Air Max Limited Edition',
      description: 'Deadstock size 10 US in original box.',
      category: 'Fashion',
      images: [DEMO_IMAGES[3]],
      startPrice: 120,
      minIncrement: 5,
      currentPrice: 120,
      startsAt: hours(-1),
      endsAt: hours(8),
      status: 'live',
    },
    {
      sellerId: bob._id,
      title: 'Apple MacBook Pro 14" M3 Pro',
      description: '18GB RAM, 512GB SSD, Space Black, AppleCare+ active.',
      category: 'Electronics',
      images: [DEMO_IMAGES[4]],
      startPrice: 1300,
      minIncrement: 25,
      currentPrice: 1400,
      currentWinnerId: alice._id,
      bidCount: 3,
      reservePrice: 1450,
      startsAt: hours(-5),
      endsAt: hours(12),
      status: 'live',
    },
    {
      sellerId: alice._id,
      title: 'Custom Mechanical Keyboard 65%',
      description: 'Gasket-mounted aluminum case with lubed tactile switches.',
      category: 'Electronics',
      images: [DEMO_IMAGES[5]],
      startPrice: 140,
      minIncrement: 10,
      currentPrice: 140,
      startsAt: hours(-2),
      endsAt: hours(18),
      status: 'live',
    },
  ];

  // Add 10 more varied live/scheduled auctions
  const categories = ['Art', 'Collectibles', 'Watches', 'Electronics', 'Other'];
  for (let i = 1; i <= 10; i++) {
    const isScheduled = i > 7;
    const seller = i % 2 === 0 ? alice._id : bob._id;
    items.push({
      sellerId: seller,
      title: `Curated Lot #${i} — ${categories[i % categories.length]}`,
      description: `Authentic auction lot #${i} inspected and verified for BidFlow live bidding.`,
      category: categories[i % categories.length],
      images: [DEMO_IMAGES[i % DEMO_IMAGES.length]],
      startPrice: 50 * i,
      minIncrement: 5,
      currentPrice: 50 * i,
      startsAt: isScheduled ? hours(i) : hours(-2),
      endsAt: hours(12 + i * 2),
      status: isScheduled ? 'scheduled' : 'live',
    });
  }

  const created = await Auction.insertMany(items);

  await Watchlist.create({ userId: carol._id, auctionId: created[0]._id });
  await Watchlist.create({ userId: bob._id, auctionId: created[2]._id });

  logger.info(
    {
      users: 4,
      auctions: created.length,
      adminEmail: admin.email,
    },
    'Seed completed (demo password: password123)'
  );

  await disconnectDB();
}

seed().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});
