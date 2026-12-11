const mongoose = require('mongoose');

const importBatchSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    source: {
      type: String,
      enum: ['csv', 'json', 'xlsx', 'feed', 'api', 'schedule'],
      required: true,
    },
    status: {
      type: String,
      enum: [
        'uploaded',
        'validating',
        'validated',
        'ready',
        'processing',
        'completed',
        'partially_completed',
        'failed',
        'cancelled',
        'rolled_back',
      ],
      default: 'uploaded',
      index: true,
    },
    fileKey: { type: String, default: '' },
    fileHash: { type: String, default: '' },
    mapping: { type: mongoose.Schema.Types.Mixed, default: {} },
    options: {
      mode: { type: String, enum: ['draft', 'schedule', 'publish_now'], default: 'draft' },
      schedule: { type: mongoose.Schema.Types.Mixed, default: {} },
      priceRules: { type: mongoose.Schema.Types.Mixed, default: {} },
      aiEnrich: { type: Boolean, default: false },
      duplicatePolicy: { type: String, enum: ['skip', 'update', 'allow'], default: 'update' },
    },
    stats: {
      total: { type: Number, default: 0 },
      valid: { type: Number, default: 0 },
      invalid: { type: Number, default: 0 },
      warnings: { type: Number, default: 0 },
      created: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    aiBudgetUsedMicros: { type: Number, default: 0 },
    idempotencyKey: { type: String, default: null },
    completedAt: { type: Date, default: null },
    rolledBackAt: { type: Date, default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

importBatchSchema.index({ sellerId: 1, createdAt: -1 });
importBatchSchema.index(
  { sellerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = mongoose.model('ImportBatch', importBatchSchema);
