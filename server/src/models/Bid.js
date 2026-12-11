const mongoose = require('mongoose');

const bidSchema = new mongoose.Schema(
  {
    auctionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Auction',
      required: true,
    },
    bidderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    maxBid: {
      type: Number,
      default: null,
      select: false,
    },
    type: {
      type: String,
      enum: ['manual', 'auto'],
      default: 'manual',
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    voided: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

bidSchema.index({ auctionId: 1, amount: -1 });

module.exports = mongoose.model('Bid', bidSchema);
