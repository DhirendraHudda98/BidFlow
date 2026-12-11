import { memo, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import NumberFlow from '@number-flow/react';
import { Clock, Flame, Gavel, Heart, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { watchlistApi } from '@/api/watchlist';
import { useAuthStore } from '@/store/authStore';
import { useSharedCountdown } from '@/hooks/useCountdown';
import { buildSrcSet, optimizeImageUrl } from '@/lib/imageUrl';
import { cn } from '@/lib/cn';

const FALLBACK_PRODUCT_IMAGE = '/images/product.jpg';
const FLASH_DURATION_MS = 1200;
const HOT_BID_THRESHOLD = 3;

const STATUS_VARIANT = {
  live: 'success',
  scheduled: 'warning',
  ended: 'secondary',
  cancelled: 'destructive',
};

export const LotCard = memo(function LotCard({ auction, initialWatchlisted = false, className }) {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();

  const [imgLoaded, setImgLoaded] = useState(false);
  const [watchlisted, setWatchlisted] = useState(initialWatchlisted);
  const [bidFlash, setBidFlash] = useState(false);
  const prevPriceRef = useRef(auction.currentPrice);

  const countdown = useSharedCountdown(auction.endsAt);
  const image = auction.images?.[0] || FALLBACK_PRODUCT_IMAGE;
  const isHot = (auction.bidCount || 0) >= HOT_BID_THRESHOLD && auction.status === 'live';

  useEffect(() => {
    if (auction.currentPrice > prevPriceRef.current) {
      setBidFlash(true);
      const timer = window.setTimeout(() => setBidFlash(false), FLASH_DURATION_MS);
      prevPriceRef.current = auction.currentPrice;
      return () => window.clearTimeout(timer);
    }
    prevPriceRef.current = auction.currentPrice;
    return undefined;
  }, [auction.currentPrice]);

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

  const timerColorClass = countdown.isUrgent
    ? cn('text-destructive font-semibold', !reduceMotion && 'animate-pulse')
    : countdown.isUnder24h
      ? 'text-amber-600 dark:text-amber-400 font-medium'
      : 'text-muted-foreground';

  const bidCountLabel =
    (auction.bidCount || 0) === 0
      ? 'Be the first to bid'
      : `${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`;

  return (
    <motion.div
      whileHover={reduceMotion ? undefined : { y: -2 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={cn('h-full', className)}
    >
      <Link
        to={`/auctions/${auction._id}`}
        className={cn(
          'group flex flex-col h-full rounded-2xl border bg-card overflow-hidden shadow-soft hover:shadow-lifted transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          bidFlash ? 'border-emerald-500 ring-2 ring-emerald-500/40' : 'border-border'
        )}
      >
        <div className="aspect-[4/3] w-full bg-muted relative overflow-hidden shrink-0">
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
              e.currentTarget.src = FALLBACK_PRODUCT_IMAGE;
              e.currentTarget.srcset = '';
              setImgLoaded(true);
            }}
            className={cn(
              'w-full h-full object-cover transition duration-500',
              !reduceMotion && 'group-hover:scale-105',
              imgLoaded ? 'opacity-100 blur-0' : 'opacity-0 blur-sm'
            )}
          />

          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            <Badge
              variant={STATUS_VARIANT[auction.status] || 'secondary'}
              className="h-5 px-2 uppercase text-[10px] font-semibold leading-none"
            >
              {auction.status}
            </Badge>
            {isHot && (
              <Badge variant="accent" className="h-5 px-2 text-[10px] font-semibold gap-1">
                <Flame className="h-3 w-3" /> Hot
              </Badge>
            )}
            {auction.source === 'house' && (
              <Badge variant="default" className="h-5 px-2 text-[10px] font-semibold gap-1">
                <ShieldCheck className="h-3 w-3" /> Official
              </Badge>
            )}
            {auction.charityPercent > 0 && (
              <Badge variant="secondary" className="h-5 px-2 text-[10px] font-semibold">
                {auction.charityPercent}% Charity
              </Badge>
            )}
          </div>

          <button
            type="button"
            onClick={toggleWatch}
            aria-label={watchlisted ? `Remove ${auction.title} from watchlist` : `Save ${auction.title} to watchlist`}
            aria-pressed={watchlisted}
            className="absolute top-3 right-3 h-9 w-9 rounded-full bg-background/85 backdrop-blur-sm border border-border/60 grid place-items-center text-foreground hover:bg-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Heart
              className={cn('h-4 w-4 transition', watchlisted ? 'fill-destructive text-destructive' : '')}
            />
          </button>
        </div>

        <div className="p-4 flex flex-col flex-1 justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {auction.category}
            </p>
            <h3 className="font-display font-semibold text-base line-clamp-1 mt-0.5 group-hover:text-primary transition-colors">
              {auction.title}
            </h3>
          </div>

          <div className="flex items-end justify-between gap-2 pt-2 border-t border-border/60">
            <div aria-live="polite" aria-atomic="true">
              <p className="text-[11px] text-muted-foreground">Current bid</p>
              <motion.p
                key={auction.currentPrice}
                animate={bidFlash && !reduceMotion ? { scale: [1, 1.07, 1] } : undefined}
                transition={{ duration: 0.35 }}
                className={cn(
                  'font-display text-xl font-bold tabular-nums transition-colors',
                  bidFlash ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'
                )}
              >
                $<NumberFlow value={Number(auction.currentPrice || 0)} />
              </motion.p>
            </div>

            <div className="text-right space-y-0.5">
              <div className={cn('inline-flex items-center gap-1 text-xs tabular-nums', timerColorClass)}>
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>{countdown.label}</span>
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center justify-end gap-1">
                <Gavel className="h-3 w-3 shrink-0" />
                <span>{bidCountLabel}</span>
              </p>
            </div>
          </div>
        </div>
      </Link>
    </motion.div>
  );
});
