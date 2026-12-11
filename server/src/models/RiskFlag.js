const mongoose = require('mongoose');

const RISK_RULE_TYPES = [
  'seller_bidder_link',
  'shill_pattern',
  'bid_velocity',
  'last_second_manipulation',
  'new_account_high_value',
  'multi_account',
  'ban_evasion',
  'high_risk_brand',
  'duplicate_image',
];

const riskFlagSchema = new mongoose.Schema(
  {
    ruleType: {
      type: String,
      enum: RISK_RULE_TYPES,
      required: true,
      index: true,
    },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      required: true,
      index: true,
    },
    score: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    auctionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Auction',
      default: null,
      index: true,
    },
    evidence: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['open', 'confirmed', 'dismissed'],
      default: 'open',
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    note: {
      type: String,
      default: '',
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

riskFlagSchema.index({ status: 1, severity: 1, createdAt: -1 });
riskFlagSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RiskFlag', riskFlagSchema);
module.exports.RISK_RULE_TYPES = RISK_RULE_TYPES;
