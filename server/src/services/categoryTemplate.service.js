const mongoose = require('mongoose');
const CategoryTemplate = require('../models/CategoryTemplate');

const DEFAULT_TEMPLATES = [
  {
    categoryName: 'Cameras',
    slug: 'cameras',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', required: true, searchable: true },
      { key: 'model', label: 'Model', type: 'text', required: true, searchable: true },
      { key: 'mount', label: 'Lens Mount', type: 'text', searchable: true },
      { key: 'shutterCount', label: 'Shutter Count', type: 'number', unit: 'actuations' },
      {
        key: 'format',
        label: 'Format',
        type: 'enum',
        options: ['35mm Film', 'Medium Format', 'Full Frame Digital', 'APS-C', 'Micro Four Thirds'],
        searchable: true,
      },
      { key: 'includesLens', label: 'Includes Lens', type: 'boolean' },
    ],
    prohibitedKeywords: ['hidden spy camera', 'illegal surveillance'],
    highRiskBrands: ['leica', 'hasselblad'],
    suggestedDurations: [24, 48, 72, 168],
  },
  {
    categoryName: 'Watches',
    slug: 'watches',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', required: true, searchable: true },
      { key: 'model', label: 'Model / Reference', type: 'text', required: true, searchable: true },
      {
        key: 'movement',
        label: 'Movement',
        type: 'enum',
        options: ['Automatic', 'Manual Wind', 'Quartz', 'Solar', 'Smartwatch'],
        searchable: true,
      },
      { key: 'caseSizeMm', label: 'Case Diameter', type: 'number', unit: 'mm', searchable: true },
      { key: 'boxAndPapers', label: 'Box & Papers Included', type: 'boolean', searchable: true },
    ],
    prohibitedKeywords: ['replica', 'super clone', 'aaa copy'],
    highRiskBrands: ['rolex', 'omega', 'patek philippe', 'audemars piguet', 'cartier', 'tag heuer'],
    suggestedDurations: [48, 72, 168],
  },
  {
    categoryName: 'Sneakers',
    slug: 'sneakers',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', required: true, searchable: true },
      { key: 'model', label: 'Silhouette / Model', type: 'text', required: true, searchable: true },
      { key: 'sizeUs', label: 'US Size', type: 'number', unit: 'US', required: true, searchable: true },
      { key: 'colorway', label: 'Colorway', type: 'text', searchable: true },
      { key: 'originalBox', label: 'Original Box', type: 'boolean', searchable: true },
    ],
    prohibitedKeywords: ['ua pair', 'replica', 'knockoff'],
    highRiskBrands: ['nike', 'jordan', 'yeezy', 'travis scott', 'off-white'],
    suggestedDurations: [24, 48, 72],
  },
  {
    categoryName: 'Guitars/Instruments',
    slug: 'guitars-instruments',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', required: true, searchable: true },
      { key: 'model', label: 'Model', type: 'text', required: true, searchable: true },
      {
        key: 'instrumentType',
        label: 'Type',
        type: 'enum',
        options: ['Electric Guitar', 'Acoustic Guitar', 'Bass', 'Synthesizer', 'Amp', 'Other'],
        searchable: true,
      },
      { key: 'year', label: 'Year', type: 'number', searchable: true },
      { key: 'caseIncluded', label: 'Case Included', type: 'boolean' },
    ],
    prohibitedKeywords: ['ivory', 'endangered rosewood without cites'],
    highRiskBrands: ['fender', 'gibson', 'martin', 'prs'],
    suggestedDurations: [48, 72, 168],
  },
  {
    categoryName: 'Consoles/Games',
    slug: 'consoles-games',
    attributes: [
      { key: 'platform', label: 'Platform', type: 'text', required: true, searchable: true },
      { key: 'storageGb', label: 'Storage', type: 'number', unit: 'GB', searchable: true },
      {
        key: 'region',
        label: 'Region',
        type: 'enum',
        options: ['NTSC-U', 'PAL', 'NTSC-J', 'Region Free'],
        searchable: true,
      },
      { key: 'cib', label: 'Complete in Box (CIB)', type: 'boolean', searchable: true },
    ],
    prohibitedKeywords: ['modded pirated', 'rom loaded', 'jailbroken with games'],
    highRiskBrands: ['nintendo', 'sony', 'playstation'],
    suggestedDurations: [24, 48, 72],
  },
  {
    categoryName: 'Phones',
    slug: 'phones',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', required: true, searchable: true },
      { key: 'model', label: 'Model', type: 'text', required: true, searchable: true },
      { key: 'storageGb', label: 'Storage', type: 'number', unit: 'GB', required: true, searchable: true },
      { key: 'unlocked', label: 'Carrier Unlocked', type: 'boolean', searchable: true },
      { key: 'batteryHealth', label: 'Battery Health', type: 'number', unit: '%' },
    ],
    prohibitedKeywords: ['icloud locked', 'mdm locked', 'blacklisted imei', 'stolen'],
    highRiskBrands: ['apple', 'samsung'],
    suggestedDurations: [24, 48, 72],
  },
  {
    categoryName: 'Collectibles',
    slug: 'collectibles',
    attributes: [
      { key: 'franchise', label: 'Franchise / Series', type: 'text', searchable: true },
      { key: 'year', label: 'Year', type: 'number', searchable: true },
      { key: 'graded', label: 'Professionally Graded', type: 'boolean', searchable: true },
      { key: 'gradeScore', label: 'Grade', type: 'text' },
    ],
    prohibitedKeywords: ['counterfeit', 'repro'],
    highRiskBrands: ['pokemon', 'lego', 'supreme', 'bearbrick'],
    suggestedDurations: [24, 48, 72, 168],
  },
  {
    categoryName: 'Books',
    slug: 'books',
    attributes: [
      { key: 'author', label: 'Author', type: 'text', searchable: true },
      { key: 'isbn', label: 'ISBN', type: 'text', searchable: true },
      {
        key: 'binding',
        label: 'Binding',
        type: 'enum',
        options: ['Hardcover', 'Paperback', 'Box Set'],
        searchable: true,
      },
      { key: 'firstEdition', label: 'First Edition', type: 'boolean', searchable: true },
    ],
    prohibitedKeywords: ['pirated pdf', 'photocopied'],
    highRiskBrands: [],
    suggestedDurations: [48, 72, 168],
  },
  {
    categoryName: 'Other',
    slug: 'other',
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text', searchable: true },
      { key: 'material', label: 'Material', type: 'text' },
      { key: 'dimensions', label: 'Dimensions', type: 'text' },
    ],
    prohibitedKeywords: ['weapon', 'firearm', 'ammunition', 'prescription drug', 'counterfeit'],
    highRiskBrands: [],
    suggestedDurations: [24, 48, 72],
  },
];

async function ensureDefaultTemplates() {
  const count = await CategoryTemplate.countDocuments({});
  if (count >= DEFAULT_TEMPLATES.length) return;
  await Promise.all(
    DEFAULT_TEMPLATES.map((tpl) =>
      CategoryTemplate.findOneAndUpdate(
        { slug: tpl.slug },
        { $setOnInsert: tpl },
        { upsert: true }
      )
    )
  );
}

async function listTemplates() {
  await ensureDefaultTemplates();
  return CategoryTemplate.find({}).sort({ categoryName: 1 }).lean();
}

async function getTemplateByCategory(categoryOrId) {
  await ensureDefaultTemplates();
  const raw = String(categoryOrId || '').trim();
  let tpl = null;
  if (mongoose.isValidObjectId(raw)) {
    tpl = await CategoryTemplate.findById(raw).lean();
  }
  if (!tpl && raw) {
    tpl = await CategoryTemplate.findOne({
      $or: [
        { slug: raw.toLowerCase() },
        { categoryName: { $regex: `^${raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
      ],
    }).lean();
  }
  if (!tpl) {
    tpl = await CategoryTemplate.findOne({ slug: 'other' }).lean();
  }
  return tpl;
}

module.exports = {
  DEFAULT_TEMPLATES,
  ensureDefaultTemplates,
  listTemplates,
  getTemplateByCategory,
};
