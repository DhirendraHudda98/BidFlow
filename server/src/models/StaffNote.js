const mongoose = require('mongoose');

const staffNoteSchema = new mongoose.Schema(
  {
    targetType: {
      type: String,
      required: true,
      enum: ['User', 'Auction'],
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
  },
  { timestamps: true }
);

staffNoteSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

module.exports = mongoose.model('StaffNote', staffNoteSchema);
