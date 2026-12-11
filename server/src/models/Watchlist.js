const mongoose = require('mongoose');

const watchlistSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    auctionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Auction',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

watchlistSchema.index({ userId: 1, auctionId: 1 }, { unique: true });

module.exports = mongoose.model('Watchlist', watchlistSchema);
