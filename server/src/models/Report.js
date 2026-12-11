const mongoose = require('mongoose');

const REPORT_REASONS = [
  'counterfeit',
  'misleading',
  'prohibited',
  'harassment',
  'shill_bidding',
  'fraud',
  'other',
];

const reportSchema = new mongoose.Schema(
  {
    reporterIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      required: true,
    },
    targetType: {
      type: String,
      enum: ['auction', 'user', 'bid'],
      required: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    reason: {
      type: String,
      enum: REPORT_REASONS,
      required: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    status: {
      type: String,
      enum: ['open', 'in_review', 'actioned', 'dismissed'],
      default: 'open',
      index: true,
    },
    priority: {
      type: Number,
      default: 10,
      index: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    claimedUntil: {
      type: Date,
      default: null,
    },
    resolution: {
      action: { type: String, default: null },
      note: { type: String, default: '' },
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      resolvedAt: { type: Date, default: null },
    },
    version: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

reportSchema.index({ status: 1, priority: -1, createdAt: 1 });
reportSchema.index({ targetType: 1, targetId: 1, status: 1 });
reportSchema.index({ reporterIds: 1, createdAt: -1 });

module.exports = mongoose.model('Report', reportSchema);
module.exports.REPORT_REASONS = REPORT_REASONS;
