const http = require('http');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const app = require('./app');
const { initSocketIO } = require('./sockets');
const { recoverAuctions } = require('./services/lifecycle.service');
const logger = require('./utils/logger');

async function start() {
  await connectDB(env.MONGO_URI);

  const server = http.createServer(app);
  const io = initSocketIO(server, app);

  await recoverAuctions((ended) => {
    io.to(`auction:${ended.auction._id}`).emit('auction:ended', {
      auctionId: ended.auction._id,
      winner: ended.winner,
      finalPrice: ended.finalPrice,
      reserveMet: ended.reserveMet,
    });
  });

  server.listen(env.PORT, () => {
    logger.info(`BidFlow API server listening on port ${env.PORT}`);
  });
}

start().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
