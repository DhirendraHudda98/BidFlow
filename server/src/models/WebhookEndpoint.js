const mongoose = require('mongoose');

const webhookEndpointSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    url: { type: String, required: true, trim: true },
    secretEnc: { type: String, required: true, select: false },
    events: { type: [String], default: ['listing.published', 'import.completed'] },
    active: { type: Boolean, default: true, index: true },
    failureCount: { type: Number, default: 0 },
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('WebhookEndpoint', webhookEndpointSchema);
