const mongoose = require('mongoose');

const auctionSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 140,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    images: {
      type: [String],
      default: ['/images/product.jpg'],
    },
    startPrice: {
      type: Number,
      required: true,
      min: 0.01,
    },
    minIncrement: {
      type: Number,
      default: 1,
      min: 0.01,
    },
    currentPrice: {
      type: Number,
      required: true,
      min: 0.01,
    },
    currentWinnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reservePrice: {
      type: Number,
      default: null,
      min: 0,
      select: false,
    },
    startsAt: {
      type: Date,
      required: true,
    },
    endsAt: {
      type: Date,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'live', 'ended', 'cancelled'],
      default: 'scheduled',
      index: true,
    },
    moderationStatus: {
      type: String,
      enum: ['live_ok', 'hidden', 'under_review', 'held_automation'],
      default: 'live_ok',
      index: true,
    },
    hiddenReason: {
      type: String,
      default: null,
    },
    hiddenBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    sellerSnapshot: {
      sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      displayName: { type: String, default: '' },
    },
    rulesSnapshot: {
      antiSnipingWindowSec: { type: Number, default: 120 },
      antiSnipingExtensionSec: { type: Number, default: 120 },
      maxExtensions: { type: Number, default: 20 },
    },
    proxyMaxBid: {
      type: Number,
      default: null,
      select: false,
    },
    proxyBidderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      select: false,
    },
    useTieredIncrement: { type: Boolean, default: false },
    shippingEstimate: { type: Number, default: 15, min: 0 },
    shippingLocation: { type: String, default: 'Austin, TX · Ships within 2 business days' },
    returnPolicy: {
      type: String,
      default: '14-day buyer protection return if item differs from description',
    },
    brandModel: { type: String, trim: true, default: '' },
    whatsIncluded: { type: String, trim: true, default: '' },
    featured: { type: Boolean, default: false, index: true },
    staffExtended: { type: Boolean, default: false },
    voidedByCancel: { type: Boolean, default: false },
    version: { type: Number, default: 0 },
    attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
    condition: { type: String, trim: true, default: '' },
    tags: { type: [String], default: [] },
    imageHashes: { type: [String], default: [] },
    sellerAccuracyConfirmedAt: { type: Date, default: null },
    aiAssist: {
      jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'AIJob', default: null },
      provider: { type: String, default: '' },
      model: { type: String, default: '' },
      promptVersion: { type: String, default: '' },
      fieldsSuggested: { type: [String], default: [] },
      fieldsEdited: { type: [String], default: [] },
      fieldsAcceptedAsIs: { type: [String], default: [] },
      confidence: { type: mongoose.Schema.Types.Mixed, default: {} },
      accepted: { type: Boolean, default: false },
      priceSuggestionKept: { type: Boolean, default: null },
      priceSuggestionStartPrice: { type: Number, default: null },
      priceSuggestionMedian: { type: Number, default: null },
      createdAt: { type: Date, default: null },
    },
    bidCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    extensionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    externalId: {
      type: String,
      trim: true,
      maxlength: 120,
      default: undefined,
    },
    source: {
      type: String,
      enum: ['manual', 'import', 'api', 'schedule', 'house'],
      default: 'manual',
    },
    importBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportBatch',
      default: null,
    },
    automationMeta: {
      createdByKeyId: { type: mongoose.Schema.Types.ObjectId, ref: 'ApiKey', default: null },
      idempotencyKey: { type: String, default: null },
    },
    queuedForSchedule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ListingSchedule',
      default: null,
    },
    schedulePosition: {
      type: Number,
      default: 0,
    },
    charityPercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.reservePrice;
        delete ret.__v;
        return ret;
      },
    },
  }
);

auctionSchema.index({ title: 'text' });
auctionSchema.index(
  { sellerId: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
);

module.exports = mongoose.model('Auction', auctionSchema);
