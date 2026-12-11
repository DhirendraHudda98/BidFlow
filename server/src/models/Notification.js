const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'outbid',
        'won',
        'lost',
        'ending_soon',
        'sold',
        'unsold',
        'seller_application_received',
        'seller_approved',
        'seller_rejected',
        'seller_needs_info',
        'seller_suspended',
        'listing_hidden',
        'staff_new_application',
        'report_resolved',
        'announcement',
        'automation_update',
      ],
      required: true,
    },
    auctionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Auction',
      default: null,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Notification', notificationSchema);
