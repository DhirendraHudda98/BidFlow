const mongoose = require('mongoose');

const exportJobSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['users', 'auctions', 'bids', 'reports', 'audit'],
      required: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    filters: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'ready', 'failed'],
      default: 'ready',
    },
    rowCount: { type: Number, default: 0 },
    storageKey: { type: String, default: '' },
    downloadTokenHash: { type: String, required: true, select: false },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    downloadedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

exportJobSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ExportJob', exportJobSchema);
