const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const Redis = require('ioredis');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const registerAuctionHandlers = require('./auction.socket');
const { initStaffNamespace } = require('./staff.socket');
const logger = require('../utils/logger');

function extractToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (authToken) return authToken;

  const header = socket.handshake.headers?.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function initSocketIO(httpServer, app, options = {}) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_URL,
      credentials: true,
    },
    ...(options.adapter ? { adapter: options.adapter } : {}),
  });

  if (!options.adapter && env.REDIS_URL && env.NODE_ENV !== 'test') {
    const pubClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    const subClient = pubClient.duplicate();
    pubClient.on('error', (err) => logger.warn({ err: err.message }, 'Socket Redis pub error'));
    subClient.on('error', (err) => logger.warn({ err: err.message }, 'Socket Redis sub error'));
    io.adapter(createAdapter(pubClient, subClient));
    logger.info('Socket.IO Redis adapter attached');
  }

  io.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      socket.data.user = null;
      return next();
    }

    try {
      const payload = jwt.verify(token, env.JWT_SECRET);
      const user = await User.findById(payload.sub).select('name role accountStatus tokenVersion');
      if (!user || user.accountStatus === 'banned' || (payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
        return next(new Error('UNAUTHORIZED'));
      }
      socket.data.user = {
        id: user._id.toString(),
        name: user.name,
        role: user.role,
      };
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.data.user) {
      socket.join(`user:${socket.data.user.id}`);
    }
    registerAuctionHandlers(io, socket);
  });

  initStaffNamespace(io);

  if (app) {
    app.set('io', io);
  }

  logger.info('Socket.IO initialized');
  return io;
}

module.exports = { initSocketIO };
