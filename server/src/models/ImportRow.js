const mongoose = require('mongoose');

const importRowSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportBatch',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    rowNumber: { type: Number, required: true },
    externalId: { type: String, trim: true, default: '' },
    raw: { type: mongoose.Schema.Types.Mixed, default: {} },
    normalized: { type: mongoose.Schema.Types.Mixed, default: null },
    errors: {
      type: [
        {
          code: String,
          field: String,
          message: String,
          _id: false,
        },
      ],
      default: [],
    },
    warnings: {
      type: [
        {
          code: String,
          field: String,
          message: String,
          _id: false,
        },
      ],
      default: [],
    },
    status: {
      type: String,
      enum: [
        'pending',
        'valid',
        'invalid',
        'duplicate_skipped',
        'created',
        'updated',
        'held_for_review',
        'failed',
        'rolled_back',
      ],
      default: 'pending',
      index: true,
    },
    auctionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Auction',
      default: null,
    },
    imageResults: {
      type: [
        {
          url: String,
          status: String,
          reason: String,
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

importRowSchema.index({ batchId: 1, rowNumber: 1 });
importRowSchema.index({ sellerId: 1, externalId: 1 });

module.exports = mongoose.model('ImportRow', importRowSchema);
