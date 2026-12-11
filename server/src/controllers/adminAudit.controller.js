const AuditLog = require('../models/AuditLog');
const { can } = require('../auth/permissions');
const asyncHandler = require('../utils/asyncHandler');

const listAuditLogs = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
  const skip = (page - 1) * limit;

  const filter = {};
  if (!can(req.user, 'audit:viewAll')) {
    filter.actorId = req.user._id;
  } else if (req.query.actorId) {
    filter.actorId = String(req.query.actorId);
  }

  if (req.query.action) filter.action = { $regex: String(req.query.action), $options: 'i' };
  if (req.query.targetType) filter.targetType = String(req.query.targetType);
  if (req.query.requestId) filter.requestId = String(req.query.requestId);
  if (req.query.q) filter.reason = { $regex: String(req.query.q), $options: 'i' };

  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = new Date(String(req.query.from));
    if (req.query.to) filter.createdAt.$lte = new Date(String(req.query.to));
  }

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  res.status(200).json({ items, page, limit, total });
});

module.exports = {
  listAuditLogs,
};
