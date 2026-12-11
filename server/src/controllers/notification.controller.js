const Notification = require('../models/Notification');
const asyncHandler = require('../utils/asyncHandler');

const list = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Notification.countDocuments({ userId: req.user._id }),
    Notification.countDocuments({ userId: req.user._id, readAt: null }),
  ]);

  res.status(200).json({ items, unreadCount, page, limit, total });
});

const markRead = asyncHandler(async (req, res) => {
  const { notificationIds } = req.body || {};
  const filter = { userId: req.user._id, readAt: null };
  if (Array.isArray(notificationIds) && notificationIds.length > 0) {
    filter._id = { $in: notificationIds };
  }

  const result = await Notification.updateMany(filter, { $set: { readAt: new Date() } });
  res.status(200).json({ ok: true, modifiedCount: result.modifiedCount });
});

module.exports = { list, markRead };
