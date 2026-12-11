const User = require('../models/User');
const SellerApplication = require('../models/SellerApplication');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { can, listPermissionsFor } = require('../auth/permissions');
const {
  MAX_FILES_PER_APP,
  savePrivateDocument,
  deletePrivateDocument,
} = require('../services/document.service');
const { sendApplicationReceivedEmail } = require('../services/notify.service');

function sanitizeApplicationForApplicant(appDoc) {
  if (!appDoc) return null;
  const obj = typeof appDoc.toObject === 'function' ? appDoc.toObject() : { ...appDoc };
  obj.documents = (obj.documents || []).map((d) => ({
    _id: d._id,
    type: d.type,
    originalName: d.originalName,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    uploadedAt: d.uploadedAt,
  }));
  delete obj.internalNotes;
  return obj;
}

const getSellerProfile = asyncHandler(async (req, res) => {
  res.status(200).json({
    sellerProfile: req.user.sellerProfile || {},
    sellerStatus: req.user.sellerStatus,
    sellerCooldownUntil: req.user.sellerCooldownUntil,
    sellerSuspendedUntil: req.user.sellerSuspendedUntil,
  });
});

const updateSellerProfile = asyncHandler(async (req, res) => {
  if (req.user.accountType !== 'seller') {
    throw ApiError.forbidden('Switch to a seller account first');
  }

  const before = req.user.sellerProfile?.toObject?.() || req.user.sellerProfile || {};
  const updates = { sellerProfile: { ...before, ...req.body } };

  // Edge case: editing sellerProfile while pending resets status to needs_info for re-review
  let resetPending = false;
  if (req.user.sellerStatus === 'pending') {
    updates.sellerStatus = 'needs_info';
    resetPending = true;
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { new: true }
  );

  if (resetPending) {
    await SellerApplication.updateMany(
      { userId: req.user._id, status: 'pending' },
      {
        $set: {
          status: 'needs_info',
          decisionReason: 'Profile edited after submission; please review and resubmit.',
        },
      }
    );
  }

  res.status(200).json({
    sellerProfile: updated.sellerProfile,
    sellerStatus: updated.sellerStatus,
    permissions: listPermissionsFor(updated),
  });
});

const getSellerApplication = asyncHandler(async (req, res) => {
  const app = await SellerApplication.findOne({ userId: req.user._id }).sort({
    attemptNumber: -1,
    createdAt: -1,
  });
  res.status(200).json({ application: sanitizeApplicationForApplicant(app) });
});

async function getOrCreateEditableApplication(userId) {
  let app = await SellerApplication.findOne({
    userId,
    status: { $in: ['draft', 'pending', 'needs_info'] },
  }).sort({ attemptNumber: -1 });

  if (!app) {
    const last = await SellerApplication.findOne({ userId }).sort({ attemptNumber: -1 });
    const nextAttempt = last ? last.attemptNumber + 1 : 1;
    app = await SellerApplication.create({
      userId,
      status: 'draft',
      attemptNumber: nextAttempt,
    });
  }
  return app;
}

const uploadDocument = asyncHandler(async (req, res) => {
  if (req.user.accountType !== 'seller') {
    throw ApiError.forbidden('Only seller accounts can upload verification documents');
  }
  if (!req.user.emailVerified) {
    throw ApiError.forbidden('Verify your email before uploading documents');
  }
  if (!req.file) {
    throw ApiError.badRequest('File is required', undefined, 'FILE_REQUIRED');
  }

  const docType = req.body.type;
  const app = await getOrCreateEditableApplication(req.user._id);
  if (app.documents.length >= MAX_FILES_PER_APP) {
    throw ApiError.badRequest(
      `Maximum ${MAX_FILES_PER_APP} documents allowed per application`,
      undefined,
      'TOO_MANY_FILES'
    );
  }

  const saved = savePrivateDocument(req.file.buffer, req.file.originalname);
  app.documents.push({
    type: docType,
    ...saved,
    uploadedAt: new Date(),
  });
  await app.save();

  res.status(201).json({ application: sanitizeApplicationForApplicant(app) });
});

const deleteDocument = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const app = await SellerApplication.findOne({
    userId: req.user._id,
    status: { $in: ['draft', 'pending', 'needs_info'] },
    'documents._id': id,
  });

  if (!app) {
    throw ApiError.notFound('Editable document not found', 'DOCUMENT_NOT_FOUND');
  }

  const doc = app.documents.id(id);
  deletePrivateDocument(doc.storageKey);
  doc.deleteOne();
  await app.save();

  res.status(200).json({ application: sanitizeApplicationForApplicant(app) });
});

const submitApplication = asyncHandler(async (req, res) => {
  const isResubmit = req.user.sellerStatus === 'needs_info';
  if (!isResubmit && !can(req.user, 'seller:apply')) {
    throw ApiError.forbidden(
      'You cannot submit a seller verification application in your current state',
      'SELLER_APPLY_FORBIDDEN'
    );
  }

  if (!req.user.sellerProfile?.displayName || !req.user.sellerProfile?.country) {
    throw ApiError.badRequest(
      'Complete your seller display name and country before submitting',
      undefined,
      'INCOMPLETE_PROFILE'
    );
  }

  const app = await SellerApplication.findOne({
    userId: req.user._id,
    status: { $in: ['draft', 'needs_info'] },
  }).sort({ attemptNumber: -1 });

  if (!app || app.documents.length === 0) {
    throw ApiError.badRequest(
      'Upload at least one verification document before submitting',
      undefined,
      'DOCUMENTS_REQUIRED'
    );
  }

  app.status = 'pending';
  app.submittedAt = new Date();
  app.profileSnapshot = req.user.sellerProfile.toObject
    ? req.user.sellerProfile.toObject()
    : req.user.sellerProfile;
  app.version += 1;
  await app.save();

  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { sellerStatus: 'pending' } },
    { new: true }
  );

  await Notification.create({
    userId: req.user._id,
    type: 'seller_application_received',
    auctionId: app._id,
    message: 'Your seller verification application has been received and is under review.',
  });

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'seller.application_submitted',
    targetType: 'SellerApplication',
    targetId: app._id.toString(),
    after: { attemptNumber: app.attemptNumber, docCount: app.documents.length },
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  await sendApplicationReceivedEmail({ user: updatedUser });

  res.status(200).json({
    application: sanitizeApplicationForApplicant(app),
    user: updatedUser.toJSON(),
    permissions: listPermissionsFor(updatedUser),
  });
});

const withdrawApplication = asyncHandler(async (req, res) => {
  const app = await SellerApplication.findOne({
    userId: req.user._id,
    status: { $in: ['pending', 'needs_info'] },
  }).sort({ attemptNumber: -1 });

  if (!app) {
    throw ApiError.notFound('No active application to withdraw', 'APPLICATION_NOT_FOUND');
  }

  app.status = 'withdrawn';
  app.version += 1;
  await app.save();

  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { sellerStatus: 'unverified' } },
    { new: true }
  );

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'seller.application_withdrawn',
    targetType: 'SellerApplication',
    targetId: app._id.toString(),
    ip: req.ip || '',
    userAgent: req.headers['user-agent'] || '',
  });

  res.status(200).json({
    application: sanitizeApplicationForApplicant(app),
    user: updatedUser.toJSON(),
    permissions: listPermissionsFor(updatedUser),
  });
});

module.exports = {
  getSellerProfile,
  updateSellerProfile,
  getSellerApplication,
  uploadDocument,
  deleteDocument,
  submitApplication,
  withdrawApplication,
};
