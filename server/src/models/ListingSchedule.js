const mongoose = require('mongoose');

const listingScheduleSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    active: { type: Boolean, default: true, index: true },
    timezone: { type: String, default: 'UTC' },
    strategy: {
      type: String,
      enum: ['per_day', 'fixed_times', 'weekly'],
      default: 'per_day',
    },
    timesOfDay: { type: [String], default: ['09:00'] },
    daysOfWeek: { type: [Number], default: [1, 2, 3, 4, 5] },
    perRun: { type: Number, default: 2, min: 1, max: 50 },
    queueOrder: { type: String, enum: ['fifo', 'random', 'by_priority'], default: 'fifo' },
    durationHours: { type: Number, default: 72, min: 1, max: 720 },
    endSpreadMinutes: { type: Number, default: 30, min: 0, max: 240 },
    nextRunAt: { type: Date, default: null, index: true },
    lastRunAt: { type: Date, default: null },
    consecutiveFailures: { type: Number, default: 0 },
    pausedReason: { type: String, default: '' },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ListingSchedule', listingScheduleSchema);
