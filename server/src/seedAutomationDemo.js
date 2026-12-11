const crypto = require('crypto');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const env = require('./config/env');
const User = require('./models/User');
const Auction = require('./models/Auction');
const ListingSchedule = require('./models/ListingSchedule');
const { ensureDefaultTemplates } = require('./services/categoryTemplate.service');
const { createSellerApiKey } = require('./automation/apiKey.service');
const { assignSpreadEndTime, computeNextRunAt } = require('./automation/schedule.service');

async function seedAutomationDemo({ connect = false } = {}) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seedAutomationDemo refuses to run in production');
  }

  if (connect) {
    await mongoose.connect(env.MONGO_URI);
  }

  await ensureDefaultTemplates();

  const passwordHash = await bcrypt.hash('UserDemo123!', 10);

  let tier2Seller = await User.findOne({ email: 'seller.tier2@bidflow.local' });
  if (!tier2Seller) {
    tier2Seller = await User.create({
      name: 'Tier 2 Demo Seller',
      email: 'seller.tier2@bidflow.local',
      passwordHash,
      role: 'user',
      accountType: 'seller',
      sellerStatus: 'approved',
      emailVerified: true,
      automationTier: 2,
      automationStats: { approvedAutomatedListings: 18, rejectedAutomatedListings: 0 },
    });
  }

  let house = await User.findOne({ isHouseAccount: true });
  if (!house) {
    house = await User.create({
      name: 'BidFlow Official',
      email: 'house@bidflow.internal',
      passwordHash: crypto.randomBytes(32).toString('hex'),
      role: 'user',
      accountType: 'seller',
      sellerStatus: 'approved',
      emailVerified: true,
      isHouseAccount: true,
      automationTier: 2,
    });
  }

  const schedule = await ListingSchedule.create({
    sellerId: tier2Seller._id,
    name: 'Daily Curated Drop',
    active: true,
    timezone: 'UTC',
    strategy: 'per_day',
    timesOfDay: ['09:00', '18:00'],
    perRun: 5,
    durationHours: 72,
    endSpreadMinutes: 45,
    nextRunAt: computeNextRunAt({ timezone: 'UTC', strategy: 'per_day', timesOfDay: ['09:00', '18:00'] }),
  });

  await createSellerApiKey({
    sellerId: tier2Seller._id,
    name: 'Demo Integration Key',
    scopes: ['listings:read', 'listings:write', 'listings:publish', 'imports:write'],
  }).catch(() => null);

  const CATEGORY_IMAGES = {
    Cameras: '/hero/rangefinder.webp',
    Watches: '/hero/chrono.webp',
    Sneakers: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80',
    'Guitars/Instruments': 'https://images.unsplash.com/photo-1510915361894-db8b60106cb1?auto=format&fit=crop&w=900&q=80',
    'Consoles/Games': '/hero/arcade.webp',
    Phones: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80',
  };
  const categories = Object.keys(CATEGORY_IMAGES);
  await Auction.deleteMany({ externalId: /^DEMO-AUTO-/ });
  const now = new Date();
  const docs = [];

  for (let i = 1; i <= 42; i += 1) {
    const cat = categories[i % categories.length];
    const isHouse = i % 7 === 0;
    const isHeld = i <= 3;
    const startsAt = new Date(now.getTime() - (i % 5) * 3600_000);
    const endsAt = await assignSpreadEndTime({
      startsAt,
      durationHours: 48 + (i % 4) * 12,
      endSpreadMinutes: 45,
      sellerId: (isHouse ? house._id : tier2Seller._id).toString(),
      timezone: 'UTC',
    });

    docs.push({
      sellerId: isHouse ? house._id : tier2Seller._id,
      externalId: `DEMO-AUTO-${i}-${Date.now()}`,
      source: isHouse ? 'house' : 'import',
      title: `${isHouse ? 'Official ' : ''}${cat.split('/')[0]} Lot #${i}`,
      description: `Automated demo lot #${i} in ${cat} with staggered ending time.`,
      category: cat,
      condition: 'good',
      images: [CATEGORY_IMAGES[cat] || '/hero/rangefinder.webp'],
      startPrice: 50 + i * 10,
      currentPrice: 50 + i * 10,
      minIncrement: 5,
      startsAt,
      endsAt,
      status: isHeld ? 'draft' : 'live',
      moderationStatus: isHeld ? 'held_automation' : 'live_ok',
      charityPercent: isHouse ? 10 : 0,
      featured: isHouse,
      sellerSnapshot: {
        sellerId: isHouse ? house._id : tier2Seller._id,
        displayName: isHouse ? 'BidFlow Official' : tier2Seller.name,
      },
    });
  }

  await Auction.insertMany(docs);

  if (connect) {
    console.log(`Seeded automation demo: ${docs.length} auctions, schedule ${schedule._id}`);
    await mongoose.disconnect();
  }

  return { count: docs.length, scheduleId: schedule._id };
}

if (require.main === module) {
  seedAutomationDemo({ connect: true }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { seedAutomationDemo };
