const mongoose = require('mongoose');

const attributeSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    type: { type: String, enum: ['text', 'number', 'enum', 'boolean'], default: 'text' },
    options: { type: [String], default: [] },
    unit: { type: String, default: '' },
    required: { type: Boolean, default: false },
    searchable: { type: Boolean, default: false },
  },
  { _id: false }
);

const categoryTemplateSchema = new mongoose.Schema(
  {
    categoryName: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    attributes: { type: [attributeSchema], default: [] },
    conditionScale: {
      type: [String],
      default: ['new', 'like_new', 'good', 'fair', 'for_parts'],
    },
    prohibitedKeywords: { type: [String], default: [] },
    highRiskBrands: { type: [String], default: [] },
    suggestedDurations: { type: [Number], default: [24, 48, 72, 168] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CategoryTemplate', categoryTemplateSchema);
