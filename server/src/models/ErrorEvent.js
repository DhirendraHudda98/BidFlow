const mongoose = require('mongoose');

const errorEventSchema = new mongoose.Schema(
  {
    fingerprint: { type: String, required: true, unique: true },
    message: { type: String, required: true },
    route: { type: String, default: '' },
    requestId: { type: String, default: '' },
    count: { type: Number, default: 1 },
    lastSeen: { type: Date, default: Date.now },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

errorEventSchema.index({ lastSeen: -1 });
errorEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ErrorEvent', errorEventSchema);
