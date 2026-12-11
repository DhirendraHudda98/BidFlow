const { z } = require('zod');
const PlatformSettings = require('../models/PlatformSettings');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const platformPatchSchema = z
  .object({
    antiSnipingWindowSec: z.number().int().min(10).max(600).optional(),
    antiSnipingExtensionSec: z.number().int().min(10).max(600).optional(),
    maxExtensions: z.number().int().min(0).max(100).optional(),
    minIncrementFloor: z.number().min(0.01).optional(),
    maxAuctionDurationDays: z.number().int().min(1).max(90).optional(),
    sellerCooldownDays: z.number().int().min(1).max(90).optional(),
    documentRetentionDays: z
      .object({
        approved: z.number().int().min(1).optional(),
        rejected: z.number().int().min(1).optional(),
      })
      .strict()
      .optional(),
    featureFlags: z
      .object({
        staff2FA: z.boolean().optional(),
        dualControlBusiness: z.boolean().optional(),
        firstListingReview: z.boolean().optional(),
        marketingEmails: z.boolean().optional(),
        signupOpen: z.boolean().optional(),
      })
      .strict()
      .optional(),
    maintenanceMode: z
      .object({
        enabled: z.boolean(),
        message: z.string().trim().max(300).optional(),
      })
      .strict()
      .optional(),
    platformFeePercent: z.number().min(0).max(50).optional(),
    version: z.number().int().min(0).optional(),
  })
  .strict();

async function ensurePlatformSettings() {
  let doc = await PlatformSettings.findOne({ key: 'global' });
  if (!doc) {
    doc = await PlatformSettings.create({ key: 'global' });
  }
  return doc;
}

const getPlatformSettings = asyncHandler(async (_req, res) => {
  const doc = await ensurePlatformSettings();
  res.status(200).json({ platformSettings: doc.toObject() });
});

const updatePlatformSettings = asyncHandler(async (req, res) => {
  const parsed = platformPatchSchema.parse(req.body);
  const current = await ensurePlatformSettings();
  const before = current.toObject();

  const { version, documentRetentionDays, featureFlags, maintenanceMode, ...rest } = parsed;
  const setFields = { ...rest };

  if (documentRetentionDays) {
    setFields.documentRetentionDays = {
      approved: documentRetentionDays.approved ?? current.documentRetentionDays.approved,
      rejected: documentRetentionDays.rejected ?? current.documentRetentionDays.rejected,
    };
  }
  if (featureFlags) {
    setFields.featureFlags = {
      ...current.featureFlags.toObject(),
      ...featureFlags,
    };
  }
  if (maintenanceMode) {
    setFields.maintenanceMode = {
      enabled: maintenanceMode.enabled,
      message: maintenanceMode.message ?? current.maintenanceMode.message,
    };
  }

  const filter = { key: 'global' };
  if (typeof version === 'number') {
    filter.version = version;
  }

  const updated = await PlatformSettings.findOneAndUpdate(
    filter,
    { $set: setFields, $inc: { version: 1 } },
    { new: true }
  );

  if (!updated) {
    throw ApiError.conflict('Platform settings were modified elsewhere, please reload', 'VERSION_CONFLICT');
  }

  await AuditLog.create({
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'platform.settings_updated',
    targetType: 'PlatformSettings',
    targetId: updated._id,
    before,
    after: updated.toObject(),
    ip: req.ip || '',
    userAgent: req.get('user-agent') || '',
  });

  res.status(200).json({ platformSettings: updated.toObject() });
});

module.exports = {
  getPlatformSettings,
  updatePlatformSettings,
};
