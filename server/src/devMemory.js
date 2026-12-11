const http = require('http');
const bcrypt = require('bcrypt');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Set dev defaults before loading env/app
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.PORT = process.env.PORT || '5000';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-dev-jwt-secret-key-at-least-16-chars';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || 'local-dev-refresh-secret-key-at-least-16';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/bidflow-local';

async function startLocalDemo() {
  const mongoServer = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongoServer.getUri();

  const { connectDB } = require('./config/db');
  const app = require('./app');
  const { initSocketIO } = require('./sockets');
  const { recoverAuctions } = require('./services/lifecycle.service');
  const User = require('./models/User');
  const Auction = require('./models/Auction');
  const Watchlist = require('./models/Watchlist');
  const logger = require('./utils/logger');

  await connectDB(process.env.MONGO_URI);

  // Seed demo data
  const passwordHash = await bcrypt.hash('password123', 10);
  const [admin, alice, bob, carol] = await User.insertMany([
    { name: 'Admin User', email: 'admin@bidflow.dev', passwordHash, role: 'admin' },
    { name: 'Alice Seller', email: 'alice@bidflow.dev', passwordHash, role: 'user' },
    { name: 'Bob Bidder', email: 'bob@bidflow.dev', passwordHash, role: 'user' },
    { name: 'Carol Collector', email: 'carol@bidflow.dev', passwordHash, role: 'user' },
  ]);

  const now = Date.now();
  const mins = (m) => new Date(now + m * 60 * 1000);
  const hours = (h) => new Date(now + h * 60 * 60 * 1000);

  const imgs = [
    'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80',
  ];

  const created = await Auction.insertMany([
    {
      sellerId: alice._id,
      title: 'Omega Speedmaster Moonwatch (Ending Soon)',
      description: 'Classic mechanical chronograph in collector condition with box and papers.',
      category: 'Watches',
      images: [imgs[0]],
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
      images: [imgs[1]],
      startPrice: 180,
      minIncrement: 10,
      currentPrice: 180,
      startsAt: hours(-1),
      endsAt: mins(2),
      status: 'live',
    },
    {
      sellerId: alice._id,
      title: 'Sony WH-1000XM5 Wireless Headphones',
      description: 'Industry-leading noise cancelling headphones, barely used.',
      category: 'Electronics',
      images: [imgs[2]],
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
      images: [imgs[3]],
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
      images: [imgs[4]],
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
      images: [imgs[5]],
      startPrice: 140,
      minIncrement: 10,
      currentPrice: 140,
      startsAt: hours(-2),
      endsAt: hours(18),
      status: 'live',
    },
  ]);

  await Watchlist.create({ userId: carol._id, auctionId: created[0]._id });

  const server = http.createServer(app);
  const io = initSocketIO(server, app);

  await recoverAuctions((ended) => {
    io.to(`auction:${ended.auction._id}`).emit('auction:ended', {
      auctionId: ended.auction._id,
      winner: ended.winner,
      finalPrice: ended.finalPrice,
      reserveMet: ended.reserveMet,
    });
  });

  server.listen(5000, () => {
    logger.info(
      { admin: admin.email, auctions: created.length },
      'BidFlow local demo server running on http://localhost:5000'
    );
  });
}

startLocalDemo().catch((err) => {
  console.error(err);
  process.exit(1);
});
