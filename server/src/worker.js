const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { startAuctionWorker } = require('./queues/auctionWorker');
const { closeAuctionQueue } = require('./queues/auctionQueue');
const { catchUpDueSchedules } = require('./automation/schedule.service');
const { cleanupExpiredAiJobs } = require('./ai/pipeline.service');
const logger = require('./utils/logger');

async function main() {
  await connectDB(env.MONGO_URI);
  const handle = startAuctionWorker();

  if (!handle) {
    logger.info('Worker exiting because REDIS_URL is not configured');
    await disconnectDB();
    return;
  }

  logger.info('BidFlow BullMQ worker started');

  // Run initial catch-up & retention cleanup, then schedule recurring intervals
  catchUpDueSchedules().catch((err) => logger.warn({ err }, 'Initial schedule catch-up failed'));
  cleanupExpiredAiJobs({ retentionDays: 30 }).catch((err) =>
    logger.warn({ err }, 'Initial AI job cleanup failed')
  );

  const scheduleTimer = setInterval(() => {
    catchUpDueSchedules().catch((err) => logger.warn({ err }, 'Recurring schedule catch-up failed'));
  }, 60_000);

  const cleanupTimer = setInterval(() => {
    cleanupExpiredAiJobs({ retentionDays: 30 }).catch((err) =>
      logger.warn({ err }, 'Recurring AI job cleanup failed')
    );
  }, 24 * 60 * 60 * 1000);

  const shutdown = async () => {
    logger.info('Shutting down BullMQ worker...');
    clearInterval(scheduleTimer);
    clearInterval(cleanupTimer);
    await handle.worker.close();
    await handle.connection.quit();
    await closeAuctionQueue();
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});
