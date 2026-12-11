const Category = require('../models/Category');
const SiteBanner = require('../models/SiteBanner');
const Auction = require('../models/Auction');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { recordAudit } = require('../utils/audit');

const listCategories = asyncHandler(async (_req, res) => {
  const items = await Category.find({}).sort({ order: 1, name: 1 }).lean();
  res.status(200).json({ items });
});

const createCategory = asyncHandler(async (req, res) => {
  const { name, slug, icon = 'Tag', order = 0, active = true } = req.body;
  const cleanSlug = String(slug || name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-');
  if (!name || !cleanSlug) {
    throw ApiError.badRequest('Category name and slug are required', undefined, 'INVALID_CATEGORY');
  }
  const existing = await Category.findOne({ slug: cleanSlug }).lean();
  if (existing) {
    throw ApiError.conflict('Category slug already exists', 'SLUG_TAKEN');
  }
  const cat = await Category.create({ name: name.trim(), slug: cleanSlug, icon, order, active });
  await recordAudit(req, {
    action: 'category.created',
    targetType: 'Category',
    targetId: cat._id,
    after: cat.toObject(),
  });
  res.status(201).json({ category: cat });
});

const updateCategory = asyncHandler(async (req, res) => {
  const cat = await Category.findById(req.params.id);
  if (!cat) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  const before = cat.toObject();
  if (req.body.name !== undefined) cat.name = String(req.body.name).trim();
  if (req.body.icon !== undefined) cat.icon = String(req.body.icon).trim();
  if (req.body.order !== undefined) cat.order = Number(req.body.order);
  if (req.body.active !== undefined) cat.active = Boolean(req.body.active);
  await cat.save();

  await recordAudit(req, {
    action: 'category.updated',
    targetType: 'Category',
    targetId: cat._id,
    before,
    after: cat.toObject(),
  });
  res.status(200).json({ category: cat });
});

const reorderCategories = asyncHandler(async (req, res) => {
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
  await Promise.all(
    orderedIds.map((id, idx) => Category.updateOne({ _id: id }, { $set: { order: idx } }))
  );
  await recordAudit(req, {
    action: 'category.reordered',
    targetType: 'Category',
    targetId: 'batch',
    after: { orderedIds },
  });
  res.status(200).json({ ok: true });
});

const deleteCategory = asyncHandler(async (req, res) => {
  const cat = await Category.findById(req.params.id);
  if (!cat) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  const liveCount = await Auction.countDocuments({ category: cat.name, status: 'live' });
  if (liveCount > 0 && !req.query.force) {
    throw ApiError.conflict(
      `Category has ${liveCount} live auction(s); deactivate it or pass force=true`,
      'CATEGORY_IN_USE'
    );
  }
  await cat.deleteOne();
  await recordAudit(req, {
    action: 'category.deleted',
    targetType: 'Category',
    targetId: cat._id,
    before: cat.toObject(),
  });
  res.status(200).json({ ok: true });
});

const listBanners = asyncHandler(async (_req, res) => {
  const items = await SiteBanner.find({}).sort({ createdAt: -1 }).lean();
  res.status(200).json({ items });
});

const createBanner = asyncHandler(async (req, res) => {
  const { text, link = '', theme = 'info', audience = 'all', active = true } = req.body;
  if (!text || !String(text).trim()) {
    throw ApiError.badRequest('Banner text is required', undefined, 'INVALID_BANNER');
  }
  const banner = await SiteBanner.create({
    text: String(text).trim(),
    link: String(link).trim(),
    theme,
    audience,
    active: Boolean(active),
    createdBy: req.user._id,
  });
  await recordAudit(req, {
    action: 'banner.created',
    targetType: 'SiteBanner',
    targetId: banner._id,
    after: banner.toObject(),
  });
  res.status(201).json({ banner });
});

const updateBanner = asyncHandler(async (req, res) => {
  const banner = await SiteBanner.findById(req.params.id);
  if (!banner) throw ApiError.notFound('Banner not found', 'BANNER_NOT_FOUND');

  if (req.body.text !== undefined) banner.text = String(req.body.text).trim();
  if (req.body.link !== undefined) banner.link = String(req.body.link).trim();
  if (req.body.theme !== undefined) banner.theme = req.body.theme;
  if (req.body.audience !== undefined) banner.audience = req.body.audience;
  if (req.body.active !== undefined) banner.active = Boolean(req.body.active);
  await banner.save();

  await recordAudit(req, {
    action: 'banner.updated',
    targetType: 'SiteBanner',
    targetId: banner._id,
    after: banner.toObject(),
  });
  res.status(200).json({ banner });
});

const deleteBanner = asyncHandler(async (req, res) => {
  const banner = await SiteBanner.findByIdAndDelete(req.params.id);
  if (!banner) throw ApiError.notFound('Banner not found', 'BANNER_NOT_FOUND');
  await recordAudit(req, {
    action: 'banner.deleted',
    targetType: 'SiteBanner',
    targetId: banner._id,
  });
  res.status(200).json({ ok: true });
});

module.exports = {
  listCategories,
  createCategory,
  updateCategory,
  reorderCategories,
  deleteCategory,
  listBanners,
  createBanner,
  updateBanner,
  deleteBanner,
};
