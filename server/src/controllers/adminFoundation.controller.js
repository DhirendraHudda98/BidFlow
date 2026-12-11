const env = require('../config/env');
const ApprovalRequest = require('../models/ApprovalRequest');
const PlatformSettings = require('../models/PlatformSettings');
const { listPermissionsFor } = require('../auth/permissions');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');

const getAdminMe = asyncHandler(async (req, res) => {
  const platform = await PlatformSettings.findOne({ key: 'global' }).lean();
  res.status(200).json({
    user: req.user.toJSON(),
    permissions: listPermissionsFor(req.user),
    staffSessionMeta: req.staffSessionMeta || null,
    flags: {
      dualControl: Boolean(platform?.featureFlags?.dualControl),
      staff2FA: Boolean(platform?.featureFlags?.staff2FA),
      maintenanceEnabled: Boolean(platform?.maintenanceMode?.enabled),
    },
    environment: env.NODE_ENV,
  });
});

const listApprovals = asyncHandler(async (req, res) => {
  await ApprovalRequest.updateMany(
    { status: 'pending', expiresAt: { $lte: new Date() } },
    { $set: { status: 'expired' } }
  );

  const status = req.query.status || 'pending';
  const filter = status === 'all' ? {} : { status };
  const items = await ApprovalRequest.find(filter)
    .populate('requestedBy', 'name email role')
    .populate('approvedBy', 'name email role')
    .sort({ createdAt: -1 })
    .limit(50);

  res.status(200).json({ items });
});

const createApproval = asyncHandler(async (req, res) => {
  const { action, targetType, targetId, payload = {} } = req.body;
  const doc = await ApprovalRequest.create({
    action,
    targetType,
    targetId,
    payload,
    reason: req.auditReason,
    requestedBy: req.user._id,
  });

  await recordAudit(req, {
    action: 'approval.requested',
    targetType,
    targetId,
    after: { approvalId: doc._id, action, payload },
    reason: req.auditReason,
  });

  res.status(201).json({ approval: doc });
});

const decideApproval = asyncHandler(async (req, res) => {
  const { decision, note = '' } = req.body;
  const approval = await ApprovalRequest.findById(req.params.id);
  if (!approval) {
    throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');
  }
  if (approval.status !== 'pending') {
    throw ApiError.conflict(`Approval request is already ${approval.status}`, 'APPROVAL_NOT_PENDING');
  }
  if (new Date(approval.expiresAt).getTime() <= Date.now()) {
    approval.status = 'expired';
    await approval.save();
    throw ApiError.conflict('Approval request has expired', 'APPROVAL_EXPIRED');
  }
  if (approval.requestedBy.toString() === req.user._id.toString()) {
    throw ApiError.forbidden(
      'Requester cannot approve or reject their own four-eyes request',
      'SELF_APPROVAL_FORBIDDEN'
    );
  }

  approval.status = decision === 'approve' ? 'approved' : 'rejected';
  approval.approvedBy = req.user._id;
  approval.decidedAt = new Date();
  approval.decisionNote = note;
  await approval.save();

  await recordAudit(req, {
    action: decision === 'approve' ? 'approval.approved' : 'approval.rejected',
    targetType: approval.targetType,
    targetId: approval.targetId,
    after: { approvalId: approval._id, action: approval.action, decision },
    reason: note || approval.reason,
  });

  res.status(200).json({ approval });
});

module.exports = {
  getAdminMe,
  listApprovals,
  createApproval,
  decideApproval,
};
