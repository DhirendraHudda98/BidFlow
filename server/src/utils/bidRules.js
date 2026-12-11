function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

/**
 * Tiered minimum bid increment schedule:
 * < $100 -> $5, $100-$499.99 -> $10, $500-$999.99 -> $25, >= $1000 -> $50
 */
function getTieredIncrement(price) {
  const p = Number(price || 0);
  if (p < 100) return 5;
  if (p < 500) return 10;
  if (p < 1000) return 25;
  return 50;
}

function getEffectiveIncrement(auction) {
  if (!auction) return 5;
  if (auction.useTieredIncrement) {
    return getTieredIncrement(auction.currentPrice ?? auction.startPrice ?? 0);
  }
  return Math.max(0.01, Number(auction.minIncrement || 1));
}

function getMinNextBid(auction) {
  if (!auction) return 1;
  const bidCount = Number(auction.bidCount || 0);
  if (auction.useTieredIncrement && bidCount === 0) {
    return round2(auction.startPrice ?? auction.currentPrice ?? 1);
  }
  const base = Number(auction.currentPrice ?? auction.startPrice ?? 0);
  return round2(base + getEffectiveIncrement(auction));
}

function getReserveStatus(auction) {
  const reserve = auction?.reservePrice;
  if (reserve === null || reserve === undefined) return 'none';
  if ((auction.bidCount || 0) === 0) return 'has_reserve';
  return Number(auction.currentPrice || 0) >= Number(reserve) ? 'met' : 'not_met';
}

function anonymizeBidder(bidderId, auctionId) {
  const raw = `${bidderId || ''}:${auctionId || ''}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  const code = String(1000 + (hash % 9000));
  return `Bidder ${code[0]}***${code[3]}`;
}

module.exports = {
  round2,
  getTieredIncrement,
  getEffectiveIncrement,
  getMinNextBid,
  getReserveStatus,
  anonymizeBidder,
};
