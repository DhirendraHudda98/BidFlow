const mongoose = require('mongoose');

const userSettingsSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    version: {
      type: Number,
      default: 0,
    },
    preferences: {
      theme: { type: String, enum: ['system', 'light', 'dark'], default: 'system' },
      language: { type: String, default: 'en' },
      timezone: { type: String, default: 'UTC' },
      currencyDisplay: { type: String, default: 'USD' },
      dateFormat: { type: String, default: 'MMM d, yyyy' },
      density: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
      reducedMotion: { type: String, enum: ['system', 'on', 'off'], default: 'system' },
      soundEnabled: { type: Boolean, default: false },
      autoplayHero: { type: Boolean, default: true },
    },
    privacy: {
      showFullBidderName: { type: Boolean, default: false },
      showWatchingCount: { type: Boolean, default: true },
      publicProfile: { type: Boolean, default: false },
      showWinHistory: { type: Boolean, default: false },
      searchableByName: { type: Boolean, default: false },
    },
    notifications: {
      events: { type: mongoose.Schema.Types.Mixed, default: {} },
      quietHours: {
        enabled: { type: Boolean, default: false },
        start: { type: String, default: '22:00' },
        end: { type: String, default: '07:00' },
        timezone: { type: String, default: 'UTC' },
      },
      digest: { type: String, enum: ['off', 'daily', 'weekly'], default: 'off' },
      endingSoonMinutes: { type: Number, enum: [5, 15, 30, 60], default: 15 },
    },
    bidding: {
      confirmBidAboveAmount: { type: Number, default: null },
      quickBidMultipliers: { type: [Number], default: [1, 2, 5] },
      autoWatchOnBid: { type: Boolean, default: true },
      outbidAlertSound: { type: Boolean, default: false },
      defaultBidAmountMode: { type: String, enum: ['minimum', 'lastUsed'], default: 'minimum' },
    },
    seller: {
      storeName: { type: String, default: '' },
      storeSlug: { type: String, unique: true, sparse: true, lowercase: true },
      storeSlugChangedAt: { type: Date, default: null },
      storeBio: { type: String, default: '' },
      logoUrl: { type: String, default: '' },
      bannerUrl: { type: String, default: '' },
      shipsFrom: { type: String, default: '' },
      shippingNotes: { type: String, default: '' },
      returnPolicy: {
        type: String,
        enum: ['none', '7days', '14days', 'custom'],
        default: '7days',
      },
      returnPolicyText: { type: String, default: '' },
      defaultDuration: { type: Number, default: 24 },
      defaultMinIncrement: { type: Number, default: 5 },
      defaultReserveEnabled: { type: Boolean, default: false },
      autoRelistUnsold: { type: Boolean, default: false },
      maxRelists: { type: Number, default: 1, min: 1, max: 5 },
      vacationMode: {
        enabled: { type: Boolean, default: false },
        until: { type: Date, default: null },
        message: { type: String, default: '' },
      },
      contactPreference: { type: String, enum: ['in_app', 'email'], default: 'in_app' },
      aiAssistDefault: { type: Boolean, default: true },
      aiDefaultTone: { type: String, enum: ['concise', 'detailed', 'friendly'], default: 'concise' },
      aiDefaultLanguage: { type: String, default: 'en' },
    },
    staff: {
      queueDefaultFilters: {
        status: { type: String, default: 'pending' },
        assignedToMe: { type: Boolean, default: false },
      },
      queueSort: { type: String, enum: ['oldest', 'newest'], default: 'oldest' },
      emailDigest: { type: String, enum: ['off', 'hourly', 'daily'], default: 'hourly' },
      desktopAlertsForNewApplications: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('UserSettings', userSettingsSchema);
