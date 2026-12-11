const mongoose = require('mongoose');

const imageAssetSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    storageKey: { type: String, required: true, unique: true },
    url: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    sha256: { type: String, required: true, index: true },
    phash: { type: String, default: '', index: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    exifStripped: { type: Boolean, default: true },
    flags: {
      possibleFace: { type: Boolean, default: false },
      possibleDocument: { type: Boolean, default: false },
      lowQuality: { type: Boolean, default: false },
      blurry: { type: Boolean, default: false },
      dark: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ImageAsset', imageAssetSchema);
