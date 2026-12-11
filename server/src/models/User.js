const mongoose = require('mongoose');

const sellerProfileSchema = new mongoose.Schema(
  {
    displayName: { type: String, trim: true, maxlength: 80, default: '' },
    bio: { type: String, trim: true, maxlength: 600, default: '' },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    country: { type: String, trim: true, maxlength: 60, default: '' },
    businessType: {
      type: String,
      enum: ['individual', 'business'],
      default: 'individual',
    },
    businessName: { type: String, trim: true, maxlength: 120, default: '' },
    taxId: { type: String, trim: true, maxlength: 60, default: '' },
    payoutPlaceholder: { type: String, trim: true, maxlength: 120, default: '' },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'moderator', 'admin'],
      default: 'user',
    },
    accountType: {
      type: String,
      enum: ['buyer', 'seller'],
      default: 'buyer',
    },
    sellerStatus: {
      type: String,
      enum: ['unverified', 'pending', 'approved', 'rejected', 'suspended', null],
      default: null,
    },
    legacyApproved: {
      type: Boolean,
      default: false,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    emailVerifyTokenHash: {
      type: String,
      select: false,
    },
    emailVerifyExpiresAt: {
      type: Date,
      select: false,
    },
    emailVerifyLastSentAt: {
      type: Date,
      select: false,
    },
    accountStatus: {
      type: String,
      enum: ['active', 'banned'],
      default: 'active',
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    sellerCooldownUntil: {
      type: Date,
      default: null,
    },
    sellerSuspendedUntil: {
      type: Date,
      default: null,
    },
    sellerProfile: {
      type: sellerProfileSchema,
      default: () => ({}),
    },
    avatarUrl: { type: String, default: '' },
    bio: { type: String, trim: true, maxlength: 280, default: '' },
    location: { type: String, trim: true, maxlength: 80, default: '' },
    pendingEmail: { type: String, lowercase: true, trim: true, default: null },
    pendingEmailTokenHash: { type: String, select: false },
    pendingEmailExpiresAt: { type: Date, select: false },
    pendingEmailCancelTokenHash: { type: String, select: false },
    pendingEmailCancelExpiresAt: { type: Date, select: false },
    lastPasswordChangeAt: { type: Date, default: null },
    passwordHistory: { type: [String], select: false, default: [] },
    reauthAt: { type: Date, select: false, default: null },
    totpEnabled: { type: Boolean, default: false },
    totpSecretEnc: { type: String, select: false, default: null },
    backupCodeHashes: { type: [String], select: false, default: [] },
    deletedAt: { type: Date, default: null },
    deletionScheduledFor: { type: Date, default: null },
    permissionGrants: { type: [String], default: [] },
    permissionDenies: { type: [String], default: [] },
    automationTier: { type: Number, enum: [0, 1, 2], default: 0 },
    automationPausedUntil: { type: Date, default: null },
    automationPauseReason: { type: String, default: '' },
    automationStats: {
      approvedAutomatedListings: { type: Number, default: 0 },
      rejectedAutomatedListings: { type: Number, default: 0 },
    },
    isHouseAccount: { type: Boolean, default: false, index: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.passwordHistory;
        delete ret.totpSecretEnc;
        delete ret.backupCodeHashes;
        delete ret.pendingEmailTokenHash;
        delete ret.pendingEmailExpiresAt;
        delete ret.pendingEmailCancelTokenHash;
        delete ret.pendingEmailCancelExpiresAt;
        delete ret.reauthAt;
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model('User', userSchema);
