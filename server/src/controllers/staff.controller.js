const SellerApplication = require('../models/SellerApplication');
const User = require('../models/User');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const {
  readPrivateDocument,
  signDocumentStreamParams,
  verifyDocumentStreamSignature,
} = require('../services/document.service');
const { sendSellerDecisionEmail } = require('../services/notify.service');
const moderationService = require('../services/moderation.service');
const { can } = require('../auth/permissions');

const CLAIM_TTL_MS = 30 * 60 * 1000;

function sanitizeAppForStaff(appDoc) {
  const obj = typeof appDoc.toObject === 'function' ? appDoc.toObject() : { ...appDoc };
  obj.documents = (obj.documents || []).map((d) => ({
    _id: d._id,
    type: d.type,
    originalName: d.originalName,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    uploadedAt: d.uploadedAt,
  }));
  return obj;
}

const listApplications = asyncHandler(async (req, res) => {
  const { status, assignedToMe, country, businessType, q, sort = 'oldest', page = 1, limit = 20 } =
    req.query;

  const filter = { status: status || { $ne: 'draft' } };
  if (assignedToMe === 'true') {
    filter.assignedTo = req.user._id;
    filter.claimExpiresAt = { $gt: new Date() };
  }
  if (country) filter['profileSnapshot.country'] = country;
  if (businessType) filter['profileSnapshot.businessType'] = businessType;

  if (q && q.trim()) {
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchedUsers = await User.find({
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ],
    }).select('_id');
    filter.userId = { $in: matchedUsers.map((u) => u._id) };
  }

  const sortOrder = sort === 'newest' ? { submittedAt: -1 } : { submittedAt: 1 };
  const skip = (Number(page) - 1) * Number(limit);

  const [items, total, pendingCount, approvedCount, rejectedCount, oldestPending, reviewedApps] =
    await Promise.all([
      SellerApplication.find(filter)
        .populate('userId', 'name email createdAt emailVerified sellerStatus')
        .populate('assignedTo', 'name email')
        .sort(sortOrder)
        .skip(skip)
        .limit(Number(limit)),
      SellerApplication.countDocuments(filter),
      SellerApplication.countDocuments({ status: 'pending' }),
      SellerApplication.countDocuments({ status: 'approved' }),
      SellerApplication.countDocuments({ status: 'rejected' }),
      SellerApplication.findOne({ status: 'pending' }).sort({ submittedAt: 1 }).select('submittedAt'),
      SellerApplication.find({ status: { $in: ['approved', 'rejected'] }, reviewedAt: { $ne: null } })
        .select('submittedAt reviewedAt')
        .limit(100),
    ]);

  let avgReviewHours = 0;
  if (reviewedApps.length > 0) {
    const totalMs = reviewedApps.reduce(
      (acc, a) => acc + Math.max(0, new Date(a.reviewedAt) - new Date(a.submittedAt)),
      0
    );
    avgReviewHours = Math.round((totalMs / reviewedApps.length / 3600000) * 10) / 10;
  }

  const totalDecided = approvedCount + rejectedCount;
  const approvalRate = totalDecided > 0 ? Math.round((approvedCount / totalDecided) * 100) : 0;

  res.status(200).json({
    items: items.map(sanitizeAppForStaff),
    page: Number(page),
    limit: Number(limit),
    total,
    stats: {
      pendingCount,
      avgReviewHours,
      approvalRate,
      oldestPendingAt: oldestPending?.submittedAt || null,
    },
  });
});

const getApplicationDetail = asyncHandler(async (req, res) => {
  const app = await SellerApplication.findById(req.params.id)
    .populate('userId', 'name email createdAt emailVerified sellerStatus accountType')
    .populate('assignedTo', 'name email')
    .populate('reviewedBy', 'name email');

  if (!app) {
    throw ApiError.notFound('Application not found', 'APPLICATION_NOT_FOUND');
  }

  const pastAttempts = await SellerApplication.find({
    userId: app.userId._id,
    _id: { $ne: app._id },
  })
    .select('status attemptNumber submittedAt reviewedAt decisionReason')
    .sort({ attemptNumber: -1 });

  res.status(200).json({
    application: sanitizeAppForStaff(app),
    pastAttempts,
  });
});

const claimApplication = asyncHandler(async (req, res) => {
  const app = await SellerApplication.findById(req.params.id);
  if (!app) {
    throw ApiError.notFound('Application not found', 'APPLICATION_NOT_FOUND');
  }
  if (app.userId.equals(req.user._id)) {
    throw ApiError.forbidden('You cannot review your own application', 'CONFLICT_OF_INTEREST');
  }

  const now = new Date();
  const claimed = await SellerApplication.findOneAndUpdate(
    {
      _id: app._id,
      status: 'pending',
      $or: [
        { assignedTo: null },
        { assignedTo: req.user._id },
        { claimExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        assignedTo: req.user._id,
        claimExpiresAt: new Date(now.getTime() + CLAIM_TTL_MS),
      },
    },
    { new: true }
  ).populate('assignedTo', 'name email');

  if (!claimed) {
    throw ApiError.conflict('Application is currently claimed by another reviewer', 'ALREADY_CLAIMED');
  }

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'seller.application_claimed',
    targetType: 'SellerApplication',
    targetId: claimed._id.toString(),
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(200).json({ application: sanitizeAppForStaff(claimed) });
});

const decideApplication = asyncHandler(async (req, res) => {
  const { decision, reason = '', requiredDocumentTypes = [], version } = req.body;

  if ((decision === 'rejected' || decision === 'needs_info') && !reason.trim()) {
    throw ApiError.badRequest(
      'A reason is required when rejecting or requesting more info',
      undefined,
      'REASON_REQUIRED'
    );
  }

  const existing = await SellerApplication.findById(req.params.id);
  if (!existing) {
    throw ApiError.notFound('Application not found', 'APPLICATION_NOT_FOUND');
  }
  if (existing.userId.equals(req.user._id)) {
    throw ApiError.forbidden('You cannot decide your own application', 'CONFLICT_OF_INTEREST');
  }

  // Optimistic locking + conditional status:'pending' prevents concurrent double-decisions
  const updatedApp = await SellerApplication.findOneAndUpdate(
    {
      _id: existing._id,
      status: 'pending',
      version,
    },
    {
      $set: {
        status: decision,
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
        decisionReason: reason.trim(),
        requiredDocumentTypes,
      },
      $inc: { version: 1 },
    },
    { new: true }
  );

  if (!updatedApp) {
    throw ApiError.conflict(
      'Application was already decided or modified by another reviewer',
      'ALREADY_DECIDED'
    );
  }

  const userUpdates = { sellerStatus: decision };
  if (decision === 'rejected') {
    userUpdates.sellerCooldownUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  } else if (decision === 'approved') {
    userUpdates.sellerCooldownUntil = null;
  }

  const applicant = await User.findByIdAndUpdate(
    updatedApp.userId,
    { $set: userUpdates },
    { new: true }
  );

  const notifMap = {
    approved: {
      type: 'seller_approved',
      message: 'Your seller verification was approved! You can now publish auctions.',
    },
    rejected: {
      type: 'seller_rejected',
      message: `Your seller verification was not approved: ${reason.trim()}`,
    },
    needs_info: {
      type: 'seller_needs_info',
      message: `More info requested for your seller application: ${reason.trim()}`,
    },
  };

  await Notification.create({
    userId: applicant._id,
    type: notifMap[decision].type,
    auctionId: updatedApp._id,
    message: notifMap[decision].message,
  });

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: `seller.${decision}`,
    targetType: 'SellerApplication',
    targetId: updatedApp._id.toString(),
    before: { status: 'pending', version },
    after: { status: decision, version: updatedApp.version },
    reason: reason.trim(),
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  await sendSellerDecisionEmail({ user: applicant, decision, reason: reason.trim() });

  res.status(200).json({ application: sanitizeAppForStaff(updatedApp) });
});

const addNote = asyncHandler(async (req, res) => {
  const app = await SellerApplication.findByIdAndUpdate(
    req.params.id,
    {
      $push: {
        internalNotes: {
          authorId: req.user._id,
          authorName: req.user.name,
          note: req.body.note,
          createdAt: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!app) {
    throw ApiError.notFound('Application not found', 'APPLICATION_NOT_FOUND');
  }

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'seller.note_added',
    targetType: 'SellerApplication',
    targetId: app._id.toString(),
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(201).json({ application: sanitizeAppForStaff(app) });
});

const getSignedDocumentUrl = asyncHandler(async (req, res) => {
  const { docId } = req.params;
  const app = await SellerApplication.findOne({ 'documents._id': docId });
  if (!app) {
    throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const { exp, sig } = signDocumentStreamParams(docId, req.user._id.toString(), 60);

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'document.viewed',
    targetType: 'Document',
    targetId: docId,
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(200).json({
    url: `/api/staff/documents/${docId}/stream?uid=${req.user._id}&exp=${exp}&sig=${sig}`,
    expiresIn: 60,
  });
});

const streamDocument = asyncHandler(async (req, res) => {
  const { docId } = req.params;
  const { uid, exp, sig } = req.query;

  if (!verifyDocumentStreamSignature(docId, uid, exp, sig)) {
    throw ApiError.unauthorized('Signed document URL is invalid or expired', 'INVALID_SIGNATURE');
  }

  const app = await SellerApplication.findOne({ 'documents._id': docId });
  if (!app) {
    throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const doc = app.documents.id(docId);
  const buffer = readPrivateDocument(doc.storageKey);

  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(buffer);
});

const suspendSeller = asyncHandler(async (req, res) => {
  const { days = 7, permanent = false, reason } = req.body;
  if (!can(req.user, 'seller:suspend', { days, permanent })) {
    throw ApiError.forbidden(
      'Moderators can only apply temporary suspensions up to 7 days',
      'FORBIDDEN'
    );
  }
  const user = await moderationService.suspendSeller({
    targetUserId: req.params.id,
    actor: req.user,
    days,
    permanent,
    reason,
    io: req.app.get('io'),
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ user: user.toJSON() });
});

const reinstateSeller = asyncHandler(async (req, res) => {
  if (!can(req.user, 'seller:revoke')) {
    throw ApiError.forbidden('Only admins can lift suspensions', 'FORBIDDEN');
  }
  const user = await moderationService.reinstateSeller({
    targetUserId: req.params.id,
    actor: req.user,
    reason: req.body?.reason,
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ user: user.toJSON() });
});

const hideAuction = asyncHandler(async (req, res) => {
  const auction = await moderationService.moderateAuction({
    auctionId: req.params.id,
    actor: req.user,
    hide: true,
    reason: req.body.reason,
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ auction });
});

const unhideAuction = asyncHandler(async (req, res) => {
  const auction = await moderationService.moderateAuction({
    auctionId: req.params.id,
    actor: req.user,
    hide: false,
    reason: req.body?.reason || '',
    reqMeta: { ip: req.ip, userAgent: req.headers['user-agent'] },
  });
  res.status(200).json({ auction });
});

module.exports = {
  listApplications,
  getApplicationDetail,
  claimApplication,
  decideApplication,
  addNote,
  getSignedDocumentUrl,
  streamDocument,
  suspendSeller,
  reinstateSeller,
  hideAuction,
  unhideAuction,
};
