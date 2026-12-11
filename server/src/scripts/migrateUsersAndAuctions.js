const User = require('../models/User');
const Auction = require('../models/Auction');
const { connectDB, disconnectDB } = require('../config/db');
const env = require('../config/env');
const logger = require('../utils/logger');

/**
 * Idempotent migration for existing users and auctions:
 * - Users who already own auctions -> accountType: 'seller', sellerStatus: 'approved', legacyApproved: true
 * - Other existing users -> accountType: 'buyer', sellerStatus: null
 * - Legacy users without emailVerified set -> emailVerified: true so existing accounts continue working
 * - Auctions without moderationStatus/sellerSnapshot -> populated safely
 */
async function runMigration({ dryRun = false } = {}) {
  const sellerIdsRaw = await Auction.distinct('sellerId');
  const sellerIdSet = new Set(sellerIdsRaw.map((id) => id.toString()));

  const users = await User.find({});
  let sellersUpgraded = 0;
  let buyersUpdated = 0;
  let usersSkipped = 0;

  for (const user of users) {
    const isLegacySeller = sellerIdSet.has(user._id.toString());
    const needsSellerUpgrade =
      isLegacySeller &&
      (user.accountType !== 'seller' || user.sellerStatus !== 'approved');
    const needsDefaults =
      !user.accountStatus ||
      user.tokenVersion === undefined ||
      user.emailVerifiedAt === undefined;

    if (!needsSellerUpgrade && !needsDefaults) {
      usersSkipped += 1;
      continue;
    }

    if (isLegacySeller) {
      sellersUpgraded += 1;
      if (!dryRun) {
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              accountType: 'seller',
              sellerStatus: 'approved',
              legacyApproved: true,
              accountStatus: user.accountStatus || 'active',
              tokenVersion: user.tokenVersion ?? 0,
              emailVerified: true,
              emailVerifiedAt: user.emailVerifiedAt || new Date(),
            },
          }
        );
      }
    } else {
      buyersUpdated += 1;
      if (!dryRun) {
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              accountType: user.accountType || 'buyer',
              role: user.role || 'user',
              sellerStatus: user.accountType === 'seller' ? user.sellerStatus || 'unverified' : null,
              accountStatus: user.accountStatus || 'active',
              tokenVersion: user.tokenVersion ?? 0,
              emailVerified: user.emailVerified ?? true,
              emailVerifiedAt: user.emailVerifiedAt || new Date(),
            },
          }
        );
      }
    }
  }

  const auctions = await Auction.find({
    $or: [
      { moderationStatus: { $exists: false } },
      { 'sellerSnapshot.sellerId': { $exists: false } },
    ],
  }).populate('sellerId', 'name');

  let auctionsUpdated = 0;
  for (const auction of auctions) {
    auctionsUpdated += 1;
    if (!dryRun) {
      await Auction.updateOne(
        { _id: auction._id },
        {
          $set: {
            moderationStatus: auction.moderationStatus || 'live_ok',
            sellerSnapshot: {
              sellerId: auction.sellerId?._id || auction.sellerId,
              displayName: auction.sellerId?.name || 'Seller',
            },
          },
        }
      );
    }
  }

  return {
    dryRun,
    totalUsers: users.length,
    sellersUpgraded,
    buyersUpdated,
    usersSkipped,
    auctionsUpdated,
  };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  connectDB(env.MONGO_URI)
    .then(() => runMigration({ dryRun }))
    .then((report) => {
      logger.info(report, 'Migration summary');
      return disconnectDB();
    })
    .catch((err) => {
      logger.error({ err }, 'Migration failed');
      process.exit(1);
    });
}

module.exports = { runMigration };
