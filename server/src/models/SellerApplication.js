const mongoose = require('mongoose');

const documentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['id_front', 'id_back', 'selfie', 'address_proof', 'business_doc'],
      required: true,
    },
    storageKey: { type: String, required: true },
    originalName: { type: String, default: '' },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const internalNoteSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true },
    note: { type: String, required: true, trim: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const sellerApplicationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['draft', 'pending', 'approved', 'rejected', 'needs_info', 'withdrawn'],
      default: 'draft',
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    profileSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    documents: {
      type: [documentSchema],
      default: [],
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    claimExpiresAt: {
      type: Date,
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    decisionReason: {
      type: String,
      default: '',
      trim: true,
    },
    requiredDocumentTypes: {
      type: [String],
      default: [],
    },
    internalNotes: {
      type: [internalNoteSchema],
      default: [],
    },
    attemptNumber: {
      type: Number,
      default: 1,
      min: 1,
    },
    version: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

sellerApplicationSchema.index({ status: 1, submittedAt: 1 });
sellerApplicationSchema.index({ userId: 1, attemptNumber: -1 });

module.exports = mongoose.model('SellerApplication', sellerApplicationSchema);
