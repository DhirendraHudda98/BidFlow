const mongoose = require('mongoose');

const approvalRequestSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      enum: ['auction:forceCancel', 'user:ban', 'role:assign'],
    },
    targetType: {
      type: String,
      required: true,
      enum: ['Auction', 'User'],
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'expired'],
      default: 'pending',
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    decidedAt: {
      type: Date,
      default: null,
    },
    decisionNote: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

approvalRequestSchema.index({ status: 1, expiresAt: 1 });
approvalRequestSchema.index({ requestedBy: 1, createdAt: -1 });

module.exports = mongoose.model('ApprovalRequest', approvalRequestSchema);
