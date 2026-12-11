const { Worker } = require('bullmq');
const Redis = require('ioredis');
const env = require('../config/env');
const { QUEUE_NAME } = require('./auctionQueue');
const lifecycleService = require('../services/lifecycle.service');
const { purgeExpiredApplicationDocuments } = require('../services/document.service');
const logger = require('../utils/logger');

function startAuctionWorker(onEnded = null) {
  if (!env.REDIS_URL) {
    logger.warn('REDIS_URL is not set; BullMQ worker cannot start without Redis');
    return null;
  }

  const connection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { auctionId } = job.data;
      if (job.name === 'auction:start') {
        await lifecycleService.startAuction(auctionId);
      } else if (job.name === 'auction:close') {
        await lifecycleService.closeAuction(auctionId, onEnded);
      } else if (job.name === 'auction:ending-soon') {
        await lifecycleService.notifyEndingSoon(auctionId);
      } else if (job.name === 'documents:purge') {
        await purgeExpiredApplicationDocuments();
      }
    },
    { connection, concurrency: 5 }
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id, name: job.name }, 'Lifecycle job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err: err.message }, 'Lifecycle job failed');
  });

  return { worker, connection };
}

module.exports = { startAuctionWorker };
