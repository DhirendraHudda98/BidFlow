const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const bidService = require('../services/bid.service');
const notifyService = require('../services/notify.service');
const { can } = require('../auth/permissions');

const createBid = asyncHandler(async (req, res) => {
  if (!can(req.user, 'bid:place')) {
    throw ApiError.forbidden('Verified email and active account required to bid', 'FORBIDDEN');
  }
  const { id: auctionId } = req.params;
  const { amount, idempotencyKey } = req.body;

  const result = await bidService.placeBid({
    auctionId,
    userId: req.user._id.toString(),
    amount,
    idempotencyKey,
  });

  const io = req.app.get('io');
  if (io && !result.idempotentReplay) {
    io.to(`auction:${auctionId}`).emit('bid:new', {
      auctionId,
      currentPrice: result.auction.currentPrice,
      currentWinnerId: result.auction.currentWinnerId,
      bidCount: result.auction.bidCount,
      bid: result.bid,
    });

    if (result.extended) {
      io.to(`auction:${auctionId}`).emit('auction:extended', {
        auctionId,
        endsAt: result.endsAt,
        extensionCount: result.auction.extensionCount,
      });
    }

    if (result.previousWinnerId) {
      io.to(`user:${result.previousWinnerId}`).emit('user:outbid', {
        auctionId,
        title: result.auction.title,
        newPrice: result.auction.currentPrice,
      });
      notifyService
        .notifyOutbid({
          userId: result.previousWinnerId,
          auctionId,
          title: result.auction.title,
          newPrice: result.auction.currentPrice,
        })
        .catch(() => {});
    }
  }

  res.status(result.idempotentReplay ? 200 : 201).json({
    bid: result.bid,
    currentPrice: result.auction.currentPrice,
    bidCount: result.auction.bidCount,
    idempotentReplay: result.idempotentReplay,
  });
});

module.exports = { createBid };
