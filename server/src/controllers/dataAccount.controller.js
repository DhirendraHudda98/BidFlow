const User = require('../models/User');
const UserSettings = require('../models/UserSettings');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const Watchlist = require('../models/Watchlist');
const Notification = require('../models/Notification');
const SellerApplication = require('../models/SellerApplication');
const Session = require('../models/Session');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSecurityEmail } = require('../services/notify.service');
const { requireRecentReauth, writeSecurityAudit } = require('./security.controller');

const DELETION_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

const exportMyData = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [user, settings, auctions, bids, watchlist, notifications, applications] =
    await Promise.all([
      User.findById(userId),
      UserSettings.findOne({ userId }).lean(),
      Auction.find({ sellerId: userId })
        .select('title description category status currentPrice bidCount startsAt endsAt createdAt')
        .lean(),
      Bid.find({ bidderId: userId }).select('auctionId amount createdAt').lean(),
      Watchlist.find({ userId }).select('auctionId createdAt').lean(),
      Notification.find({ userId }).select('type message read createdAt').lean(),
      SellerApplication.find({ userId })
        .select('status submittedAt attemptNumber profileSnapshot documents.type documents.uploadedAt')
        .lean(),
    ]);

  await writeSecurityAudit(req, userId, 'account.data_exported');

  res.setHeader('Content-Disposition', 'attachment; filename="bidflow-data-export.json"');
  res.status(200).json({
    exportedAt: new Date().toISOString(),
    profile: user ? user.toJSON() : null,
    settings: settings || null,
    auctions,
    bids,
    watchlist,
    notifications,
    sellerApplications: applications,
  });
});

const scheduleAccountDeletion = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select(
    '+passwordHash +totpSecretEnc +backupCodeHashes +reauthAt'
  );
  await requireRecentReauth(user, req.body);

  if (req.body.confirm !== 'DELETE') {
    throw ApiError.badRequest('Type DELETE to confirm account deletion', undefined, 'CONFIRM_REQUIRED');
  }

  const activeBlocker = await Auction.findOne({
    status: 'live',
    $or: [{ sellerId: user._id }, { currentWinnerId: user._id }],
  })
    .select('_id title')
    .lean();

  if (activeBlocker) {
    throw ApiError.conflict(
      'Cannot schedule deletion while you have a live auction or are the winning bidder on a live auction',
      'ACTIVE_AUCTIONS_EXIST'
    );
  }

  const now = new Date();
  const scheduledFor = new Date(now.getTime() + DELETION_GRACE_MS);

  user.deletedAt = now;
  user.deletionScheduledFor = scheduledFor;
  await user.save();

  const filter = { userId: user._id, revokedAt: null };
  if (req.sessionId) {
    filter._id = { $ne: req.sessionId };
  }
  await Session.updateMany(filter, { $set: { revokedAt: now } });

  await writeSecurityAudit(req, user._id, 'account.deletion_scheduled', {
    after: { deletionScheduledFor: scheduledFor },
  });

  await sendSecurityEmail({
    user,
    subject: 'Account deletion scheduled',
    message: `Your BidFlow account is scheduled for deletion on ${scheduledFor.toUTCString()}. You can cancel this from Settings before that date.`,
  });

  res.status(200).json({
    ok: true,
    deletionScheduledFor: scheduledFor,
    user: user.toJSON(),
  });
});

const cancelAccountDeletion = asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { deletedAt: null, deletionScheduledFor: null } },
    { new: true }
  );

  await writeSecurityAudit(req, req.user._id, 'account.deletion_cancelled');

  res.status(200).json({ ok: true, user: user.toJSON() });
});

module.exports = {
  exportMyData,
  scheduleAccountDeletion,
  cancelAccountDeletion,
};
