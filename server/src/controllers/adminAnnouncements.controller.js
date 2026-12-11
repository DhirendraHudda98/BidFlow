const Announcement = require('../models/Announcement');
const User = require('../models/User');
const UserSettings = require('../models/UserSettings');
const Notification = require('../models/Notification');
const { sendEmail } = require('../services/notify.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');

const listAnnouncements = asyncHandler(async (_req, res) => {
  const items = await Announcement.find({})
    .populate('createdBy', 'name role')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.status(200).json({ items });
});

const createAnnouncement = asyncHandler(async (req, res) => {
  const {
    title,
    body,
    audience = 'all',
    channels = { inAppNotification: true, email: false, inAppBanner: false },
    critical = false,
    scheduledFor = null,
  } = req.body;

  if (!title || !body) {
    throw ApiError.badRequest('Title and body are required', undefined, 'INVALID_ANNOUNCEMENT');
  }

  // Rate limit: max 3 broadcasts per 24h
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentCount = await Announcement.countDocuments({
    status: { $in: ['sent', 'scheduled'] },
    createdAt: { $gte: since },
  });
  if (recentCount >= 3) {
    throw ApiError.tooManyRequests('Maximum 3 announcements per 24 hours', 'ANNOUNCEMENT_RATE_LIMIT');
  }

  const userFilter = { accountStatus: 'active' };
  if (audience === 'buyers') userFilter.accountType = 'buyer';
  else if (audience === 'sellers') userFilter.accountType = 'seller';
  else if (audience === 'staff') userFilter.role = { $in: ['moderator', 'admin'] };

  const targetUsers = await User.find(userFilter).select('_id email name').lean();

  let optedOutIds = new Set();
  if (!critical) {
    const optOutDocs = await UserSettings.find({
      userId: { $in: targetUsers.map((u) => u._id) },
      'notifications.events.marketing.inApp': false,
    })
      .select('userId')
      .lean();
    optedOutIds = new Set(optOutDocs.map((d) => d.userId.toString()));
  }

  const recipients = critical
    ? targetUsers
    : targetUsers.filter((u) => !optedOutIds.has(u._id.toString()));

  const isScheduled = Boolean(scheduledFor && new Date(scheduledFor).getTime() > Date.now());

  const announcement = await Announcement.create({
    title: String(title).trim(),
    body: String(body).trim(),
    audience,
    channels,
    critical: Boolean(critical),
    status: isScheduled ? 'scheduled' : 'sent',
    scheduledFor: isScheduled ? new Date(scheduledFor) : null,
    sentAt: isScheduled ? null : new Date(),
    stats: {
      targetCount: recipients.length,
      sentCount: isScheduled ? 0 : recipients.length,
      failedCount: 0,
    },
    createdBy: req.user._id,
  });

  if (!isScheduled && recipients.length > 0 && channels?.inAppNotification !== false) {
    await Notification.insertMany(
      recipients.map((u) => ({
        userId: u._id,
        type: 'announcement',
        message: `${announcement.title}: ${announcement.body}`,
      }))
    );
  }

  if (!isScheduled && channels?.email && recipients.length > 0) {
    Promise.all(
      recipients.map((u) =>
        sendEmail({
          to: u.email,
          subject: announcement.title,
          text: announcement.body,
        })
      )
    ).catch(() => {});
  }

  await recordAudit(req, {
    action: isScheduled ? 'announcement.scheduled' : 'announcement.sent',
    targetType: 'Announcement',
    targetId: announcement._id,
    after: { audience, critical: Boolean(critical), targetCount: recipients.length },
  });

  res.status(201).json({ announcement });
});

const cancelAnnouncement = asyncHandler(async (req, res) => {
  const announcement = await Announcement.findOneAndUpdate(
    { _id: req.params.id, status: 'scheduled' },
    { $set: { status: 'cancelled' } },
    { new: true }
  );
  if (!announcement) {
    throw ApiError.notFound('Scheduled announcement not found', 'ANNOUNCEMENT_NOT_FOUND');
  }

  await recordAudit(req, {
    action: 'announcement.cancelled',
    targetType: 'Announcement',
    targetId: announcement._id,
  });

  res.status(200).json({ announcement });
});

module.exports = {
  listAnnouncements,
  createAnnouncement,
  cancelAnnouncement,
};
