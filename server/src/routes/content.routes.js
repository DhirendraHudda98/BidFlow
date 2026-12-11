const express = require('express');
const Category = require('../models/Category');
const SiteBanner = require('../models/SiteBanner');
const UserSettings = require('../models/UserSettings');
const User = require('../models/User');
const Auction = require('../models/Auction');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

router.get(
  '/active',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const [categories, banners, aggCounts] = await Promise.all([
      Category.find({ active: true }).sort({ order: 1, name: 1 }).lean(),
      SiteBanner.find({
        active: true,
        $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
      })
        .sort({ createdAt: -1 })
        .limit(3)
        .lean(),
      Auction.aggregate([
        { $match: { status: 'live', moderationStatus: { $ne: 'hidden' } } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
      ]),
    ]);
    const countMap = Object.fromEntries(aggCounts.map((c) => [c._id, c.count]));
    const enrichedCategories = categories.map((cat) => ({
      ...cat,
      itemCount: countMap[cat.name] || 0,
    }));
    res.status(200).json({ categories: enrichedCategories, categoryCounts: countMap, banners });
  })
);

router.get(
  '/store/:slug',
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase().trim();
    const settings = await UserSettings.findOne({ 'seller.storeSlug': slug }).lean();
    if (!settings) {
      throw ApiError.notFound('Storefront not found', 'STORE_NOT_FOUND');
    }

    const seller = await User.findById(settings.userId)
      .select('name avatarUrl sellerStatus accountStatus createdAt')
      .lean();
    if (!seller || seller.accountStatus === 'banned') {
      throw ApiError.notFound('Storefront not found', 'STORE_NOT_FOUND');
    }

    const auctions = await Auction.find({
      sellerId: seller._id,
      status: { $in: ['live', 'scheduled'] },
      moderationStatus: 'live_ok',
    })
      .sort({ endsAt: 1 })
      .limit(24)
      .lean();

    res.status(200).json({
      store: {
        slug,
        storeName: settings.seller?.storeName || seller.name,
        storeBio: settings.seller?.storeBio || '',
        shipsFrom: settings.seller?.shipsFrom || '',
        returnPolicy: settings.seller?.returnPolicy || '7days',
        returnPolicyText: settings.seller?.returnPolicyText || '',
        vacationMode: settings.seller?.vacationMode || { enabled: false },
      },
      seller,
      auctions,
    });
  })
);

module.exports = router;
