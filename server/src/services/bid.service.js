const mongoose = require('mongoose');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const maskName = require('../utils/maskName');
const { checkBidRateLimit } = require('../config/redis');
const { rescheduleAuctionClose } = require('../queues/auctionQueue');

const ANTI_SNIPE_WINDOW_MS = 60 * 1000;
const MAX_EXTENSIONS = 20;

function isValidBidAmount(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return false;
  }
  // Ensure at most 2 decimal places without floating-point precision false negatives
  return Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-8;
}

async function diagnoseBidFailure(auctionId, userId, amount, now) {
  const auction = await Auction.findById(auctionId).select(
    'status endsAt sellerId currentWinnerId currentPrice minIncrement'
  );
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }
  if (auction.status !== 'live') {
    throw ApiError.conflict(`Auction is ${auction.status}`, 'AUCTION_NOT_LIVE');
  }
  if (auction.endsAt <= now) {
    throw ApiError.conflict('Auction has already ended', 'AUCTION_ENDED');
  }
  if (auction.sellerId.equals(userId)) {
    throw ApiError.forbidden('Sellers cannot bid on their own auctions', 'SELLER_CANNOT_BID');
  }
  if (auction.currentWinnerId && auction.currentWinnerId.equals(userId)) {
    throw ApiError.conflict('You are already the highest bidder', 'ALREADY_HIGHEST_BIDDER');
  }
  const minRequired = Math.round((auction.currentPrice + auction.minIncrement) * 100) / 100;
  if (amount < minRequired) {
    throw ApiError.badRequest(
      `Bid must be at least $${minRequired.toFixed(2)}`,
      { minRequired },
      'BID_TOO_LOW'
    );
  }
  throw ApiError.conflict('Bid could not be placed due to concurrent update', 'BID_CONFLICT');
}

async function formatBidForClient(bid, bidderName) {
  let resolvedName = bidderName;
  if (!resolvedName) {
    const bidder = await User.findById(bid.bidderId).select('name');
    resolvedName = bidder?.name || 'Bidder';
  }
  return {
    _id: bid._id,
    auctionId: bid.auctionId,
    bidderId: bid.bidderId,
    bidderName: maskName(resolvedName),
    amount: bid.amount,
    createdAt: bid.createdAt,
  };
}

/**
 * Atomically places a bid using a single findOneAndUpdate filter that enforces
 * all business rules simultaneously (no read-check-write race conditions).
 */
async function placeBid({ auctionId, userId, amount, idempotencyKey }) {
  if (!mongoose.Types.ObjectId.isValid(auctionId)) {
    throw ApiError.badRequest('Invalid auctionId', undefined, 'INVALID_ID');
  }

  if (!isValidBidAmount(amount)) {
    throw ApiError.badRequest(
      'Amount must be a finite positive number with at most 2 decimal places',
      undefined,
      'INVALID_AMOUNT'
    );
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const auctionObjectId = new mongoose.Types.ObjectId(auctionId);

  const allowed = await checkBidRateLimit(userObjectId.toString());
  if (!allowed) {
    throw ApiError.tooManyRequests('Bid rate limit exceeded (max 5 bids/sec)', 'BID_RATE_LIMITED');
  }

  if (idempotencyKey) {
    const existingBid = await Bid.findOne({ idempotencyKey });
    if (existingBid) {
      if (
        !existingBid.bidderId.equals(userObjectId) ||
        !existingBid.auctionId.equals(auctionObjectId)
      ) {
        throw ApiError.conflict('Idempotency key already used', 'IDEMPOTENCY_CONFLICT');
      }
      const auction = await Auction.findById(auctionObjectId);
      const formattedBid = await formatBidForClient(existingBid);
      return {
        bid: formattedBid,
        auction,
        previousWinnerId: null,
        idempotentReplay: true,
      };
    }
  }

  const now = new Date();

  const previousAuction = await Auction.findOneAndUpdate(
    {
      _id: auctionObjectId,
      status: 'live',
      endsAt: { $gt: now },
      sellerId: { $ne: userObjectId },
      currentWinnerId: { $ne: userObjectId },
      $expr: {
        $gte: [amount, { $add: ['$currentPrice', '$minIncrement'] }],
      },
    },
    {
      $set: {
        currentPrice: amount,
        currentWinnerId: userObjectId,
      },
      $inc: {
        bidCount: 1,
      },
    },
    { new: false }
  );

  if (!previousAuction) {
    await diagnoseBidFailure(auctionObjectId, userObjectId, amount, now);
  }

  let bidDoc;
  try {
    const payload = {
      auctionId: auctionObjectId,
      bidderId: userObjectId,
      amount,
    };
    if (idempotencyKey) {
      payload.idempotencyKey = idempotencyKey;
    }
    bidDoc = await Bid.create(payload);
  } catch (err) {
    if (err && err.code === 11000 && idempotencyKey) {
      const existingBid = await Bid.findOne({ idempotencyKey });
      if (existingBid) {
        const auction = await Auction.findById(auctionObjectId);
        const formattedBid = await formatBidForClient(existingBid);
        return {
          bid: formattedBid,
          auction,
          previousWinnerId: null,
          idempotentReplay: true,
        };
      }
    }
    throw err;
  }

  let extended = false;
  if (
    previousAuction.endsAt.getTime() - now.getTime() <= ANTI_SNIPE_WINDOW_MS &&
    previousAuction.extensionCount < MAX_EXTENSIONS
  ) {
    const newEndsAt = new Date(now.getTime() + ANTI_SNIPE_WINDOW_MS);
    const extDoc = await Auction.findOneAndUpdate(
      {
        _id: auctionObjectId,
        extensionCount: { $lt: MAX_EXTENSIONS },
        endsAt: { $lt: newEndsAt },
      },
      {
        $set: { endsAt: newEndsAt },
        $inc: { extensionCount: 1 },
      },
      { new: true }
    );
    if (extDoc) {
      extended = true;
      await rescheduleAuctionClose(auctionObjectId.toString(), extDoc.endsAt);
    }
  }

  const updatedAuction = await Auction.findById(auctionObjectId);
  const formattedBid = await formatBidForClient(bidDoc);

  return {
    bid: formattedBid,
    auction: updatedAuction,
    previousWinnerId: previousAuction.currentWinnerId
      ? previousAuction.currentWinnerId.toString()
      : null,
    extended,
    endsAt: updatedAuction.endsAt,
    idempotentReplay: false,
  };
}

module.exports = { placeBid, isValidBidAmount };
