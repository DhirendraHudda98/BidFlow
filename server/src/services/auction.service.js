const Auction = require('../models/Auction');
const Bid = require('../models/Bid');
const UserSettings = require('../models/UserSettings');
const AIJob = require('../models/AIJob');
const RiskFlag = require('../models/RiskFlag');
const PlatformSettings = require('../models/PlatformSettings');
const { getTemplateByCategory } = require('./categoryTemplate.service');
const { hammingDistance } = require('./imageAsset.service');
const ApiError = require('../utils/ApiError');
const maskName = require('../utils/maskName');
const {
  anonymizeBidder,
  getEffectiveIncrement,
  getMinNextBid,
  getReserveStatus,
} = require('../utils/bidRules');
const { scheduleAuctionJobs, cancelAuctionJobs } = require('../queues/auctionQueue');

function formatAuctionPublic(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject({ virtuals: false }) : { ...doc };
  const reservePrice = obj.reservePrice;
  delete obj.reservePrice;
  delete obj.proxyMaxBid;
  delete obj.proxyBidderId;
  delete obj.__v;

  const reserveMet =
    reservePrice === null || reservePrice === undefined
      ? true
      : obj.currentPrice >= reservePrice;

  return {
    ...obj,
    reserveMet,
    reserveStatus: getReserveStatus({ reservePrice, bidCount: obj.bidCount, currentPrice: obj.currentPrice }),
    minNextBid: getMinNextBid(obj),
    effectiveIncrement: getEffectiveIncrement(obj),
  };
}

async function listAuctions({ status, category, q, chip, maxPrice, sort = 'endingSoon', page = 1, limit = 12 }) {
  const filter = {
    moderationStatus: { $ne: 'hidden' },
  };
  if (status) {
    filter.status = status;
  } else {
    filter.status = { $ne: 'draft' };
  }
  if (category) {
    filter.category = category;
  }
  if (maxPrice !== undefined && Number.isFinite(Number(maxPrice))) {
    filter.currentPrice = { $lte: Number(maxPrice) };
  }
  if (chip === 'official') {
    filter.source = 'house';
  } else if (chip === 'charity') {
    filter.charityPercent = { $gt: 0 };
  } else if (chip === 'ending1h') {
    const now = new Date();
    filter.endsAt = { $gt: now, $lte: new Date(now.getTime() + 3600_000) };
  }
  if (q && q.trim()) {
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.title = { $regex: escaped, $options: 'i' };
  }

  const sortMap = {
    endingSoon: { endsAt: 1 },
    newest: { createdAt: -1 },
    priceAsc: { currentPrice: 1 },
    priceDesc: { currentPrice: -1 },
  };
  const sortOrder = sortMap[sort] || sortMap.endingSoon;
  const skip = (page - 1) * limit;

  const [rawItems, total] = await Promise.all([
    Auction.find(filter)
      .select('+reservePrice')
      .populate('sellerId', 'name sellerStatus')
      .sort(sortOrder)
      .skip(skip)
      .limit(limit),
    Auction.countDocuments(filter),
  ]);

  return {
    items: rawItems.map(formatAuctionPublic),
    page,
    limit,
    total,
  };
}

async function getAuctionDetail(auctionId) {
  const auction = await Auction.findById(auctionId)
    .select('+reservePrice')
    .populate('sellerId', 'name sellerStatus createdAt');

  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  const bids = await Bid.find({ auctionId: auction._id })
    .populate('bidderId', 'name')
    .sort({ createdAt: -1, amount: -1 })
    .limit(20);

  const maskedBids = bids.map((bid) => ({
    _id: bid._id,
    auctionId: bid.auctionId,
    bidderId: bid.bidderId?._id || bid.bidderId,
    bidderName: maskName(bid.bidderId?.name || 'Bidder'),
    bidderAlias: anonymizeBidder(bid.bidderId?._id || bid.bidderId, auction._id),
    amount: bid.amount,
    type: bid.type || 'manual',
    createdAt: bid.createdAt,
  }));

  const [sellerSettings, platformSettings] = await Promise.all([
    auction.sellerId
      ? UserSettings.findOne({ userId: auction.sellerId._id || auction.sellerId })
          .select('seller.storeSlug')
          .lean()
      : null,
    PlatformSettings.findOne({ key: 'global' }).select('ai.showAiBadgeToBuyers').lean(),
  ]);

  const publicAuction = formatAuctionPublic(auction);
  const showAiBadgeToBuyers = Boolean(platformSettings?.ai?.showAiBadgeToBuyers);
  if (!showAiBadgeToBuyers) {
    delete publicAuction.aiAssist;
  }

  return {
    auction: publicAuction,
    bids: maskedBids,
    sellerStoreSlug: sellerSettings?.seller?.storeSlug || null,
    showAiBadgeToBuyers,
    serverTime: new Date().toISOString(),
  };
}

async function createAuction(sellerId, data, sellerName = '') {
  const now = new Date();
  const startsAt = new Date(data.startsAt);
  const endsAt = new Date(data.endsAt);

  if (endsAt <= startsAt) {
    throw ApiError.badRequest('endsAt must be after startsAt', undefined, 'INVALID_DATES');
  }
  if (endsAt <= now) {
    throw ApiError.badRequest('endsAt must be in the future', undefined, 'INVALID_DATES');
  }

  const status = data.isDraft ? 'draft' : startsAt <= now ? 'live' : 'scheduled';

  let aiAssistRecord = undefined;
  let aiJobDoc = null;
  if (data.aiAssist?.jobId) {
    if (!data.isDraft && data.sellerAccuracyConfirmed !== true) {
      throw ApiError.badRequest(
        'Seller accuracy confirmation is required before publishing an AI-assisted listing',
        undefined,
        'ACCURACY_CONFIRMATION_REQUIRED'
      );
    }

    aiJobDoc = await AIJob.findOne({ _id: data.aiAssist.jobId, userId: sellerId }).lean();
    if (aiJobDoc && aiJobDoc.result?.draft) {
      const d = aiJobDoc.result.draft;
      const comparableFields = ['title', 'description', 'category', 'condition'];
      const fieldsSuggested = [];
      const fieldsEdited = [];
      const fieldsAcceptedAsIs = [];

      for (const f of comparableFields) {
        if (d[f] !== null && d[f] !== undefined && d[f] !== '') {
          fieldsSuggested.push(f);
          if (String(data[f] || '') === String(d[f])) {
            fieldsAcceptedAsIs.push(f);
          } else {
            fieldsEdited.push(f);
          }
        }
      }
      if (Array.isArray(d.tags) && d.tags.length > 0) {
        fieldsSuggested.push('tags');
        const sameTags =
          JSON.stringify([...(data.tags || [])].sort()) === JSON.stringify([...d.tags].sort());
        if (sameTags) fieldsAcceptedAsIs.push('tags');
        else fieldsEdited.push('tags');
      }

      const suggestedPricing = aiJobDoc.result?.pricing?.priceSuggestion || null;
      aiAssistRecord = {
        jobId: aiJobDoc._id,
        provider: aiJobDoc.provider || '',
        model: aiJobDoc.model || '',
        promptVersion: aiJobDoc.promptVersion || '',
        fieldsSuggested,
        fieldsEdited,
        fieldsAcceptedAsIs,
        confidence: aiJobDoc.result.confidence || {},
        accepted: true,
        priceSuggestionStartPrice: suggestedPricing ? suggestedPricing.startPrice : null,
        priceSuggestionMedian: suggestedPricing ? suggestedPricing.median : null,
        priceSuggestionKept: suggestedPricing
          ? Number(data.startPrice) === Number(suggestedPricing.startPrice)
          : null,
        createdAt: new Date(),
      };
    }
  }

  // Safety & moderation checks (prohibited items & high-risk brands)
  const template = await getTemplateByCategory(data.category).catch(() => null);
  const corpus = `${data.title || ''} ${data.description || ''} ${(data.tags || []).join(' ')} ${Object.values(
    data.attributes || {}
  ).join(' ')}`.toLowerCase();

  const prohibitedKeywords = template?.prohibitedKeywords || [];
  const prohibitedHit = prohibitedKeywords.some((kw) => corpus.includes(String(kw).toLowerCase()));
  const aiFlaggedProhibited = Boolean(aiJobDoc?.result?.flags?.prohibited);

  let moderationStatus = 'live_ok';
  if (!data.isDraft && prohibitedHit) {
    throw ApiError.badRequest(
      'This item may not be allowed on BidFlow. Please review and update your listing before publishing.',
      undefined,
      'PROHIBITED_ITEM'
    );
  }
  if (!data.isDraft && aiFlaggedProhibited) {
    const unchangedFromFlaggedAi =
      String(data.title || '') === String(aiJobDoc?.result?.draft?.title || '') &&
      String(data.description || '') === String(aiJobDoc?.result?.draft?.description || '');
    if (unchangedFromFlaggedAi) {
      throw ApiError.badRequest(
        'This item may not be allowed on BidFlow. Please review and update your listing before publishing.',
        undefined,
        'PROHIBITED_ITEM'
      );
    }
    moderationStatus = 'under_review';
  }

  const highRiskBrands = template?.highRiskBrands || [];
  const matchedHighRiskBrands = highRiskBrands.filter((b) =>
    corpus.includes(String(b).toLowerCase())
  );
  const aiHighRiskBrands = aiJobDoc?.result?.riskHints?.highRiskBrands || [];
  const allHighRiskBrands = Array.from(new Set([...matchedHighRiskBrands, ...aiHighRiskBrands]));

  if (allHighRiskBrands.length > 0 && !data.isDraft) {
    const settings = await PlatformSettings.findOne({}).select('ai.requireStaffReviewForHighRiskBrands').lean();
    if (settings?.ai?.requireStaffReviewForHighRiskBrands) {
      moderationStatus = 'under_review';
    }
  }

  const auction = await Auction.create({
    sellerId,
    title: data.title,
    description: data.description,
    category: data.category,
    images:
      Array.isArray(data.images) && data.images.length > 0
        ? data.images
        : ['/images/product.jpg'],
    attributes: data.attributes || {},
    condition: data.condition || '',
    tags: data.tags || [],
    imageHashes: data.imageHashes || [],
    sellerAccuracyConfirmedAt: data.sellerAccuracyConfirmed ? new Date() : null,
    ...(aiAssistRecord ? { aiAssist: aiAssistRecord } : {}),
    startPrice: data.startPrice,
    minIncrement: data.minIncrement ?? 1,
    currentPrice: data.startPrice,
    reservePrice: data.reservePrice ?? null,
    startsAt,
    endsAt,
    status,
    moderationStatus,
    sellerSnapshot: {
      sellerId,
      displayName: sellerName || 'Seller',
    },
  });

  if (allHighRiskBrands.length > 0) {
    await RiskFlag.create({
      ruleType: 'high_risk_brand',
      severity: 'medium',
      score: 55,
      userId: sellerId,
      auctionId: auction._id,
      evidence: {
        brands: allHighRiskBrands,
        category: data.category,
      },
    });
  }

  // Duplicate image check across OTHER sellers (same-seller relisting is allowed)
  const submittedHashes = (data.imageHashes || []).filter((h) => typeof h === 'string' && h.length === 16);
  if (submittedHashes.length > 0) {
    const otherListings = await Auction.find({
      _id: { $ne: auction._id },
      sellerId: { $ne: sellerId },
      imageHashes: { $exists: true, $ne: [] },
    })
      .select('_id sellerId title images imageHashes')
      .limit(200)
      .lean();

    let bestMatch = null;
    for (const other of otherListings) {
      for (const h1 of submittedHashes) {
        for (const h2 of other.imageHashes || []) {
          const dist = hammingDistance(h1, h2);
          if (dist <= 6 && (!bestMatch || dist < bestMatch.dist)) {
            bestMatch = { other, dist, hash: h1 };
          }
        }
      }
    }

    if (bestMatch) {
      await RiskFlag.create({
        ruleType: 'duplicate_image',
        severity: 'high',
        score: 75,
        userId: sellerId,
        auctionId: auction._id,
        evidence: {
          hammingDistance: bestMatch.dist,
          matchedAuctionId: bestMatch.other._id.toString(),
          matchedSellerId: bestMatch.other.sellerId.toString(),
          matchedTitle: bestMatch.other.title,
          newImages: auction.images || [],
          matchedImages: bestMatch.other.images || [],
        },
      });
    }
  }

  const populated = await Auction.findById(auction._id)
    .select('+reservePrice')
    .populate('sellerId', 'name sellerStatus');

  if (status !== 'draft') {
    await scheduleAuctionJobs(auction);
  }
  return formatAuctionPublic(populated);
}

async function publishAuction(auctionId, userId) {
  const auction = await Auction.findById(auctionId).select('+reservePrice');
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }
  if (!auction.sellerId.equals(userId)) {
    throw ApiError.forbidden('Only the seller can publish this auction');
  }
  if (auction.status !== 'draft') {
    throw ApiError.conflict(`Auction is already ${auction.status}`, 'INVALID_STATUS');
  }

  const now = new Date();
  if (auction.endsAt <= now) {
    throw ApiError.badRequest('endsAt must be in the future to publish', undefined, 'INVALID_DATES');
  }

  auction.status = auction.startsAt <= now ? 'live' : 'scheduled';
  await auction.save();
  await auction.populate('sellerId', 'name sellerStatus');
  await scheduleAuctionJobs(auction);
  return formatAuctionPublic(auction);
}

async function updateAuction(auctionId, userId, updates) {
  const auction = await Auction.findById(auctionId).select('+reservePrice');
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  if (!auction.sellerId.equals(userId)) {
    throw ApiError.forbidden('Only the seller can edit this auction');
  }

  const now = new Date();
  if (auction.status !== 'scheduled' || auction.startsAt <= now) {
    throw ApiError.conflict('Cannot edit an auction after it has started', 'AUCTION_STARTED');
  }

  const nextStartsAt = updates.startsAt ? new Date(updates.startsAt) : auction.startsAt;
  const nextEndsAt = updates.endsAt ? new Date(updates.endsAt) : auction.endsAt;

  if (nextEndsAt <= nextStartsAt) {
    throw ApiError.badRequest('endsAt must be after startsAt', undefined, 'INVALID_DATES');
  }

  const allowedFields = [
    'title',
    'description',
    'category',
    'images',
    'startPrice',
    'minIncrement',
    'reservePrice',
  ];

  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      if (field === 'images') {
        auction.images =
          Array.isArray(updates.images) && updates.images.length > 0
            ? updates.images
            : ['/images/product.jpg'];
      } else {
        auction[field] = updates[field];
      }
    }
  }

  if (updates.startPrice !== undefined && auction.bidCount === 0) {
    auction.currentPrice = updates.startPrice;
  }

  auction.startsAt = nextStartsAt;
  auction.endsAt = nextEndsAt;
  if (nextStartsAt <= now) {
    auction.status = 'live';
  }

  await auction.save();
  await auction.populate('sellerId', 'name');
  await scheduleAuctionJobs(auction);
  return formatAuctionPublic(auction);
}

async function cancelAuction(auctionId, userId, isAdmin = false) {
  const auction = await Auction.findById(auctionId).select('+reservePrice');
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  if (!isAdmin && !auction.sellerId.equals(userId)) {
    throw ApiError.forbidden('Only the seller can cancel this auction');
  }

  if (!isAdmin && auction.bidCount > 0) {
    throw ApiError.conflict(
      'Cannot cancel an auction that already has bids',
      'AUCTION_HAS_BIDS'
    );
  }

  if (auction.status === 'ended' || auction.status === 'cancelled') {
    throw ApiError.conflict(`Auction is already ${auction.status}`, 'INVALID_STATUS');
  }

  auction.status = 'cancelled';
  await auction.save();
  await cancelAuctionJobs(auction._id.toString());
  await auction.populate('sellerId', 'name');
  return formatAuctionPublic(auction);
}

async function getAuctionBids(auctionId, { page = 1, limit = 20 }) {
  const auction = await Auction.findById(auctionId).select('_id');
  if (!auction) {
    throw ApiError.notFound('Auction not found', 'AUCTION_NOT_FOUND');
  }

  const skip = (page - 1) * limit;
  const [bids, total] = await Promise.all([
    Bid.find({ auctionId })
      .populate('bidderId', 'name')
      .sort({ createdAt: -1, amount: -1 })
      .skip(skip)
      .limit(limit),
    Bid.countDocuments({ auctionId }),
  ]);

  return {
    items: bids.map((bid) => ({
      _id: bid._id,
      auctionId: bid.auctionId,
      bidderId: bid.bidderId?._id || bid.bidderId,
      bidderName: maskName(bid.bidderId?.name || 'Bidder'),
      bidderAlias: anonymizeBidder(bid.bidderId?._id || bid.bidderId, auctionId),
      amount: bid.amount,
      type: bid.type || 'manual',
      createdAt: bid.createdAt,
    })),
    page,
    limit,
    total,
  };
}

async function getMyAuctions(userId, { page = 1, limit = 12 }) {
  const skip = (page - 1) * limit;
  const filter = { sellerId: userId };

  const [items, total] = await Promise.all([
    Auction.find(filter)
      .select('+reservePrice')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Auction.countDocuments(filter),
  ]);

  return {
    items: items.map(formatAuctionPublic),
    page,
    limit,
    total,
  };
}

async function getMyBids(userId, { page = 1, limit = 20 }) {
  const skip = (page - 1) * limit;
  const auctionIds = await Bid.distinct('auctionId', { bidderId: userId });

  const [auctions, total] = await Promise.all([
    Auction.find({ _id: { $in: auctionIds } })
      .select('+reservePrice')
      .sort({ endsAt: -1 })
      .skip(skip)
      .limit(limit),
    Promise.resolve(auctionIds.length),
  ]);

  const userTopBids = await Bid.aggregate([
    { $match: { bidderId: userId, auctionId: { $in: auctions.map((a) => a._id) } } },
    { $group: { _id: '$auctionId', highestBid: { $max: '$amount' } } },
  ]);

  const topBidMap = new Map(userTopBids.map((b) => [b._id.toString(), b.highestBid]));

  return {
    items: auctions.map((auction) => {
      const formatted = formatAuctionPublic(auction);
      const isWinning =
        auction.currentWinnerId && auction.currentWinnerId.toString() === userId.toString();
      return {
        ...formatted,
        myHighestBid: topBidMap.get(auction._id.toString()) || 0,
        isWinning,
      };
    }),
    page,
    limit,
    total,
  };
}

module.exports = {
  formatAuctionPublic,
  listAuctions,
  getAuctionDetail,
  createAuction,
  publishAuction,
  updateAuction,
  cancelAuction,
  getAuctionBids,
  getMyAuctions,
  getMyBids,
};
