const Watchlist = require('../models/Watchlist');
const Auction = require('../models/Auction');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { formatAuctionPublic } = require('../services/auction.service');

const add = asyncHandler(async (req, res) => {
  const { auctionId } = req.params;
  const exists = await Auction.exists({ _id: auctionId });
  if (!exists) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  await Watchlist.findOneAndUpdate(
    { userId: req.user._id, auctionId },
    { $setOnInsert: { userId: req.user._id, auctionId } },
    { upsert: true, new: true }
  );

  res.status(201).json({ watchlisted: true, auctionId });
});

const remove = asyncHandler(async (req, res) => {
  const { auctionId } = req.params;
  await Watchlist.deleteOne({ userId: req.user._id, auctionId });
  res.status(200).json({ watchlisted: false, auctionId });
});

const list = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 12;
  const skip = (page - 1) * limit;

  const [entries, total] = await Promise.all([
    Watchlist.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate({
        path: 'auctionId',
        select: '+reservePrice',
        populate: { path: 'sellerId', select: 'name' },
      }),
    Watchlist.countDocuments({ userId: req.user._id }),
  ]);

  const items = entries
    .filter((entry) => entry.auctionId)
    .map((entry) => formatAuctionPublic(entry.auctionId));

  res.status(200).json({ items, page, limit, total });
});

module.exports = { add, remove, list };
