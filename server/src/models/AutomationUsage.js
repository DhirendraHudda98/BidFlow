const mongoose = require('mongoose');

const automationUsageSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    date: { type: String, required: true }, // YYYY-MM-DD UTC
    rowsSubmitted: { type: Number, default: 0 },
    batchesSubmitted: { type: Number, default: 0 },
    listingsCreated: { type: Number, default: 0 },
    apiCalls: { type: Number, default: 0 },
    aiAnalyses: { type: Number, default: 0 },
    rejections: { type: Number, default: 0 },
  },
  { timestamps: true }
);

automationUsageSchema.index({ sellerId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('AutomationUsage', automationUsageSchema);
