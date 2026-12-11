const mongoose = require('mongoose');

const webhookDeliverySchema = new mongoose.Schema(
  {
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WebhookEndpoint',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    eventId: { type: String, required: true, index: true },
    type: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    attempts: {
      type: [
        {
          attemptedAt: Date,
          statusCode: Number,
          error: String,
          _id: false,
        },
      ],
      default: [],
    },
    status: {
      type: String,
      enum: ['pending', 'delivered', 'failed', 'dead_letter'],
      default: 'pending',
      index: true,
    },
    nextAttemptAt: { type: Date, default: null, index: true },
    lastError: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('WebhookDelivery', webhookDeliverySchema);
