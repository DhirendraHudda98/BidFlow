import { memo, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import NumberFlow from '@number-flow/react';
import { Clock, Flame, Gavel, Heart, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { watchlistApi } from '@/api/watchlist';
import { useAuthStore } from '@/store/authStore';
import { buildSrcSet, optimizeImageUrl } from '@/lib/imageUrl';

const STATUS_BADGE = {
  live: 'success',
  scheduled: 'warning',
  ended: 'secondary',
  cancelled: 'destructive',
};

function getTimeMetrics(endsAt, startsAt) {
  const endMs = new Date(endsAt).getTime();
  const startMs = startsAt ? new Date(startsAt).getTime() : endMs - 24 * 3600 * 1000;
  const now = Date.now();
  const diff = Math.max(0, endMs - now);
  const total = Math.max(1, endMs - startMs);
  const progress = Math.min(1, Math.max(0, diff / total));

  if (diff <= 0) return { label: 'Ended', isEndingSoon: false, progress: 0 };
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);

  let label = `${mins}m ${totalSec % 60}s`;
  if (days > 0) label = `${days}d ${hours}h`;
  else if (hours > 0) label = `${hours}h ${mins}m`;

  return {
    label,
    isEndingSoon: totalSec > 0 && totalSec < 3600,
    progress,
  };
}

export const AuctionCard = memo(function AuctionCard({ auction, initialWatchlisted = false }) {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [imgLoaded, setImgLoaded] = useState(false);
  const [watchlisted, setWatchlisted] = useState(initialWatchlisted);
  const [pricePulse, setPricePulse] = useState(false);
  const prevPriceRef = useRef(auction.currentPrice);

  useEffect(() => {
    if (auction.currentPrice > prevPriceRef.current) {
      setPricePulse(true);
      const t = setTimeout(() => setPricePulse(false), 1200);
      prevPriceRef.current = auction.currentPrice;
      return () => clearTimeout(t);
    }
    prevPriceRef.current = auction.currentPrice;
    return undefined;
  }, [auction.currentPrice]);

  const image = auction.images?.[0] || '/images/product.jpg';

  const { label: timeLabel, isEndingSoon, progress } = getTimeMetrics(
    auction.endsAt,
    auction.startsAt
  );
  const isHot = auction.bidCount >= 3 && auction.status === 'live';

  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const toggleWatch = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !watchlisted;
    setWatchlisted(next);
    try {
      if (next) {
        await watchlistApi.add(auction._id);
        toast.success('Added to watchlist');
      } else {
        await watchlistApi.remove(auction._id);
        toast.success('Removed from watchlist');
      }
    } catch {
      setWatchlisted(!next);
      toast.error('Could not update watchlist');
    }
  };

  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="h-full"
    >
      <Link
        to={`/auctions/${auction._id}`}
        className={`group flex flex-col h-full rounded-2xl border bg-card overflow-hidden shadow-soft hover:shadow-lifted transition-all ${
          pricePulse ? 'border-emerald-500 ring-2 ring-emerald-500/40' : 'border-border'
        }`}
      >
        <div className="aspect-[4/3] bg-muted relative overflow-hidden">
          {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-muted" />}
          <img
            src={optimizeImageUrl(image, 600)}
            srcSet={buildSrcSet(image)}
            sizes="(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 23vw"
            alt={auction.title}
            loading="lazy"
            width={600}
            height={450}
            onLoad={() => setImgLoaded(true)}
            onError={(e) => {
              e.currentTarget.src = '/images/product.jpg';
              e.currentTarget.srcset = '';
              setImgLoaded(true);
            }}
            className={`w-full h-full object-cover group-hover:scale-105 transition duration-500 ${
              imgLoaded ? 'opacity-100 blur-0' : 'opacity-0 blur-sm'
            }`}
          />

          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            <Badge variant={STATUS_BADGE[auction.status] || 'secondary'} className="uppercase text-[10px]">
              {auction.status}
            </Badge>
            {isEndingSoon && auction.status === 'live' && (
              <Badge variant="destructive" className="text-[10px]">
                Ending soon
              </Badge>
            )}
            {isHot && (
              <Badge variant="accent" className="text-[10px]">
                <Flame className="h-3 w-3" /> Hot
              </Badge>
            )}
            {auction.source === 'house' && (
              <Badge variant="default" className="text-[10px] gap-1">
                <ShieldCheck className="h-3 w-3" /> Official
              </Badge>
            )}
            {auction.charityPercent > 0 && (
              <Badge variant="secondary" className="text-[10px]">
                {auction.charityPercent}% Charity
              </Badge>
            )}
          </div>

          <motion.button
            type="button"
            onClick={toggleWatch}
            whileTap={{ scale: 0.8 }}
            whileHover={{ scale: 1.08 }}
            transition={{ type: 'spring', stiffness: 450, damping: 20 }}
            aria-label={watchlisted ? 'Remove from watchlist' : 'Add to watchlist'}
            className={`absolute top-3 right-3 h-9 w-9 rounded-full grid place-items-center backdrop-blur-md border transition-colors ${
              watchlisted
                ? 'bg-destructive text-destructive-foreground border-transparent'
                : 'bg-background/75 text-foreground border-border hover:bg-background'
            }`}
          >
            <Heart className="h-4 w-4" fill={watchlisted ? 'currentColor' : 'none'} />
          </motion.button>
        </div>

        <div className="p-4 flex-1 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-semibold text-primary">{auction.category}</p>
              {auction.sellerId?.sellerStatus === 'approved' && (
                <span className="text-[10px] font-semibold text-success">Verified</span>
              )}
            </div>
            <h3 className="font-display font-semibold text-foreground line-clamp-1 mb-3">
              {auction.title}
            </h3>
          </div>

          <div className="flex items-end justify-between gap-2 pt-2 border-t border-border/60">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Current Bid
              </p>
              <div className="font-display text-xl font-bold text-foreground tabular-nums">
                <NumberFlow
                  value={Number(auction.currentPrice)}
                  format={{ style: 'currency', currency: 'USD', maximumFractionDigits: 0 }}
                />
              </div>
            </div>

            <div className="text-right text-xs text-muted-foreground space-y-1">
              <div className="flex items-center justify-end gap-1">
                <Gavel className="w-3.5 h-3.5" />
                <span>{auction.bidCount} bids</span>
              </div>
              <div className="flex items-center justify-end gap-1.5 tabular-nums">
                <svg className="h-4 w-4 -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
                  <circle
                    cx="12"
                    cy="12"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    className="opacity-20"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    className={isEndingSoon ? 'text-destructive' : 'text-primary'}
                  />
                </svg>
                <Clock className="w-3 h-3 hidden" />
                <span className={isEndingSoon ? 'text-destructive font-semibold' : ''}>
                  {timeLabel}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Link>
    </motion.div>
  );
});
