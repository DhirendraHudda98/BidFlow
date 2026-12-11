const LOCKED_NOTIFICATION_EVENTS = [
  'security',
  'auction_won',
  'seller_application_update',
  'listing_hidden',
];

const ALLOWED_MULTIPLIERS = [1, 2, 5, 10];

const DEFAULT_NOTIFICATION_EVENTS = {
  outbid: { inApp: true, email: false, push: false },
  auction_won: { inApp: true, email: true, push: false },
  auction_lost: { inApp: true, email: false, push: false },
  ending_soon: { inApp: true, email: false, push: false },
  watchlist_price_change: { inApp: true, email: false, push: false },
  new_bid_on_my_auction: { inApp: true, email: false, push: false },
  auction_ended_my_listing: { inApp: true, email: true, push: false },
  seller_application_update: { inApp: true, email: true, push: false },
  listing_hidden: { inApp: true, email: true, push: false },
  staff_new_application: { inApp: true, email: false, push: false },
  marketing: { inApp: false, email: false, push: false },
  security: { inApp: true, email: true, push: false },
};

function buildDefaultSettings(user = {}) {
  const isSeller = user.accountType === 'seller';

  return {
    preferences: {
      theme: 'system',
      language: 'en',
      timezone: 'UTC',
      currencyDisplay: 'USD',
      dateFormat: 'MMM d, yyyy',
      density: 'comfortable',
      reducedMotion: 'system',
      soundEnabled: false,
      autoplayHero: true,
    },
    privacy: {
      showFullBidderName: false,
      showWatchingCount: true,
      publicProfile: isSeller,
      showWinHistory: false,
      searchableByName: false,
    },
    notifications: {
      events: structuredClone(DEFAULT_NOTIFICATION_EVENTS),
      quietHours: {
        enabled: false,
        start: '22:00',
        end: '07:00',
        timezone: 'UTC',
      },
      digest: 'off',
      endingSoonMinutes: 15,
    },
    bidding: {
      confirmBidAboveAmount: null,
      quickBidMultipliers: [1, 2, 5],
      autoWatchOnBid: true,
      outbidAlertSound: false,
      defaultBidAmountMode: 'minimum',
    },
    seller: {
      storeName: user.sellerProfile?.displayName || '',
      storeBio: user.sellerProfile?.bio || '',
      logoUrl: '',
      bannerUrl: '',
      shipsFrom: user.sellerProfile?.country || '',
      shippingNotes: '',
      returnPolicy: '7days',
      returnPolicyText: '',
      defaultDuration: 24,
      defaultMinIncrement: 5,
      defaultReserveEnabled: false,
      autoRelistUnsold: false,
      maxRelists: 1,
      vacationMode: {
        enabled: false,
        until: null,
        message: '',
      },
      contactPreference: 'in_app',
      aiAssistDefault: true,
      aiDefaultTone: 'concise',
      aiDefaultLanguage: 'en',
    },
    staff: {
      queueDefaultFilters: { status: 'pending', assignedToMe: false },
      queueSort: 'oldest',
      emailDigest: 'hourly',
      desktopAlertsForNewApplications: true,
    },
  };
}

function mergeSettingsWithDefaults(user, doc) {
  const defaults = buildDefaultSettings(user);
  const raw = doc && typeof doc.toObject === 'function' ? doc.toObject() : doc || {};

  return {
    version: raw.version ?? 0,
    preferences: { ...defaults.preferences, ...(raw.preferences || {}) },
    privacy: { ...defaults.privacy, ...(raw.privacy || {}) },
    notifications: {
      ...defaults.notifications,
      ...(raw.notifications || {}),
      events: {
        ...defaults.notifications.events,
        ...(raw.notifications?.events || {}),
      },
      quietHours: {
        ...defaults.notifications.quietHours,
        ...(raw.notifications?.quietHours || {}),
      },
    },
    bidding: { ...defaults.bidding, ...(raw.bidding || {}) },
    seller: {
      ...defaults.seller,
      ...(raw.seller || {}),
      vacationMode: {
        ...defaults.seller.vacationMode,
        ...(raw.seller?.vacationMode || {}),
      },
    },
    staff: {
      ...defaults.staff,
      ...(raw.staff || {}),
      queueDefaultFilters: {
        ...defaults.staff.queueDefaultFilters,
        ...(raw.staff?.queueDefaultFilters || {}),
      },
    },
  };
}

module.exports = {
  LOCKED_NOTIFICATION_EVENTS,
  ALLOWED_MULTIPLIERS,
  DEFAULT_NOTIFICATION_EVENTS,
  buildDefaultSettings,
  mergeSettingsWithDefaults,
};
