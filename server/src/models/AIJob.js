const mongoose = require('mongoose');

const aiJobSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: ['listing_analysis'],
      default: 'listing_analysis',
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'succeeded', 'failed', 'blocked', 'cancelled'],
      default: 'queued',
    },
    imageIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ImageAsset' }],
    hint: { type: String, trim: true, maxlength: 200, default: '' },
    locale: { type: String, default: 'en' },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    errorCode: { type: String, default: null },
    tokensIn: { type: Number, default: 0 },
    tokensOut: { type: Number, default: 0 },
    costEstimateMicros: { type: Number, default: 0 },
    latencyMs: { type: Number, default: 0 },
    provider: { type: String, default: 'mock' },
    model: { type: String, default: '' },
    promptVersion: { type: String, default: 'listing.v1' },
    cacheKey: { type: String, default: '', index: true },
    cacheHit: { type: Boolean, default: false },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

aiJobSchema.index({ userId: 1, createdAt: -1 });
aiJobSchema.index({ status: 1, createdAt: -1 });
aiJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AIJob', aiJobSchema);
