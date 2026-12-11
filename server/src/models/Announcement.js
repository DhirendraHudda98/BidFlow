const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    audience: {
      type: String,
      enum: ['all', 'buyers', 'sellers', 'staff'],
      default: 'all',
    },
    channels: {
      inAppBanner: { type: Boolean, default: false },
      inAppNotification: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
    },
    critical: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'sent', 'cancelled'],
      default: 'sent',
    },
    scheduledFor: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    stats: {
      targetCount: { type: Number, default: 0 },
      sentCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

announcementSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Announcement', announcementSchema);
