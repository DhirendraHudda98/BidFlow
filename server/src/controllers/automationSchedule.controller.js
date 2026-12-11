const ListingSchedule = require('../models/ListingSchedule');
const Auction = require('../models/Auction');
const { computeNextRunAt, previewScheduleTimeline, runScheduleOnce } = require('../automation/schedule.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const listSchedules = asyncHandler(async (req, res) => {
  const schedules = await ListingSchedule.find({ sellerId: req.user._id })
    .sort({ createdAt: -1 })
    .lean();

  const counts = await Auction.aggregate([
    { $match: { sellerId: req.user._id, queuedForSchedule: { $ne: null }, status: 'draft' } },
    { $group: { _id: '$queuedForSchedule', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

  res.status(200).json({
    schedules: schedules.map((s) => ({
      ...s,
      queuedCount: countMap.get(s._id.toString()) || 0,
    })),
  });
});

const createSchedule = asyncHandler(async (req, res) => {
  const payload = req.body;
  const nextRunAt = computeNextRunAt(payload, new Date());

  const schedule = await ListingSchedule.create({
    sellerId: req.user._id,
    name: payload.name,
    active: payload.active ?? true,
    timezone: payload.timezone || 'UTC',
    strategy: payload.strategy || 'per_day',
    timesOfDay: payload.timesOfDay || ['09:00'],
    daysOfWeek: payload.daysOfWeek || [1, 2, 3, 4, 5],
    perRun: payload.perRun || 2,
    queueOrder: payload.queueOrder || 'fifo',
    durationHours: payload.durationHours || 72,
    endSpreadMinutes: payload.endSpreadMinutes ?? 30,
    nextRunAt,
  });

  res.status(201).json({ schedule });
});

const updateSchedule = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id });
  if (!schedule) {
    throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');
  }

  const fields = [
    'name',
    'active',
    'timezone',
    'strategy',
    'timesOfDay',
    'daysOfWeek',
    'perRun',
    'queueOrder',
    'durationHours',
    'endSpreadMinutes',
  ];
  for (const f of fields) {
    if (req.body[f] !== undefined) schedule[f] = req.body[f];
  }
  if (req.body.active === true) {
    schedule.pausedReason = '';
    schedule.consecutiveFailures = 0;
  }
  schedule.nextRunAt = computeNextRunAt(schedule, new Date());
  await schedule.save();

  res.status(200).json({ schedule });
});

const listScheduleQueue = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!schedule) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

  const items = await Auction.find({
    sellerId: req.user._id,
    queuedForSchedule: schedule._id,
    status: 'draft',
  })
    .sort({ schedulePosition: 1, createdAt: 1 })
    .select('title category startPrice schedulePosition moderationStatus createdAt')
    .lean();

  res.status(200).json({ items });
});

const enqueueDrafts = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id });
  if (!schedule) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

  const { auctionIds } = req.body;
  const maxPosDoc = await Auction.findOne({
    sellerId: req.user._id,
    queuedForSchedule: schedule._id,
  })
    .sort({ schedulePosition: -1 })
    .select('schedulePosition')
    .lean();
  let nextPos = (maxPosDoc?.schedulePosition || 0) + 1;

  let enqueued = 0;
  for (const id of auctionIds) {
    const resUpdate = await Auction.updateOne(
      { _id: id, sellerId: req.user._id, status: 'draft' },
      { $set: { queuedForSchedule: schedule._id, schedulePosition: nextPos } }
    );
    if (resUpdate.modifiedCount > 0) {
      enqueued += 1;
      nextPos += 1;
    }
  }

  res.status(200).json({ enqueued });
});

const reorderQueue = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id });
  if (!schedule) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

  const { auctionIds } = req.body;
  for (let i = 0; i < auctionIds.length; i += 1) {
    await Auction.updateOne(
      { _id: auctionIds[i], sellerId: req.user._id, queuedForSchedule: schedule._id },
      { $set: { schedulePosition: i + 1 } }
    );
  }

  res.status(200).json({ reordered: auctionIds.length });
});

const previewSchedule = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!schedule) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

  const itemCount = Math.min(20, Math.max(1, Number(req.query.count) || 6));
  const timeline = previewScheduleTimeline(schedule, itemCount);
  res.status(200).json({ timeline });
});

const triggerScheduleNow = asyncHandler(async (req, res) => {
  const schedule = await ListingSchedule.findOne({ _id: req.params.id, sellerId: req.user._id }).lean();
  if (!schedule) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

  const result = await runScheduleOnce(schedule._id);
  res.status(200).json({ result });
});

module.exports = {
  listSchedules,
  createSchedule,
  updateSchedule,
  listScheduleQueue,
  enqueueDrafts,
  reorderQueue,
  previewSchedule,
  triggerScheduleNow,
};
