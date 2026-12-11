const mongoose = require('mongoose');

const API_KEY_SCOPES = [
  'listings:read',
  'listings:write',
  'listings:publish',
  'imports:write',
  'webhooks:manage',
];

const apiKeySchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    prefix: { type: String, required: true, index: true },
    keyHash: { type: String, required: true, select: false },
    scopes: { type: [String], enum: API_KEY_SCOPES, default: ['listings:read'] },
    ipAllowlist: { type: [String], default: [] },
    rateLimitPerMin: { type: Number, default: 60, min: 1, max: 600 },
    lastUsedAt: { type: Date, default: null },
    lastUsedIp: { type: String, default: '' },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

apiKeySchema.index({ sellerId: 1, revokedAt: 1 });

module.exports = mongoose.model('ApiKey', apiKeySchema);
module.exports.API_KEY_SCOPES = API_KEY_SCOPES;
