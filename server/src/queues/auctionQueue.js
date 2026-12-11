const { Queue } = require('bullmq');
const Redis = require('ioredis');
const env = require('../config/env');
const logger = require('../utils/logger');

const QUEUE_NAME = 'auction-lifecycle';

let queueInstance = null;
let queueConnection = null;

function getAuctionQueue() {
  if (!env.REDIS_URL || env.NODE_ENV === 'test') {
    return null;
  }

  if (!queueInstance) {
    queueConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    queueConnection.on('error', (err) => {
      logger.warn({ err: err.message }, 'BullMQ queue Redis error');
    });
    queueInstance = new Queue(QUEUE_NAME, { connection: queueConnection });
  }

  return queueInstance;
}

async function upsertJob(jobName, jobId, data, delayMs) {
  const queue = getAuctionQueue();
  if (!queue) return;

  const existing = await queue.getJob(jobId);
  if (existing) {
    await existing.remove().catch(() => {});
  }

  await queue.add(jobName, data, {
    jobId,
    delay: Math.max(0, delayMs),
    removeOnComplete: true,
    removeOnFail: 50,
  });
}

async function scheduleAuctionJobs(auction) {
  const auctionId = auction._id.toString();
  const now = Date.now();
  const startsAt = new Date(auction.startsAt).getTime();
  const endsAt = new Date(auction.endsAt).getTime();

  if (auction.status === 'scheduled' && startsAt > now) {
    await upsertJob('auction:start', `start:${auctionId}`, { auctionId }, startsAt - now);
  }

  if (auction.status === 'scheduled' || auction.status === 'live') {
    await upsertJob('auction:close', `close:${auctionId}`, { auctionId }, endsAt - now);

    const fifteenMinBefore = endsAt - 15 * 60 * 1000;
    if (fifteenMinBefore > now) {
      await upsertJob(
        'auction:ending-soon',
        `ending-soon:${auctionId}`,
        { auctionId },
        fifteenMinBefore - now
      );
    }
  }
}

async function rescheduleAuctionClose(auctionId, newEndsAt) {
  const delayMs = new Date(newEndsAt).getTime() - Date.now();
  await upsertJob('auction:close', `close:${auctionId}`, { auctionId }, delayMs);
}

async function cancelAuctionJobs(auctionId) {
  const queue = getAuctionQueue();
  if (!queue) return;

  for (const prefix of ['start', 'close', 'ending-soon']) {
    const job = await queue.getJob(`${prefix}:${auctionId}`);
    if (job) {
      await job.remove().catch(() => {});
    }
  }
}

async function closeAuctionQueue() {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
  if (queueConnection) {
    await queueConnection.quit();
    queueConnection = null;
  }
}

async function scheduleDocumentRetentionJob() {
  const queue = getAuctionQueue();
  if (!queue) return;

  await queue.add(
    'documents:purge',
    {},
    {
      jobId: 'documents-retention-daily',
      repeat: { every: 24 * 60 * 60 * 1000 },
      removeOnComplete: true,
    }
  );
}

module.exports = {
  QUEUE_NAME,
  getAuctionQueue,
  scheduleAuctionJobs,
  rescheduleAuctionClose,
  cancelAuctionJobs,
  scheduleDocumentRetentionJob,
  closeAuctionQueue,
};
