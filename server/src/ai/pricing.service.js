const Auction = require('../models/Auction');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function roundSensibly(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (value < 20) return Math.max(1, Math.round(value));
  if (value < 100) return Math.round(value / 5) * 5;
  if (value < 500) return Math.round(value / 10) * 10;
  if (value < 2000) return Math.round(value / 25) * 25;
  return Math.round(value / 50) * 50;
}

function minIncrementForPrice(median) {
  if (median < 50) return 1;
  if (median < 200) return 5;
  if (median < 1000) return 10;
  if (median < 5000) return 25;
  return 50;
}

function buildHistogramBuckets(sorted, bucketCount = 5) {
  if (!sorted.length) return [];
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (min === max) {
    return [{ range: `$${Math.round(min)}`, count: sorted.length }];
  }
  const step = Math.max(1, Math.ceil((max - min) / bucketCount));
  const buckets = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const lo = Math.floor(min + i * step);
    const hi = i === bucketCount - 1 ? Math.ceil(max) : Math.floor(min + (i + 1) * step - 1);
    const count = sorted.filter((v) =>
      i === bucketCount - 1 ? v >= lo && v <= hi : v >= lo && v <= hi
    ).length;
    buckets.push({ range: `$${lo}–$${hi}`, count });
  }
  return buckets;
}

async function computePriceSuggestion({
  category,
  brand = '',
  model = '',
  template = null,
  minComparables = 8,
  lookbackDays = 180,
} = {}) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000);

  const dateRange = {
    from: cutoff.toISOString(),
    to: now.toISOString(),
    days: lookbackDays,
  };

  const suggestedDurations = template?.suggestedDurations?.length
    ? template.suggestedDurations
    : [3, 5, 7];

  const guidance = {
    suggestedDurations,
    minIncrementRule: 'Auto-scaled by median price band ($1 / $5 / $10 / $25 / $50)',
  };

  if (!category) {
    return {
      priceSuggestion: null,
      message: 'Not enough comparable sales yet',
      sampleSize: 0,
      scope: 'none',
      dateRange,
      guidance,
    };
  }

  const ended = await Auction.find({
    status: 'ended',
    currentWinnerId: { $ne: null },
    category,
    endsAt: { $gte: cutoff },
  })
    .select('currentPrice title attributes endsAt')
    .lean();

  let matched = ended;
  let scope = 'category';

  const brandClean = String(brand || '').trim().toLowerCase();
  const modelClean = String(model || '').trim().toLowerCase();

  if (brandClean) {
    const brandMatches = ended.filter((a) => {
      const attrBrand = String(a.attributes?.brand || '').toLowerCase();
      const titleLower = String(a.title || '').toLowerCase();
      const brandHit = attrBrand.includes(brandClean) || titleLower.includes(brandClean);
      if (!brandHit) return false;
      if (!modelClean) return true;
      const attrModel = String(a.attributes?.model || '').toLowerCase();
      return attrModel.includes(modelClean) || titleLower.includes(modelClean);
    });
    if (brandMatches.length >= minComparables) {
      matched = brandMatches;
      scope = modelClean ? 'brand_model' : 'brand';
    }
  }

  const prices = matched
    .map((a) => Number(a.currentPrice))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  const sampleSize = prices.length;
  if (sampleSize < minComparables) {
    return {
      priceSuggestion: null,
      message: 'Not enough comparable sales yet',
      sampleSize,
      scope,
      dateRange,
      guidance,
    };
  }

  const p25 = Math.round(percentile(prices, 0.25) * 100) / 100;
  const median = Math.round(percentile(prices, 0.5) * 100) / 100;
  const p75 = Math.round(percentile(prices, 0.75) * 100) / 100;

  const startPrice = Math.max(1, roundSensibly(median * 0.45));
  const reservePrice = Math.max(startPrice, roundSensibly(median * 0.7));
  const minIncrement = minIncrementForPrice(median);
  const durationDays = suggestedDurations[Math.floor(suggestedDurations.length / 2)] || 7;

  return {
    priceSuggestion: {
      p25,
      median,
      p75,
      startPrice,
      reservePrice,
      minIncrement,
      durationDays,
      buckets: buildHistogramBuckets(prices),
    },
    message: null,
    sampleSize,
    scope,
    dateRange,
    guidance,
  };
}

module.exports = {
  percentile,
  roundSensibly,
  minIncrementForPrice,
  computePriceSuggestion,
};
