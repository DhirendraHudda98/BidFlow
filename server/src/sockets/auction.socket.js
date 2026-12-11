const { z } = require('zod');
const auctionService = require('../services/auction.service');
const bidService = require('../services/bid.service');
const notifyService = require('../services/notify.service');
const { evaluateBidRisk } = require('../services/riskEngine.service');
const User = require('../models/User');
const UserSettings = require('../models/UserSettings');
const Watchlist = require('../models/Watchlist');
const { can } = require('../auth/permissions');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid auctionId');

const joinSchema = z.object({
  auctionId: objectIdSchema,
});

const bidSchema = z.object({
  auctionId: objectIdSchema,
  amount: z.number().finite().positive().max(10_000_000),
  maxBid: z.number().finite().positive().max(10_000_000).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

async function emitViewerCount(io, auctionId, excludeSocketId = null) {
  const room = `auction:${auctionId}`;
  const sockets = await io.in(room).fetchSockets();
  const count = excludeSocketId
    ? sockets.filter((s) => s.id !== excludeSocketId).length
    : sockets.length;
  io.to(room).emit('viewers:count', { auctionId, count });
  io.to(room).emit('viewers:update', { auctionId, count });
  return count;
}

function registerAuctionHandlers(io, socket) {
  socket.on('auction:join', async (payload, ack) => {
    try {
      const { auctionId } = joinSchema.parse(payload);
      const room = `auction:${auctionId}`;
      await socket.join(room);

      const snapshot = await auctionService.getAuctionDetail(auctionId);
      const viewers = await emitViewerCount(io, auctionId);
      socket.emit('auction:state', { ...snapshot, viewers });

      if (typeof ack === 'function') {
        ack({ ok: true });
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Failed to join auction';
      if (typeof ack === 'function') {
        ack({ ok: false, error: { message } });
      }
    }
  });

  socket.on('auction:leave', async (payload) => {
    try {
      const { auctionId } = joinSchema.parse(payload);
      await socket.leave(`auction:${auctionId}`);
      await emitViewerCount(io, auctionId);
    } catch {
      // Ignore malformed leave payload
    }
  });

  socket.on('disconnecting', () => {
    for (const room of socket.rooms) {
      if (room.startsWith('auction:')) {
        const auctionId = room.slice('auction:'.length);
        emitViewerCount(io, auctionId, socket.id).catch(() => {});
      }
    }
  });

  socket.on('bid:place', async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};

    if (!socket.data.user) {
      const errPayload = { code: 'UNAUTHORIZED', message: 'Authentication required to bid' };
      socket.emit('bid:rejected', errPayload);
      return reply({ ok: false, error: errPayload });
    }

    try {
      const { auctionId, amount, maxBid, idempotencyKey } = bidSchema.parse(payload);
      const freshUser = await User.findById(socket.data.user.id);
      if (!can(freshUser, 'bid:place')) {
        const errPayload = {
          code: 'NOT_VERIFIED',
          message: 'Active account and verified email required to place bids',
        };
        socket.emit('bid:rejected', errPayload);
        return reply({ ok: false, error: errPayload });
      }

      const result = await bidService.placeBid({
        auctionId,
        userId: socket.data.user.id,
        amount,
        maxBid,
        idempotencyKey,
      });

      if (!result.idempotentReplay) {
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
            .catch((e) => logger.warn({ err: e.message }, 'Outbid notification failed'));
        }

        UserSettings.findOne({ userId: socket.data.user.id })
          .select('bidding.autoWatchOnBid')
          .lean()
          .then((settings) => {
            const shouldWatch = settings?.bidding?.autoWatchOnBid ?? true;
            if (shouldWatch) {
              return Watchlist.updateOne(
                { userId: socket.data.user.id, auctionId },
                { $setOnInsert: { userId: socket.data.user.id, auctionId } },
                { upsert: true }
              );
            }
            return null;
          })
          .catch(() => {});

        // Off the hot path: run risk engine asynchronously after bid response
        setImmediate(() => {
          evaluateBidRisk({
            auctionId,
            userId: socket.data.user.id,
            amount,
            io,
          }).catch(() => {});
        });
      }

      return reply({
        ok: true,
        bid: result.bid,
        currentPrice: result.auction.currentPrice,
        bidCount: result.auction.bidCount,
      });
    } catch (err) {
      let errPayload;
      if (err instanceof ApiError) {
        errPayload = { code: err.code, message: err.message };
      } else if (err instanceof z.ZodError) {
        errPayload = { code: 'VALIDATION_ERROR', message: err.issues[0]?.message || 'Invalid bid' };
      } else {
        logger.error({ err }, 'Unexpected error in bid:place');
        errPayload = { code: 'INTERNAL_ERROR', message: 'Failed to place bid' };
      }

      socket.emit('bid:rejected', errPayload);
      return reply({ ok: false, error: errPayload });
    }
  });
}

module.exports = registerAuctionHandlers;
