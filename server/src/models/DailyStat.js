const mongoose = require('mongoose');

const categoryStatSchema = new mongoose.Schema(
  {
    category: { type: String, required: true },
    count: { type: Number, default: 0 },
    gmv: { type: Number, default: 0 },
  },
  { _id: false }
);

const dailyStatSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, unique: true }, // YYYY-MM-DD (UTC)
    newUsers: { type: Number, default: 0 },
    newSellers: { type: Number, default: 0 },
    auctionsCreated: { type: Number, default: 0 },
    auctionsEnded: { type: Number, default: 0 },
    auctionsSold: { type: Number, default: 0 },
    sellThroughRate: { type: Number, default: 0 },
    gmv: { type: Number, default: 0 },
    totalBids: { type: Number, default: 0 },
    avgBidsPerAuction: { type: Number, default: 0 },
    avgStartPrice: { type: Number, default: 0 },
    avgFinalPrice: { type: Number, default: 0 },
    platformFeeEstimate: { type: Number, default: 0 },
    categories: { type: [categoryStatSchema], default: [] },
    staffDecisions: {
      approved: { type: Number, default: 0 },
      rejected: { type: Number, default: 0 },
      needsInfo: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

dailyStatSchema.index({ date: -1 });

module.exports = mongoose.model('DailyStat', dailyStatSchema);
