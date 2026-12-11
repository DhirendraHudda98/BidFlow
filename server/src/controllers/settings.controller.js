const { z } = require('zod');
const UserSettings = require('../models/UserSettings');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { can } = require('../auth/permissions');
const {
  ALLOWED_MULTIPLIERS,
  LOCKED_NOTIFICATION_EVENTS,
  buildDefaultSettings,
  mergeSettingsWithDefaults,
} = require('../config/defaultSettings');

const SECTION_PERMISSIONS = {
  preferences: 'settings:preferences',
  privacy: 'settings:privacy',
  notifications: 'settings:notifications',
  bidding: 'settings:bidding',
  seller: 'settings:seller',
  staff: 'settings:staff',
};

const RESERVED_SLUGS = new Set([
  'admin',
  'staff',
  'api',
  'auth',
  'settings',
  'seller',
  'sellers',
  'buyer',
  'bidflow',
  'support',
  'help',
  'auctions',
  'login',
  'register',
  'dashboard',
  'onboarding',
  'watchlist',
  'notifications',
]);

const channelSchema = z
  .object({
    inApp: z.boolean(),
    email: z.boolean(),
    push: z.boolean(),
  })
  .strict();

const sectionSchemas = {
  preferences: z
    .object({
      theme: z.enum(['system', 'light', 'dark']).optional(),
      language: z.string().trim().min(2).max(10).optional(),
      timezone: z.string().trim().min(1).max(60).optional(),
      currencyDisplay: z.string().trim().min(3).max(5).optional(),
      dateFormat: z.string().trim().min(2).max(24).optional(),
      density: z.enum(['comfortable', 'compact']).optional(),
      reducedMotion: z.enum(['system', 'on', 'off']).optional(),
      soundEnabled: z.boolean().optional(),
      autoplayHero: z.boolean().optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),

  privacy: z
    .object({
      showFullBidderName: z.boolean().optional(),
      showWatchingCount: z.boolean().optional(),
      publicProfile: z.boolean().optional(),
      showWinHistory: z.boolean().optional(),
      searchableByName: z.boolean().optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),

  notifications: z
    .object({
      events: z.record(z.string(), channelSchema).optional(),
      quietHours: z
        .object({
          enabled: z.boolean(),
          start: z.string().regex(/^\d{2}:\d{2}$/),
          end: z.string().regex(/^\d{2}:\d{2}$/),
          timezone: z.string().trim().min(1).max(60),
        })
        .strict()
        .optional(),
      digest: z.enum(['off', 'daily', 'weekly']).optional(),
      endingSoonMinutes: z
        .number()
        .int()
        .refine((v) => [5, 15, 30, 60].includes(v), 'Must be 5, 15, 30, or 60')
        .optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),

  bidding: z
    .object({
      confirmBidAboveAmount: z.number().positive().nullable().optional(),
      quickBidMultipliers: z
        .array(z.number().int().refine((v) => ALLOWED_MULTIPLIERS.includes(v)))
        .min(1)
        .max(3)
        .optional(),
      autoWatchOnBid: z.boolean().optional(),
      outbidAlertSound: z.boolean().optional(),
      defaultBidAmountMode: z.enum(['minimum', 'lastUsed']).optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),

  seller: z
    .object({
      storeName: z.string().trim().max(80).optional(),
      storeSlug: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9-]+$/, 'Slug may only contain letters, numbers, and hyphens')
        .min(3)
        .max(40)
        .nullable()
        .optional(),
      storeBio: z.string().trim().max(500).optional(),
      logoUrl: z.string().trim().max(500).optional(),
      bannerUrl: z.string().trim().max(500).optional(),
      shipsFrom: z.string().trim().max(80).optional(),
      shippingNotes: z.string().trim().max(500).optional(),
      returnPolicy: z.enum(['none', '7days', '14days', 'custom']).optional(),
      returnPolicyText: z.string().trim().max(500).optional(),
      defaultDuration: z.number().int().min(1).max(720).optional(),
      defaultMinIncrement: z.number().positive().optional(),
      defaultReserveEnabled: z.boolean().optional(),
      autoRelistUnsold: z.boolean().optional(),
      maxRelists: z.number().int().min(1).max(5).optional(),
      vacationMode: z
        .object({
          enabled: z.boolean(),
          until: z.string().nullable().optional(),
          message: z.string().trim().max(300).optional(),
        })
        .strict()
        .optional(),
      contactPreference: z.enum(['in_app', 'email']).optional(),
      aiAssistDefault: z.boolean().optional(),
      aiDefaultTone: z.enum(['concise', 'detailed', 'friendly']).optional(),
      aiDefaultLanguage: z.string().trim().min(2).max(10).optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),

  staff: z
    .object({
      queueDefaultFilters: z
        .object({
          status: z.string().trim().max(30),
          assignedToMe: z.boolean(),
        })
        .strict()
        .optional(),
      queueSort: z.enum(['oldest', 'newest']).optional(),
      emailDigest: z.enum(['off', 'hourly', 'daily']).optional(),
      desktopAlertsForNewApplications: z.boolean().optional(),
      version: z.number().int().min(0).optional(),
    })
    .strict(),
};

function getVisibleSections(user) {
  const all = [
    { key: 'profile', perm: 'settings:preferences' },
    { key: 'security', perm: 'settings:security' },
    { key: 'notifications', perm: 'settings:notifications' },
    { key: 'privacy', perm: 'settings:privacy' },
    { key: 'preferences', perm: 'settings:preferences' },
    { key: 'bidding', perm: 'settings:bidding' },
    { key: 'seller', perm: 'settings:seller' },
    { key: 'staff', perm: 'settings:staff' },
    { key: 'data', perm: 'settings:data' },
    { key: 'platform', perm: 'settings:platform' },
  ];
  return all.filter((s) => can(user, s.perm)).map((s) => s.key);
}

async function ensureUserSettings(user) {
  let doc = await UserSettings.findOne({ userId: user._id });
  if (!doc) {
    const defaults = buildDefaultSettings(user);
    doc = await UserSettings.create({
      userId: user._id,
      version: 0,
      ...defaults,
    });
  }
  return doc;
}

const getSettings = asyncHandler(async (req, res) => {
  const doc = await ensureUserSettings(req.user);
  res.status(200).json({
    settings: mergeSettingsWithDefaults(req.user, doc),
    sections: getVisibleSections(req.user),
  });
});

const patchSection = asyncHandler(async (req, res) => {
  const { section } = req.params;
  const permission = SECTION_PERMISSIONS[section];
  if (!permission) {
    throw ApiError.notFound(`Unknown settings section: ${section}`, 'UNKNOWN_SECTION');
  }
  if (!can(req.user, permission)) {
    throw ApiError.forbidden(`Missing permission: ${permission}`, 'FORBIDDEN');
  }

  const schema = sectionSchemas[section];
  const parsed = schema.parse(req.body);

  const ifMatchRaw = req.headers['if-match'];
  const expectedVersion =
    ifMatchRaw !== undefined ? Number(String(ifMatchRaw).replace(/"/g, '')) : parsed.version;

  const payload = { ...parsed };
  delete payload.version;

  // Enforce locked critical notification channels on the server
  if (section === 'notifications' && payload.events) {
    for (const lockedKey of LOCKED_NOTIFICATION_EVENTS) {
      if (payload.events[lockedKey]) {
        payload.events[lockedKey] = {
          ...payload.events[lockedKey],
          inApp: true,
          email: true,
        };
      }
    }
  }

  const currentDoc = await ensureUserSettings(req.user);
  const currentMerged = mergeSettingsWithDefaults(req.user, currentDoc);
  const nextSectionValue = {
    ...currentMerged[section],
    ...payload,
  };

  if (section === 'notifications' && payload.events) {
    nextSectionValue.events = {
      ...currentMerged.notifications.events,
      ...payload.events,
    };
    for (const lockedKey of LOCKED_NOTIFICATION_EVENTS) {
      nextSectionValue.events[lockedKey] = {
        ...nextSectionValue.events[lockedKey],
        inApp: true,
        email: true,
      };
    }
  }

  if (section === 'seller' && payload.storeSlug !== undefined) {
    if (!payload.storeSlug) {
      delete nextSectionValue.storeSlug;
    } else {
      if (RESERVED_SLUGS.has(payload.storeSlug)) {
        throw ApiError.badRequest('That store URL slug is reserved', undefined, 'RESERVED_SLUG');
      }
      const taken = await UserSettings.findOne({
        'seller.storeSlug': payload.storeSlug,
        userId: { $ne: req.user._id },
      })
        .select('_id')
        .lean();
      if (taken) {
        throw ApiError.conflict('That store URL slug is already taken', 'SLUG_TAKEN');
      }
    }
  }

  const filter = { userId: req.user._id };
  if (typeof expectedVersion === 'number' && !Number.isNaN(expectedVersion)) {
    filter.version = expectedVersion;
  }

  let updated;
  try {
    updated = await UserSettings.findOneAndUpdate(
      filter,
      {
        $set: { [section]: nextSectionValue },
        $inc: { version: 1 },
      },
      { new: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.conflict('That store URL slug is already taken', 'SLUG_TAKEN');
    }
    throw err;
  }

  if (!updated) {
    throw ApiError.conflict('Settings changed elsewhere, please reload', 'VERSION_CONFLICT');
  }

  res.status(200).json({
    settings: mergeSettingsWithDefaults(req.user, updated),
    sections: getVisibleSections(req.user),
  });
});

module.exports = { getSettings, patchSection, getVisibleSections };
