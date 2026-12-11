const mongoose = require('mongoose');
const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const maskName = require('../utils/maskName');
const {
  anonymizeBidder,
  getEffectiveIncrement,
  getMinNextBid,
  getReserveStatus,
  round2,
} = require('../utils/bidRules');
const { checkBidRateLimit } = require('../config/redis');
const { rescheduleAuctionClose } = require('../queues/auctionQueue');

const DEFAULT_ANTI_SNIPE_SEC = 120;
const DEFAULT_MAX_EXTENSIONS = 20;

function isValidBidAmount(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return false;
  }
  return Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-8;
}

async function diagnoseBidFailure(auctionId, userId, amount, now) {
  const auction = await Auction.findById(auctionId).select(
    'status endsAt sellerId currentWinnerId currentPrice startPrice minIncrement useTieredIncrement bidCount'
  );
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }
  const minNextBid = getMinNextBid(auction);
  if (auction.status !== 'live') {
    throw ApiError.conflict(`Auction is ${auction.status}`, 'AUCTION_NOT_LIVE', { minNextBid });
  }
  if (auction.endsAt <= now) {
    throw ApiError.conflict('Auction has already ended', 'AUCTION_ENDED', { minNextBid });
  }
  if (auction.sellerId.equals(userId)) {
    throw ApiError.forbidden('Sellers cannot bid on their own auctions', 'SELLER_CANNOT_BID');
  }
  if (auction.currentWinnerId && auction.currentWinnerId.equals(userId)) {
    throw ApiError.conflict('You are already the highest bidder', 'ALREADY_HIGHEST_BIDDER', {
      minNextBid,
    });
  }
  if (amount < minNextBid) {
    throw ApiError.badRequest(
      `Bid must be at least $${minNextBid.toFixed(2)}`,
      { minRequired: minNextBid, minNextBid },
      'BID_TOO_LOW'
    );
  }
  throw ApiError.conflict('Price changed while placing bid, please review', 'OUTBID_RACE', {
    minNextBid,
  });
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
    bidderAlias: anonymizeBidder(bid.bidderId, bid.auctionId),
    amount: bid.amount,
    type: bid.type || 'manual',
    createdAt: bid.createdAt,
  };
}

/**
 * Atomically places a manual or proxy/auto-bid using conditional findOneAndUpdate
 * so concurrent requests can never both win or leave inconsistent state.
 */
async function placeBid({ auctionId, userId, amount, maxBid = null, idempotencyKey }) {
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

  if (maxBid !== null && maxBid !== undefined) {
    if (!isValidBidAmount(maxBid) || maxBid < amount) {
      throw ApiError.badRequest(
        'Max auto-bid must be a valid amount greater than or equal to your bid',
        undefined,
        'INVALID_MAX_BID'
      );
    }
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
      const auction = await Auction.findById(auctionObjectId).select('+reservePrice');
      const formattedBid = await formatBidForClient(existingBid);
      return {
        bid: formattedBid,
        auction,
        minNextBid: getMinNextBid(auction),
        reserveStatus: getReserveStatus(auction),
        previousWinnerId: null,
        idempotentReplay: true,
      };
    }
  }

  const now = new Date();
  const effectiveMax = maxBid ? round2(maxBid) : round2(amount);

  // Atomic claim: supports both fixed minIncrement and tiered increment mode
  const previousAuction = await Auction.findOneAndUpdate(
    {
      _id: auctionObjectId,
      status: 'live',
      endsAt: { $gt: now },
      sellerId: { $ne: userObjectId },
      currentWinnerId: { $ne: userObjectId },
      $or: [
        {
          useTieredIncrement: true,
          bidCount: 0,
          $expr: { $gte: [amount, '$startPrice'] },
        },
        {
          useTieredIncrement: true,
          bidCount: { $gt: 0 },
          $expr: {
            $gte: [
              amount,
              {
                $add: [
                  '$currentPrice',
                  {
                    $switch: {
                      branches: [
                        { case: { $lt: ['$currentPrice', 100] }, then: 5 },
                        { case: { $lt: ['$currentPrice', 500] }, then: 10 },
                        { case: { $lt: ['$currentPrice', 1000] }, then: 25 },
                      ],
                      default: 50,
                    },
                  },
                ],
              },
            ],
          },
        },
        {
          useTieredIncrement: { $ne: true },
          $expr: {
            $gte: [amount, { $add: ['$currentPrice', '$minIncrement'] }],
          },
        },
      ],
    },
    {
      $set: {
        currentPrice: round2(amount),
        currentWinnerId: userObjectId,
        proxyMaxBid: maxBid ? effectiveMax : null,
        proxyBidderId: maxBid ? userObjectId : null,
      },
      $inc: {
        bidCount: 1,
      },
    },
    { new: false }
  ).select('+proxyMaxBid +proxyBidderId +reservePrice');

  if (!previousAuction) {
    await diagnoseBidFailure(auctionObjectId, userObjectId, amount, now);
  }

  let bidDoc;
  try {
    const payload = {
      auctionId: auctionObjectId,
      bidderId: userObjectId,
      amount: round2(amount),
      maxBid: maxBid ? effectiveMax : null,
      type: maxBid ? 'auto' : 'manual',
    };
    if (idempotencyKey) {
      payload.idempotencyKey = idempotencyKey;
    }
    bidDoc = await Bid.create(payload);
  } catch (err) {
    if (err && err.code === 11000 && idempotencyKey) {
      const existingBid = await Bid.findOne({ idempotencyKey });
      if (existingBid) {
        const auction = await Auction.findById(auctionObjectId).select('+reservePrice');
        return {
          bid: await formatBidForClient(existingBid),
          auction,
          minNextBid: getMinNextBid(auction),
          reserveStatus: getReserveStatus(auction),
          previousWinnerId: null,
          idempotentReplay: true,
        };
      }
    }
    throw err;
  }

  // Proxy-vs-proxy / proxy counter-bid resolution
  let finalWinnerId = userObjectId;
  let outbidWinnerId = previousAuction.currentWinnerId
    ? previousAuction.currentWinnerId.toString()
    : null;
  let proxyDefended = false;
  let finalBidDoc = bidDoc;

  if (
    previousAuction.proxyBidderId &&
    previousAuction.proxyMaxBid &&
    !previousAuction.proxyBidderId.equals(userObjectId)
  ) {
    const prevProxyId = previousAuction.proxyBidderId;
    const prevMax = Number(previousAuction.proxyMaxBid);
    const inc = getEffectiveIncrement({ ...previousAuction.toObject(), currentPrice: amount });

    if (prevMax >= effectiveMax) {
      // Existing proxy leader wins ties and stays ahead up to their max
      const defendedPrice = round2(Math.min(prevMax, effectiveMax + inc));
      await Auction.updateOne(
        { _id: auctionObjectId },
        {
          $set: {
            currentPrice: defendedPrice,
            currentWinnerId: prevProxyId,
            proxyMaxBid: prevMax,
            proxyBidderId: prevProxyId,
          },
          $inc: { bidCount: 1 },
        }
      );
      finalBidDoc = await Bid.create({
        auctionId: auctionObjectId,
        bidderId: prevProxyId,
        amount: defendedPrice,
        type: 'auto',
      });
      finalWinnerId = prevProxyId;
      outbidWinnerId = userObjectId.toString();
      proxyDefended = true;
    } else {
      // Challenger's max beats previous proxy; set price to minimum needed above prevMax
      const winningPrice = round2(Math.min(effectiveMax, prevMax + inc));
      if (winningPrice > amount) {
        await Auction.updateOne(
          { _id: auctionObjectId },
          {
            $set: {
              currentPrice: winningPrice,
              currentWinnerId: userObjectId,
              proxyMaxBid: maxBid ? effectiveMax : null,
              proxyBidderId: maxBid ? userObjectId : null,
            },
          }
        );
        await Bid.updateOne({ _id: bidDoc._id }, { $set: { amount: winningPrice } });
        finalBidDoc = await Bid.findById(bidDoc._id);
      }
    }
  }

  // Anti-sniping check (configurable, defaults to 2 minutes)
  const windowMs =
    (previousAuction.rulesSnapshot?.antiSnipingWindowSec || DEFAULT_ANTI_SNIPE_SEC) * 1000;
  const extensionMs =
    (previousAuction.rulesSnapshot?.antiSnipingExtensionSec || DEFAULT_ANTI_SNIPE_SEC) * 1000;
  const maxExt = previousAuction.rulesSnapshot?.maxExtensions || DEFAULT_MAX_EXTENSIONS;

  let extended = false;
  if (
    previousAuction.endsAt.getTime() - now.getTime() <= windowMs &&
    previousAuction.extensionCount < maxExt
  ) {
    const newEndsAt = new Date(now.getTime() + extensionMs);
    const extDoc = await Auction.findOneAndUpdate(
      {
        _id: auctionObjectId,
        extensionCount: { $lt: maxExt },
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

  const updatedAuction = await Auction.findById(auctionObjectId).select('+reservePrice');
  const minNextBid = getMinNextBid(updatedAuction);
  const reserveStatus = getReserveStatus(updatedAuction);

  return {
    bid: await formatBidForClient(finalBidDoc),
    auction: updatedAuction,
    minNextBid,
    reserveStatus,
    previousWinnerId: outbidWinnerId,
    finalWinnerId: finalWinnerId.toString(),
    proxyDefended,
    extended,
    endsAt: updatedAuction.endsAt,
    idempotentReplay: false,
  };
}

module.exports = { placeBid, isValidBidAmount };
