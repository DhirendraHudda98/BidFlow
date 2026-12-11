const crypto = require('crypto');
const env = require('../config/env');
const User = require('../models/User');
const StaffInvite = require('../models/StaffInvite');
const SellerApplication = require('../models/SellerApplication');
const Report = require('../models/Report');
const RiskFlag = require('../models/RiskFlag');
const Session = require('../models/Session');
const moderationService = require('../services/moderation.service');
const { sendEmail } = require('../services/notify.service');
const { PERMISSIONS } = require('../auth/permissions');
const { sha256Hex } = require('../utils/crypto');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');
const { assertNotSelf, assertNotLastAdmin } = require('../middleware/adminSecurity');

const getStaffOverview = asyncHandler(async (_req, res) => {
  const [staff, invites] = await Promise.all([
    User.find({ role: { $in: ['moderator', 'admin'] } })
      .select('name email role totpEnabled accountStatus permissionGrants permissionDenies createdAt')
      .sort({ role: 1, createdAt: 1 })
      .lean(),
    StaffInvite.find({ acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } })
      .populate('invitedBy', 'name')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const staffIds = staff.map((s) => s._id);
  const [appCounts, repCounts, riskCounts] = await Promise.all([
    SellerApplication.aggregate([
      { $match: { reviewedBy: { $in: staffIds } } },
      { $group: { _id: '$reviewedBy', count: { $sum: 1 } } },
    ]),
    Report.aggregate([
      { $match: { 'resolution.resolvedBy': { $in: staffIds } } },
      { $group: { _id: '$resolution.resolvedBy', count: { $sum: 1 } } },
    ]),
    RiskFlag.aggregate([
      { $match: { reviewedBy: { $in: staffIds } } },
      { $group: { _id: '$reviewedBy', count: { $sum: 1 } } },
    ]),
  ]);

  const toMap = (arr) => new Map(arr.map((r) => [r._id.toString(), r.count]));
  const appMap = toMap(appCounts);
  const repMap = toMap(repCounts);
  const riskMap = toMap(riskCounts);

  const items = staff.map((s) => {
    const id = s._id.toString();
    return {
      ...s,
      metrics: {
        applicationsReviewed: appMap.get(id) || 0,
        reportsResolved: repMap.get(id) || 0,
        riskReviewed: riskMap.get(id) || 0,
      },
    };
  });

  res.status(200).json({
    staff: items,
    invites,
    availablePermissions: Object.keys(PERMISSIONS),
  });
});

const createStaffInvite = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const name = String(req.body.name || '').trim();
  const role = req.body.role;

  if (!email || !['moderator', 'admin'].includes(role)) {
    throw ApiError.badRequest('Valid email and role (moderator/admin) required', undefined, 'INVALID_INVITE');
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const invite = await StaffInvite.create({
    email,
    name,
    role,
    tokenHash: sha256Hex(rawToken),
    invitedBy: req.user._id,
  });

  const inviteUrl = `${env.CLIENT_URL}/register?staffInvite=${encodeURIComponent(rawToken)}`;
  await sendEmail({
    to: email,
    subject: `You are invited to BidFlow Staff (${role})`,
    text: `Hi ${name || email},\n\nYou have been invited as a BidFlow ${role}. Accept your invite within 48 hours:\n${inviteUrl}`,
  });

  await recordAudit(req, {
    action: 'staff.invite_created',
    targetType: 'StaffInvite',
    targetId: invite._id,
    after: { email, role },
  });

  res.status(201).json({ invite });
});

const revokeStaffInvite = asyncHandler(async (req, res) => {
  const invite = await StaffInvite.findOneAndUpdate(
    { _id: req.params.id, acceptedAt: null, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );
  if (!invite) {
    throw ApiError.notFound('Invite not found or already used', 'INVITE_NOT_FOUND');
  }

  await recordAudit(req, {
    action: 'staff.invite_revoked',
    targetType: 'StaffInvite',
    targetId: invite._id,
    after: { email: invite.email },
  });

  res.status(200).json({ ok: true });
});

const updateStaffPermissions = asyncHandler(async (req, res) => {
  assertNotSelf(req, req.params.id);
  const target = await User.findById(req.params.id);
  if (!target || !['moderator', 'admin'].includes(target.role)) {
    throw ApiError.notFound('Staff member not found', 'STAFF_NOT_FOUND');
  }

  const validKeys = new Set(Object.keys(PERMISSIONS));
  const grants = (req.body.permissionGrants || []).filter((k) => validKeys.has(k));
  const denies = (req.body.permissionDenies || []).filter((k) => validKeys.has(k));

  const before = {
    permissionGrants: target.permissionGrants || [],
    permissionDenies: target.permissionDenies || [],
  };

  target.permissionGrants = grants;
  target.permissionDenies = denies;
  target.tokenVersion = (target.tokenVersion || 0) + 1;
  await target.save();

  await recordAudit(req, {
    action: 'staff.permissions_updated',
    targetType: 'User',
    targetId: target._id,
    before,
    after: { permissionGrants: grants, permissionDenies: denies },
  });

  res.status(200).json({ user: target.toJSON() });
});

const deactivateStaff = asyncHandler(async (req, res) => {
  assertNotSelf(req, req.params.id);
  const target = await User.findById(req.params.id);
  if (!target || !['moderator', 'admin'].includes(target.role)) {
    throw ApiError.notFound('Staff member not found', 'STAFF_NOT_FOUND');
  }
  await assertNotLastAdmin(target);

  const beforeRole = target.role;
  target.role = 'user';
  target.permissionGrants = [];
  target.permissionDenies = [];
  target.tokenVersion = (target.tokenVersion || 0) + 1;
  await target.save();

  await Session.updateMany(
    { userId: target._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  moderationService.invalidateUserSockets(req.app?.get('io'), target._id.toString());

  await recordAudit(req, {
    action: 'staff.deactivated',
    targetType: 'User',
    targetId: target._id,
    before: { role: beforeRole },
    after: { role: 'user' },
    reason: req.auditReason,
  });

  res.status(200).json({ user: target.toJSON() });
});

module.exports = {
  getStaffOverview,
  createStaffInvite,
  revokeStaffInvite,
  updateStaffPermissions,
  deactivateStaff,
};
