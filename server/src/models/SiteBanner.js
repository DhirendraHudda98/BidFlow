const mongoose = require('mongoose');

const siteBannerSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 240 },
    link: { type: String, trim: true, default: '' },
    theme: {
      type: String,
      enum: ['info', 'warning', 'success', 'danger'],
      default: 'info',
    },
    audience: {
      type: String,
      enum: ['all', 'buyers', 'sellers'],
      default: 'all',
    },
    startsAt: { type: Date, default: Date.now },
    endsAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SiteBanner', siteBannerSchema);
