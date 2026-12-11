const Auction = require('../models/Auction');
const ListingSchedule = require('../models/ListingSchedule');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { can } = require('../auth/permissions');
const { getRedisClient } = require('../config/redis');
const { scheduleAuctionJobs } = require('../queues/auctionQueue');
const { getAutomationSettings, getTierConfig, reserveDailyQuota } = require('./ingestion.service');

const memoryMinuteBuckets = new Map();
const memorySellerHourBuckets = new Map();

function resetSpreadBuckets() {
  memoryMinuteBuckets.clear();
  memorySellerHourBuckets.clear();
}

/**
 * Extract local calendar parts in an IANA timezone using Intl.DateTimeFormat (DST-safe).
 */
function getZonedParts(date, timeZone = 'UTC') {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    parts[p.type] = p.value;
  }
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: dayMap[parts.weekday] ?? 0,
    hour: Number(parts.hour) === 24 ? 0 : Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/**
 * Convert a local wall-clock time (year, month, day, hour, minute) in `timeZone` to a UTC Date,
 * iterating once to handle DST offset transitions accurately.
 */
function zonedWallTimeToUtc({ year, month, day, hour, minute }, timeZone = 'UTC') {
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const actual = getZonedParts(new Date(guessUtc), timeZone);
  const actualAsUtc = Date.UTC(
    actual.year,
    actual.month - 1,
    actual.day,
    actual.hour,
    actual.minute,
    0,
    0
  );
  const diffMs = actualAsUtc - guessUtc;
  const corrected = new Date(guessUtc - diffMs);
  // Second pass for DST spring-forward/fall-back boundary
  const check = getZonedParts(corrected, timeZone);
  const checkAsUtc = Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute, 0, 0);
  return new Date(corrected.getTime() - (checkAsUtc - guessUtc));
}

function computeNextRunAt(schedule, fromDate = new Date()) {
  const tz = schedule.timezone || 'UTC';
  const times = (schedule.timesOfDay && schedule.timesOfDay.length ? schedule.timesOfDay : ['09:00'])
    .map((t) => {
      const [h, m] = String(t).split(':').map(Number);
      return { hour: Number.isFinite(h) ? h : 9, minute: Number.isFinite(m) ? m : 0 };
    })
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));

  const allowedDays =
    schedule.strategy === 'weekly' && Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length
      ? new Set(schedule.daysOfWeek)
      : null;

  const baseParts = getZonedParts(fromDate, tz);

  for (let dayOffset = 0; dayOffset <= 14; dayOffset += 1) {
    const probe = new Date(Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day + dayOffset, 12, 0));
    const probeParts = getZonedParts(probe, tz);

    if (allowedDays && !allowedDays.has(probeParts.weekday)) {
      continue;
    }

    for (const tm of times) {
      const candidate = zonedWallTimeToUtc(
        {
          year: probeParts.year,
          month: probeParts.month,
          day: probeParts.day,
          hour: tm.hour,
          minute: tm.minute,
        },
        tz
      );
      if (candidate.getTime() > fromDate.getTime() + 1000) {
        return candidate;
      }
    }
  }

  return new Date(fromDate.getTime() + 24 * 60 * 60 * 1000);
}

function isInQuietHours(date, timeZone = 'UTC', quietStartHour = 2, quietEndHour = 6) {
  const { hour } = getZonedParts(date, timeZone);
  return hour >= quietStartHour && hour < quietEndHour;
}

async function reserveEndMinuteSlot(minuteKey, sellerHourKey, maxEndsPerMinute, maxEndsPerHourPerSeller) {
  const client = getRedisClient();
  if (client && client.status === 'ready') {
    const minCount = await client.incr(`spread:min:${minuteKey}`);
    if (minCount === 1) await client.expire(`spread:min:${minuteKey}`, 7 * 86400);
    if (minCount > maxEndsPerMinute) {
      await client.decr(`spread:min:${minuteKey}`);
      return false;
    }
    const hrCount = await client.incr(`spread:sellerhr:${sellerHourKey}`);
    if (hrCount === 1) await client.expire(`spread:sellerhr:${sellerHourKey}`, 7 * 86400);
    if (hrCount > maxEndsPerHourPerSeller) {
      await client.decr(`spread:sellerhr:${sellerHourKey}`);
      await client.decr(`spread:min:${minuteKey}`);
      return false;
    }
    return true;
  }

  const minCur = memoryMinuteBuckets.get(minuteKey) || 0;
  if (minCur >= maxEndsPerMinute) return false;
  const hrCur = memorySellerHourBuckets.get(sellerHourKey) || 0;
  if (hrCur >= maxEndsPerHourPerSeller) return false;

  memoryMinuteBuckets.set(minuteKey, minCur + 1);
  memorySellerHourBuckets.set(sellerHourKey, hrCur + 1);
  return true;
}

async function assignSpreadEndTime({
  startsAt,
  durationHours = 72,
  endSpreadMinutes = 30,
  sellerId,
  timezone = 'UTC',
  settings = null,
}) {
  const auto = settings?.automation || {};
  const maxEndsPerMinute = auto.maxEndsPerMinute || 10;
  const maxEndsPerHourPerSeller = auto.maxEndsPerHourPerSeller || 20;

  let baseMs = new Date(startsAt).getTime() + durationHours * 3600 * 1000;
  // Round to minute boundary
  baseMs = Math.ceil(baseMs / 60_000) * 60_000;

  // Shift out of quiet window (02:00-06:00 local)
  while (isInQuietHours(new Date(baseMs), timezone)) {
    baseMs += 30 * 60_000;
  }

  const maxSearchMinutes = Math.max(endSpreadMinutes, 120);
  for (let offset = 0; offset <= maxSearchMinutes; offset += 1) {
    const candidateMs = baseMs + offset * 60_000;
    if (isInQuietHours(new Date(candidateMs), timezone)) continue;
    const minuteKey = Math.floor(candidateMs / 60_000).toString();
    const sellerHourKey = `${sellerId}:${Math.floor(candidateMs / 3600_000)}`;
    const ok = await reserveEndMinuteSlot(
      minuteKey,
      sellerHourKey,
      maxEndsPerMinute,
      maxEndsPerHourPerSeller
    );
    if (ok) {
      return new Date(candidateMs);
    }
  }

  return new Date(baseMs + (endSpreadMinutes + 1) * 60_000);
}

async function runScheduleOnce(scheduleId, { now = new Date() } = {}) {
  const schedule = await ListingSchedule.findById(scheduleId);
  if (!schedule || !schedule.active) {
    return { skipped: true, reason: 'Schedule inactive or not found' };
  }

  // Atomic conditional claim so catch-up or concurrent workers never double-publish the same slot
  const nextRun = computeNextRunAt(schedule, now);
  const claimed = await ListingSchedule.findOneAndUpdate(
    {
      _id: schedule._id,
      active: true,
      $or: [{ lastRunAt: null }, { lastRunAt: { $lt: new Date(now.getTime() - 30_000) } }],
    },
    { $set: { lastRunAt: now, nextRunAt: nextRun } },
    { new: true }
  );
  if (!claimed) {
    return { skipped: true, reason: 'Already claimed for this run window' };
  }

  const seller = await User.findById(schedule.sellerId);
  const settings = await getAutomationSettings();

  const canPublish =
    seller &&
    seller.accountStatus === 'active' &&
    seller.sellerStatus === 'approved' &&
    seller.emailVerified &&
    can(seller, 'listing:publish') &&
    !(seller.automationPausedUntil && new Date(seller.automationPausedUntil) > now) &&
    settings?.automation?.enabled !== false &&
    !settings?.automation?.killSwitch;

  if (!canPublish) {
    schedule.active = false;
    schedule.pausedReason = 'Seller not eligible to publish at scheduled run time';
    await schedule.save();
    if (seller) {
      await Notification.create({
        userId: seller._id,
        type: 'automation_update',
        message: `Schedule "${schedule.name}" was auto-paused: ${schedule.pausedReason}`,
      });
    }
    return { paused: true, reason: schedule.pausedReason };
  }

  const drafts = await Auction.find({
    sellerId: seller._id,
    queuedForSchedule: schedule._id,
    status: 'draft',
    moderationStatus: { $in: ['live_ok'] },
  })
    .sort({ schedulePosition: 1, createdAt: 1 })
    .limit(schedule.perRun);

  if (drafts.length === 0) {
    return { publishedCount: 0 };
  }

  const tierCfg = getTierConfig(seller, settings);
  try {
    await reserveDailyQuota(seller._id.toString(), drafts.length, tierCfg.dailyRowsQuota);
  } catch (err) {
    schedule.consecutiveFailures += 1;
    if (schedule.consecutiveFailures >= 3) {
      schedule.active = false;
      schedule.pausedReason = err.message || 'Repeated quota failures';
    }
    await schedule.save();
    return { publishedCount: 0, error: err.message };
  }

  let publishedCount = 0;
  for (const draft of drafts) {
    const startsAt = new Date(now.getTime() + 5000);
    const endsAt = await assignSpreadEndTime({
      startsAt,
      durationHours: schedule.durationHours,
      endSpreadMinutes: schedule.endSpreadMinutes,
      sellerId: seller._id.toString(),
      timezone: schedule.timezone,
      settings,
    });

    const updated = await Auction.findOneAndUpdate(
      { _id: draft._id, status: 'draft' },
      {
        $set: {
          startsAt,
          endsAt,
          status: 'scheduled',
          queuedForSchedule: null,
          rulesSnapshot: {
            antiSnipingWindowSec: settings?.auctionDefaults?.antiSnipingWindowSec ?? 60,
            antiSnipingExtensionSec: settings?.auctionDefaults?.antiSnipingExtensionSec ?? 60,
            maxExtensions: settings?.auctionDefaults?.maxExtensions ?? 20,
          },
        },
      },
      { new: true }
    );

    if (updated) {
      await scheduleAuctionJobs(updated);
      publishedCount += 1;
    }
  }

  schedule.consecutiveFailures = 0;
  await schedule.save();

  return { publishedCount, nextRunAt: nextRun };
}

async function catchUpDueSchedules({ now = new Date() } = {}) {
  const due = await ListingSchedule.find({
    active: true,
    nextRunAt: { $lte: now },
  }).select('_id');

  const results = [];
  for (const s of due) {
    results.push(await runScheduleOnce(s._id, { now }));
  }
  return results;
}

function previewScheduleTimeline(schedule, itemCount = 6) {
  const items = [];
  let cursor = new Date();
  const perRun = Math.max(1, schedule.perRun || 2);

  while (items.length < itemCount) {
    const runAt = computeNextRunAt(schedule, cursor);
    for (let i = 0; i < perRun && items.length < itemCount; i += 1) {
      const endsAt = new Date(
        runAt.getTime() + (schedule.durationHours || 72) * 3600_000 + i * 60_000
      );
      items.push({
        slot: items.length + 1,
        startsAt: runAt.toISOString(),
        endsAt: endsAt.toISOString(),
      });
    }
    cursor = runAt;
  }

  return items;
}

module.exports = {
  getZonedParts,
  zonedWallTimeToUtc,
  computeNextRunAt,
  isInQuietHours,
  assignSpreadEndTime,
  resetSpreadBuckets,
  runScheduleOnce,
  catchUpDueSchedules,
  previewScheduleTimeline,
};
