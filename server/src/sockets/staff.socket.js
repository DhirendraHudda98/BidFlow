const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const { can } = require('../auth/permissions');

function extractToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (authToken) return authToken;
  const header = socket.handshake.headers?.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function initStaffNamespace(io) {
  const staffNs = io.of('/staff');

  staffNs.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      return next(new Error('UNAUTHORIZED'));
    }

    try {
      const payload = jwt.verify(token, env.JWT_SECRET);
      const user = await User.findById(payload.sub).select(
        'name role accountStatus tokenVersion permissionGrants permissionDenies'
      );
      if (!user || user.accountStatus === 'banned' || (payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
        return next(new Error('UNAUTHORIZED'));
      }
      if (!can(user, 'admin:overview')) {
        return next(new Error('FORBIDDEN'));
      }
      socket.data.staffUser = user;
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  staffNs.on('connection', (socket) => {
    const user = socket.data.staffUser;
    const rooms = [];

    if (can(user, 'seller:review')) rooms.push('queue:applications');
    if (can(user, 'report:review')) rooms.push('queue:reports');
    if (can(user, 'fraud:review')) rooms.push('queue:risk');
    if (can(user, 'system:view')) rooms.push('system');

    rooms.forEach((r) => socket.join(r));
    socket.emit('staff:ready', { rooms });
  });

  return staffNs;
}

function emitStaffQueueUpdate(io, room, payload = {}) {
  if (!io) return;
  io.of('/staff').to(room).emit('staff:queue:update', { room, ...payload });
}

module.exports = {
  initStaffNamespace,
  emitStaffQueueUpdate,
};
