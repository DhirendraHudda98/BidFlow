const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const bidService = require('../services/bid.service');
const notifyService = require('../services/notify.service');
const { can } = require('../auth/permissions');

const createBid = asyncHandler(async (req, res) => {
  if (!can(req.user, 'bid:place')) {
    throw ApiError.forbidden('Verified email and active account required to bid', 'NOT_VERIFIED');
  }
  const { id: auctionId } = req.params;
  const { amount, maxBid, idempotencyKey } = req.body;

  const result = await bidService.placeBid({
    auctionId,
    userId: req.user._id.toString(),
    amount,
    maxBid,
    idempotencyKey,
  });

  const io = req.app.get('io');
  if (io && !result.idempotentReplay) {
    io.to(`auction:${auctionId}`).emit('bid:new', {
      auctionId,
      currentPrice: result.auction.currentPrice,
      currentWinnerId: result.auction.currentWinnerId,
      bidCount: result.auction.bidCount,
      minNextBid: result.minNextBid,
      reserveStatus: result.reserveStatus,
      endsAt: result.endsAt,
      serverTime: new Date().toISOString(),
      bid: result.bid,
    });

    if (result.extended) {
      io.to(`auction:${auctionId}`).emit('auction:extended', {
        auctionId,
        endsAt: result.endsAt,
        extensionCount: result.auction.extensionCount,
        reason: 'anti-sniping',
      });
    }

    if (result.finalWinnerId) {
      io.to(`user:${result.finalWinnerId}`).emit('bid:winning', {
        auctionId,
        currentPrice: result.auction.currentPrice,
        minNextBid: result.minNextBid,
      });
    }

    if (result.previousWinnerId) {
      const outbidPayload = {
        auctionId,
        title: result.auction.title,
        newPrice: result.auction.currentPrice,
        minNextBid: result.minNextBid,
      };
      io.to(`user:${result.previousWinnerId}`).emit('user:outbid', outbidPayload);
      io.to(`user:${result.previousWinnerId}`).emit('bid:outbid', outbidPayload);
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
    minNextBid: result.minNextBid,
    reserveStatus: result.reserveStatus,
    endsAt: result.endsAt,
    proxyDefended: Boolean(result.proxyDefended),
    idempotentReplay: result.idempotentReplay,
  });
});

module.exports = { createBid };
