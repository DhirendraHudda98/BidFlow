const crypto = require('crypto');
const Auction = require('../models/Auction');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const ImportBatch = require('../models/ImportBatch');
const Notification = require('../models/Notification');
const { createImportBatch, processImportBatch } = require('../automation/import.service');
const { recordAudit } = require('../utils/audit');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const listHeldAutomation = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
  const filter = { moderationStatus: 'held_automation' };

  const [auctions, total] = await Promise.all([
    Auction.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('sellerId', 'name email automationTier automationStats isHouseAccount')
      .populate('importBatchId', 'source stats createdAt')
      .lean(),
    Auction.countDocuments(filter),
  ]);

  res.status(200).json({ auctions, total, page, limit });
});

const decideHeldAutomation = asyncHandler(async (req, res) => {
  const { auctionIds, decision, reason } = req.body;
  const auctions = await Auction.find({
    _id: { $in: auctionIds },
    moderationStatus: 'held_automation',
  });

  if (auctions.length === 0) {
    throw ApiError.notFound('No held automation listings found', 'NO_HELD_LISTINGS');
  }

  for (const a of auctions) {
    // Conflict-of-interest guard: staff cannot approve their own listings
    if (decision === 'approve' && a.sellerId.equals(req.user._id)) {
      throw ApiError.forbidden('Cannot approve your own listing', 'CONFLICT_OF_INTEREST');
    }
  }

  const updatedIds = [];
  for (const a of auctions) {
    if (decision === 'approve') {
      a.moderationStatus = 'live_ok';
      await a.save();
      await User.updateOne(
        { _id: a.sellerId },
        { $inc: { 'automationStats.approvedAutomatedListings': 1 } }
      );
      await Notification.create({
        userId: a.sellerId,
        type: 'automation_update',
        message: `Your listing "${a.title}" passed review and is ready.`,
        auctionId: a._id,
      });
    } else {
      a.moderationStatus = 'hidden';
      a.status = 'cancelled';
      a.hiddenReason = reason;
      a.hiddenBy = req.user._id;
      await a.save();
      await User.updateOne(
        { _id: a.sellerId },
        { $inc: { 'automationStats.rejectedAutomatedListings': 1 } }
      );
      await Notification.create({
        userId: a.sellerId,
        type: 'automation_update',
        message: `Your listing "${a.title}" was rejected: ${reason}`,
        auctionId: a._id,
      });
    }
    updatedIds.push(a._id.toString());
  }

  await recordAudit(req, {
    action: decision === 'approve' ? 'automation.held_approved' : 'automation.held_rejected',
    targetType: 'auction',
    targetId: updatedIds[0],
    after: { count: updatedIds.length, auctionIds: updatedIds, decision },
    reason,
  });

  res.status(200).json({ count: updatedIds.length, decision, auctionIds: updatedIds });
});

const updateSellerTier = asyncHandler(async (req, res) => {
  const { tier, reason } = req.body;
  const seller = await User.findById(req.params.id);
  if (!seller) {
    throw ApiError.notFound('Seller not found', 'USER_NOT_FOUND');
  }

  const beforeTier = seller.automationTier || 0;
  seller.automationTier = tier;
  await seller.save();

  await Notification.create({
    userId: seller._id,
    type: 'automation_update',
    message: reason || `Your automation tier was updated from Tier ${beforeTier} to Tier ${tier}.`,
  });

  await recordAudit(req, {
    action: 'automation.tier_updated',
    targetType: 'user',
    targetId: seller._id.toString(),
    before: { automationTier: beforeTier },
    after: { automationTier: tier },
    reason,
  });

  res.status(200).json({ userId: seller._id, automationTier: seller.automationTier });
});

const pauseSellerAutomation = asyncHandler(async (req, res) => {
  const { paused, hours = 24, reason = '' } = req.body;
  const seller = await User.findById(req.params.id);
  if (!seller) {
    throw ApiError.notFound('Seller not found', 'USER_NOT_FOUND');
  }

  seller.automationPausedUntil = paused ? new Date(Date.now() + hours * 3600 * 1000) : null;
  seller.automationPauseReason = paused ? reason || 'Paused by administrator' : '';
  await seller.save();

  await Notification.create({
    userId: seller._id,
    type: 'automation_update',
    message: paused
      ? `Your automated listing tools were paused: ${seller.automationPauseReason}`
      : 'Your automated listing tools have been re-enabled.',
  });

  await recordAudit(req, {
    action: paused ? 'automation.seller_paused' : 'automation.seller_resumed',
    targetType: 'user',
    targetId: seller._id.toString(),
    after: { automationPausedUntil: seller.automationPausedUntil },
    reason: reason || (paused ? 'Paused seller automation' : 'Resumed seller automation'),
  });

  res.status(200).json({
    userId: seller._id,
    automationPausedUntil: seller.automationPausedUntil,
    automationPauseReason: seller.automationPauseReason,
  });
});

const toggleAutomationKillSwitch = asyncHandler(async (req, res) => {
  const killSwitch = Boolean(req.body.killSwitch);
  const reason = String(req.body.reason || '').trim();

  const platform = await PlatformSettings.findOneAndUpdate(
    { key: 'global' },
    {
      $set: {
        'automation.killSwitch': killSwitch,
        'automation.killSwitchReason': killSwitch ? reason || 'Emergency stop' : '',
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  await recordAudit(req, {
    action: 'automation.kill_switch',
    targetType: 'platform_settings',
    targetId: 'global',
    after: { killSwitch, killSwitchReason: platform.automation.killSwitchReason },
    reason: reason || (killSwitch ? 'Activated automation kill switch' : 'Cleared automation kill switch'),
  });

  res.status(200).json({ automation: platform.automation });
});

const getAutomationAnalytics = asyncHandler(async (_req, res) => {
  const [heldCount, totalBatches, platform] = await Promise.all([
    Auction.countDocuments({ moderationStatus: 'held_automation' }),
    ImportBatch.countDocuments({}),
    PlatformSettings.findOne({ key: 'global' }).select('automation').lean(),
  ]);

  res.status(200).json({
    heldCount,
    totalBatches,
    automation: platform?.automation || { enabled: true, killSwitch: false },
  });
});

const getOrCreateHouseAccount = async () => {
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
  return house;
};

const ensureHouseAccount = asyncHandler(async (req, res) => {
  const house = await getOrCreateHouseAccount();
  res.status(200).json({ houseAccount: house });
});

const importHouseLots = asyncHandler(async (req, res) => {
  const house = await getOrCreateHouseAccount();
  const { rows, featured = false } = req.body;
  const created = await createImportBatch({
    seller: house,
    createdBy: req.user._id,
    source: 'json',
    rows,
    options: { mode: 'draft', duplicatePolicy: 'update' },
  });
  const processed = await processImportBatch(created.batch._id, house, { req });
  if (featured) {
    await Auction.updateMany(
      { importBatchId: processed._id, sellerId: house._id },
      { $set: { featured: true } }
    );
  }
  res.status(201).json({ batch: processed, houseAccountId: house._id });
});

module.exports = {
  listHeldAutomation,
  decideHeldAutomation,
  updateSellerTier,
  pauseSellerAutomation,
  toggleAutomationKillSwitch,
  getAutomationAnalytics,
  ensureHouseAccount,
  importHouseLots,
};
