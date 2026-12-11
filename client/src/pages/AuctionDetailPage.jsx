import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import NumberFlow from '@number-flow/react';
import { AnimatePresence, motion } from 'motion/react';
import { Virtuoso } from 'react-virtuoso';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { ReportDialog } from '@/components/ReportDialog';
import { GlassShatter } from '@/components/ui/GlassShatter';
import { settingsApi } from '@/api/settings';

const PriceHistoryChart = lazy(() =>
  import('@/components/PriceHistoryChart').then((m) => ({ default: m.PriceHistoryChart }))
);
import {
  Clock,
  Edit,
  Eye,
  Heart,
  Loader2,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  Users,
  WifiOff,
  ZoomIn,
} from 'lucide-react';
import { auctionsApi } from '@/api/auctions';
import { watchlistApi } from '@/api/watchlist';
import { getSocket } from '@/socket/socket';
import { useAuthStore } from '@/store/authStore';
import { useCountdown } from '@/hooks/useCountdown';
import { playOutbidSound, playWinSound } from '@/lib/sound';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { AuctionCard } from '@/components/AuctionCard';

const FALLBACK_IMG = '/images/product.jpg';

export function AuctionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  const [auction, setAuction] = useState(null);
  const [bids, setBids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedImg, setSelectedImg] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [bidding, setBidding] = useState(false);
  const [watchlisted, setWatchlisted] = useState(false);
  const [viewerCount, setViewerCount] = useState(1);
  const [priceFlash, setPriceFlash] = useState(false);
  const [deltaChip, setDeltaChip] = useState(null);
  const [extendedBanner, setExtendedBanner] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [wasOutbid, setWasOutbid] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [sellerStoreSlug, setSellerStoreSlug] = useState(null);
  const [showAiBadgeToBuyers, setShowAiBadgeToBuyers] = useState(false);
  const [confirmBidAmount, setConfirmBidAmount] = useState(null);
  const [winShatterKey, setWinShatterKey] = useState(0);

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: false });
  const countdown = useCountdown(auction?.endsAt, serverOffsetMs);

  const minNext = auction ? Math.round((auction.currentPrice + auction.minIncrement) * 100) / 100 : 1;

  const bidSchema = useMemo(
    () =>
      z.object({
        amount: z.coerce
          .number({ invalid_type_error: 'Enter a valid number' })
          .finite()
          .min(minNext, `Minimum bid is $${minNext.toLocaleString()}`),
      }),
    [minNext]
  );

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(bidSchema),
    defaultValues: { amount: minNext },
  });

  useEffect(() => {
    setValue('amount', minNext, { shouldValidate: false });
  }, [minNext, setValue]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    auctionsApi
      .getById(id)
      .then((data) => {
        if (!active) return;
        setAuction(data.auction);
        setBids(data.bids || []);
        setSellerStoreSlug(data.sellerStoreSlug || null);
        setShowAiBadgeToBuyers(Boolean(data.showAiBadgeToBuyers));
        if (data.serverTime) {
          setServerOffsetMs(new Date(data.serverTime).getTime() - Date.now());
        }
      })
      .catch(() => {
        if (active) setAuction(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const { data: userSettingsData } = useQuery({
    queryKey: ['me', 'settings'],
    enabled: Boolean(user),
    queryFn: settingsApi.getSettings,
  });
  const biddingPrefs = userSettingsData?.settings?.bidding;
  const quickMultipliers = biddingPrefs?.quickBidMultipliers?.length
    ? biddingPrefs.quickBidMultipliers
    : [1, 2, 5];

  const { data: similarData } = useQuery({
    queryKey: ['auctions', 'similar', auction?.category, id],
    enabled: Boolean(auction?.category),
    queryFn: () => auctionsApi.list({ status: 'live', category: auction.category, limit: 5 }),
  });

  const similarAuctions = useMemo(
    () => (similarData?.items || []).filter((a) => a._id !== id).slice(0, 4),
    [similarData, id]
  );

  useEffect(() => {
    const socket = getSocket(accessToken);

    const joinRoom = () => {
      setDisconnected(false);
      socket.emit('auction:join', { auctionId: id });
    };

    const onDisconnect = () => setDisconnected(true);

    const onState = (snapshot) => {
      if (snapshot?.auction?._id !== id) return;
      setAuction(snapshot.auction);
      setBids(snapshot.bids || []);
      if (snapshot.serverTime) {
        setServerOffsetMs(new Date(snapshot.serverTime).getTime() - Date.now());
      }
    };

    const onBidNew = (payload) => {
      if (payload.auctionId !== id) return;
      setAuction((prev) => {
        if (!prev) return prev;
        const delta = Math.max(0, payload.currentPrice - prev.currentPrice);
        if (delta > 0) {
          setDeltaChip({ amount: delta, key: Date.now() });
          setTimeout(() => setDeltaChip(null), 1800);
        }
        return {
          ...prev,
          currentPrice: payload.currentPrice,
          currentWinnerId: payload.currentWinnerId,
          bidCount: payload.bidCount,
        };
      });
      setBids((prev) => [payload.bid, ...prev]);
      setPriceFlash(true);
      setTimeout(() => setPriceFlash(false), 700);
      if (user && payload.currentWinnerId === user._id) {
        setWasOutbid(false);
      }
      queryClient.setQueriesData({ queryKey: ['auctions'] }, (old) => {
        if (!old || !Array.isArray(old.items)) return old;
        return {
          ...old,
          items: old.items.map((item) =>
            item._id === id
              ? {
                  ...item,
                  currentPrice: payload.currentPrice,
                  currentWinnerId: payload.currentWinnerId,
                  bidCount: payload.bidCount,
                }
              : item
          ),
        };
      });
    };

    const onViewers = (payload) => {
      if (payload.auctionId === id) setViewerCount(payload.count);
    };

    const onOutbid = (payload) => {
      if (payload.auctionId === id) {
        setWasOutbid(true);
        playOutbidSound();
      }
    };

    const onExtended = (payload) => {
      setAuction((prev) => (prev ? { ...prev, endsAt: payload.endsAt } : prev));
      setExtendedBanner(true);
      setTimeout(() => setExtendedBanner(false), 4000);
      toast.info('Anti-sniping triggered: Extended +1:00');
    };

    const onEnded = (payload) => {
      setAuction((prev) =>
        prev
          ? {
              ...prev,
              status: 'ended',
              currentPrice: payload.finalPrice ?? prev.currentPrice,
              reserveMet: payload.reserveMet ?? prev.reserveMet,
            }
          : prev
      );
      if (user && payload.winner?.id === user._id) {
        setWinShatterKey((k) => k + 1);
        playWinSound();
        import('canvas-confetti').then((m) =>
          m.default({ particleCount: 70, spread: 75, disableForReducedMotion: true })
        );
        toast.success('You won this auction!');
      } else {
        toast('Auction has ended');
      }
    };

    socket.on('connect', joinRoom);
    socket.on('disconnect', onDisconnect);
    socket.on('auction:state', onState);
    socket.on('bid:new', onBidNew);
    socket.on('viewers:count', onViewers);
    socket.on('user:outbid', onOutbid);
    socket.on('auction:extended', onExtended);
    socket.on('auction:ended', onEnded);

    if (socket.connected) joinRoom();

    return () => {
      socket.emit('auction:leave', { auctionId: id });
      socket.off('connect', joinRoom);
      socket.off('disconnect', onDisconnect);
      socket.off('auction:state', onState);
      socket.off('bid:new', onBidNew);
      socket.off('viewers:count', onViewers);
      socket.off('user:outbid', onOutbid);
      socket.off('auction:extended', onExtended);
      socket.off('auction:ended', onEnded);
    };
  }, [id, accessToken, user, queryClient]);

  const submitBidConfirmed = (amount) => {
    const socket = getSocket(accessToken);
    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${user._id}-${Date.now()}-${Math.random()}`;

    setBidding(true);
    socket.emit('bid:place', { auctionId: id, amount, idempotencyKey }, (ack) => {
      setBidding(false);
      if (ack?.ok) {
        toast.success(`Bid of $${Number(amount).toLocaleString()} placed!`);
      } else {
        toast.error(ack?.error?.message || 'Bid rejected');
      }
    });
  };

  const placeAmount = (amount) => {
    if (!user) {
      navigate('/login');
      return;
    }

    const threshold = biddingPrefs?.confirmBidAboveAmount;
    if (threshold !== null && threshold !== undefined && Number(amount) >= Number(threshold)) {
      setConfirmBidAmount(Number(amount));
      return;
    }

    submitBidConfirmed(amount);
  };

  const onSubmitBid = (values) => {
    placeAmount(values.amount);
  };

  const toggleWatchlist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      if (watchlisted) {
        await watchlistApi.remove(id);
        setWatchlisted(false);
        toast.success('Removed from watchlist');
      } else {
        await watchlistApi.add(id);
        setWatchlisted(true);
        toast.success('Added to watchlist');
      }
    } catch {
      toast.error('Could not update watchlist');
    }
  };

  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: auction?.title, url });
        return;
      } catch {
        // User cancelled or unsupported
      }
    }
    await navigator.clipboard.writeText(url);
    toast.success('Auction link copied to clipboard');
  };

  const handleCancel = async () => {
    try {
      await auctionsApi.cancel(id);
      toast.success('Auction cancelled');
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not cancel auction');
    }
  };

  const chartData = useMemo(() => {
    if (!auction) return [];
    const ordered = [...bids].reverse();
    return [
      { label: 'Start', price: auction.startPrice },
      ...ordered.map((b, i) => ({
        label: `#${i + 1}`,
        price: b.amount,
      })),
    ];
  }, [bids, auction]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <Skeleton className="lg:col-span-7 aspect-[4/3] rounded-3xl" />
        <div className="lg:col-span-5 space-y-4">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!auction) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="fluid-h2 font-bold">Auction not found</h1>
        <Button asChild>
          <Link to="/">Back to auctions</Link>
        </Button>
      </div>
    );
  }

  const images = auction.images?.length > 0 ? auction.images : [FALLBACK_IMG];
  const isOwner = user && (auction.sellerId?._id === user._id || auction.sellerId === user._id);
  const isWinning = user && auction.currentWinnerId === user._id;
  const isLive = auction.status === 'live' && !countdown.isEnded;
  const bidDisabled = !isLive || bidding || disconnected || isWinning;

  const sellerName = auction.sellerId?.name || 'Verified Seller';
  const sellerInitials = sellerName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-12 pb-28 lg:pb-12">
      {disconnected && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-warning/15 text-warning-foreground border border-warning/30 text-sm font-medium">
          <WifiOff className="w-4 h-4" />
          <span>Reconnecting to live auction server…</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Embla Gallery + Tabs + Seller */}
        <div className="lg:col-span-7 space-y-6">
          <div className="relative rounded-3xl overflow-hidden border border-border bg-card shadow-soft">
            <div className="overflow-hidden" ref={emblaRef}>
              <div className="flex">
                {images.map((src, idx) => (
                  <div key={src + idx} className="flex-[0_0_100%] min-w-0 aspect-[4/3] bg-muted">
                    <img
                      src={src}
                      alt={`${auction.title} view ${idx + 1}`}
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_IMG;
                      }}
                      className="w-full h-full object-cover cursor-zoom-in"
                      onClick={() => {
                        setSelectedImg(idx);
                        setZoomOpen(true);
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              aria-label="Zoom image"
              className="absolute bottom-4 right-4 h-10 w-10 rounded-full bg-background/80 backdrop-blur border border-border grid place-items-center hover:bg-background transition"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          {images.length > 1 && (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {images.map((src, idx) => (
                <button
                  key={src + idx}
                  type="button"
                  onClick={() => {
                    setSelectedImg(idx);
                    emblaApi?.scrollTo(idx);
                  }}
                  className={`w-20 h-20 rounded-2xl overflow-hidden border-2 shrink-0 transition ${
                    idx === selectedImg ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={src}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_IMG;
                    }}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Seller Card */}
          <Card>
            <CardContent className="pt-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>{sellerInitials}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-display font-semibold text-sm">{sellerName}</p>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Star className="h-3.5 w-3.5 text-warning fill-warning" />
                    <span>
                      4.9 ·{' '}
                      {auction.sellerId?.sellerStatus === 'approved'
                        ? 'Verified Seller'
                        : 'Seller'}
                    </span>
                  </div>
                </div>
              </div>
              {auction.sellerId?.sellerStatus === 'approved' && (
                <Badge variant="success">Verified Seller</Badge>
              )}
            </CardContent>
          </Card>

          {/* Tabs: Description / Bid History / Shipping */}
          <Tabs defaultValue="description">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="description">Description</TabsTrigger>
              <TabsTrigger value="history">Bid history ({bids.length})</TabsTrigger>
              <TabsTrigger value="shipping">Shipping</TabsTrigger>
            </TabsList>

            <TabsContent value="description">
              <Card>
                <CardContent className="pt-6 space-y-3">
                  {showAiBadgeToBuyers && auction.aiAssist?.accepted && (
                    <Badge variant="outline" className="text-[11px]">
                      AI-assisted listing draft (reviewed by seller)
                    </Badge>
                  )}
                  <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                    {auction.description}
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="history" className="space-y-4">
              <Suspense fallback={<Skeleton className="h-56 w-full rounded-2xl" />}>
                <PriceHistoryChart data={chartData} />
              </Suspense>

              <Card>
                <CardContent className="pt-6">
                  {bids.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No bids yet. Be the first!</p>
                  ) : (
                    <Virtuoso
                      style={{ height: Math.min(320, bids.length * 56) }}
                      data={bids}
                      itemContent={(_index, bid) => (
                        <div className="py-3 flex items-center justify-between border-b border-border/60 last:border-0 text-sm">
                          <div>
                            <p className="font-medium">{bid.bidderName}</p>
                            <p className="text-xs text-muted-foreground">
                              {bid.createdAt
                                ? formatDistanceToNow(new Date(bid.createdAt), { addSuffix: true })
                                : 'just now'}
                            </p>
                          </div>
                          <span className="font-display font-bold text-primary tabular-nums">
                            ${Number(bid.amount).toLocaleString()}
                          </span>
                        </div>
                      )}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="shipping">
              <Card>
                <CardContent className="pt-6 flex items-start gap-3 text-sm text-muted-foreground">
                  <Truck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-foreground">Insured Express Dispatch</p>
                    <p className="mt-1">
                      Ships within 2 business days of auction close with tracking and buyer
                      protection.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Right Column: Sticky Bid Panel */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
          <Card className="shadow-lifted relative overflow-visible">
            <GlassShatter triggerKey={winShatterKey} />
            <CardContent className="pt-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{auction.category}</Badge>
                    {auction.source === 'house' && (
                      <Badge variant="default" className="gap-1">
                        <ShieldCheck className="w-3 h-3" /> BidFlow Official
                      </Badge>
                    )}
                    {auction.charityPercent > 0 && (
                      <Badge variant="outline">{auction.charityPercent}% to Charity</Badge>
                    )}
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Eye className="w-3.5 h-3.5" />
                      {viewerCount} watching
                    </span>
                  </div>
                  <h1 className="fluid-h2 font-bold mt-2">{auction.title}</h1>
                  {sellerStoreSlug && (
                    <Link
                      to={`/store/${sellerStoreSlug}`}
                      className="inline-block text-xs text-primary hover:underline mt-1"
                    >
                      Visit seller storefront →
                    </Link>
                  )}
                </div>

                <div className="flex gap-1.5">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleShare}
                    aria-label="Share auction"
                  >
                    <Share2 className="h-4 w-4" />
                  </Button>
                  <Button
                    variant={watchlisted ? 'destructive' : 'outline'}
                    size="icon"
                    onClick={toggleWatchlist}
                    aria-label="Toggle watchlist"
                  >
                    <Heart className="h-4 w-4" fill={watchlisted ? 'currentColor' : 'none'} />
                  </Button>
                  <ReportDialog targetType="auction" targetId={auction._id} />
                </div>
              </div>

              <AnimatePresence>
                {isLive && isWinning && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    You are the highest bidder
                  </motion.div>
                )}
                {isLive && !isWinning && wasOutbid && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-destructive"
                  >
                    <span>You were outbid!</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="h-7 text-[11px]"
                      disabled={bidDisabled}
                      onClick={() => placeAmount(minNext)}
                    >
                      Reclaim Lead (${minNext})
                    </Button>
                  </motion.div>
                )}
                {extendedBanner && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="px-3.5 py-2 rounded-xl bg-primary/10 text-primary text-xs font-semibold"
                  >
                    Anti-sniping active: Clock extended +1:00
                  </motion.div>
                )}
              </AnimatePresence>

              {isWinning && (
                <Badge variant="success" className="w-full justify-center py-1.5 text-xs">
                  You&apos;re winning this auction!
                </Badge>
              )}

              {!isWinning && wasOutbid && isLive && (
                <div className="px-3.5 py-2.5 rounded-xl bg-warning/15 border border-warning/30 flex items-center justify-between gap-2 text-xs font-semibold">
                  <span>You&apos;ve been outbid!</span>
                  <Button
                    size="sm"
                    variant="default"
                    disabled={bidding}
                    onClick={() => placeAmount(minNext)}
                  >
                    Rebid ${minNext.toLocaleString()}
                  </Button>
                </div>
              )}

              <div
                className={`relative flex items-baseline justify-between p-4 rounded-2xl bg-muted/60 ${
                  priceFlash ? 'animate-price-flash' : ''
                }`}
              >
                <div>
                  <p className="text-xs text-muted-foreground">
                    {auction.bidCount > 0 ? 'Current Bid' : 'Starting Price'}
                  </p>
                  <div className="fluid-price font-bold tabular-nums" aria-live="polite">
                    <NumberFlow
                      value={Number(auction.currentPrice)}
                      format={{ style: 'currency', currency: 'USD', maximumFractionDigits: 2 }}
                    />
                  </div>
                </div>

                <AnimatePresence>
                  {deltaChip && (
                    <motion.span
                      key={deltaChip.key}
                      initial={{ opacity: 0, y: 8, scale: 0.85 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8 }}
                      className="absolute -top-3 right-4 px-2.5 py-0.5 rounded-full bg-success text-success-foreground text-xs font-bold shadow-soft"
                    >
                      +${deltaChip.amount}
                    </motion.span>
                  )}
                </AnimatePresence>

                <div className="text-right text-sm">
                  <div
                    className={`flex items-center justify-end gap-1.5 font-display font-bold tabular-nums ${
                      countdown.isUrgent ? 'text-destructive animate-pulse' : 'text-foreground'
                    }`}
                    aria-live="polite"
                  >
                    <Clock className="w-4 h-4" />
                    <span>
                      {countdown.isEnded
                        ? 'Ended'
                        : `${countdown.days > 0 ? `${countdown.days}d ` : ''}${String(
                            countdown.hours
                          ).padStart(2, '0')}:${String(countdown.minutes).padStart(
                            2,
                            '0'
                          )}:${String(countdown.seconds).padStart(2, '0')}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-1 text-xs text-muted-foreground mt-1">
                    <Users className="w-3.5 h-3.5" />
                    <span>{auction.bidCount} bids</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-medium">
                <ShieldCheck
                  className={`w-4 h-4 ${auction.reserveMet ? 'text-success' : 'text-warning'}`}
                />
                <span>{auction.reserveMet ? 'Reserve price met' : 'Reserve price not yet met'}</span>
              </div>

              {isOwner ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    You are the seller of this listing.
                  </p>
                  <div className="flex gap-2">
                    {auction.status === 'scheduled' && (
                      <Button asChild variant="outline" className="flex-1">
                        <Link to={`/auctions/${auction._id}/edit`}>
                          <Edit className="w-4 h-4" /> Edit
                        </Link>
                      </Button>
                    )}
                    {auction.bidCount === 0 &&
                      auction.status !== 'cancelled' &&
                      auction.status !== 'ended' && (
                        <Button variant="destructive" className="flex-1" onClick={handleCancel}>
                          <Trash2 className="w-4 h-4" /> Cancel Auction
                        </Button>
                      )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit(onSubmitBid)} className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {quickMultipliers.map((mult) => {
                      const val =
                        Math.round((auction.currentPrice + auction.minIncrement * mult) * 100) /
                        100;
                      return (
                        <Button
                          key={mult}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={bidDisabled}
                          onClick={() => setValue('amount', val, { shouldValidate: true })}
                        >
                          +${auction.minIncrement * mult}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Input
                        type="number"
                        step="0.01"
                        disabled={bidDisabled}
                        aria-label="Bid amount"
                        {...register('amount')}
                      />
                    </div>
                    <Button type="submit" disabled={bidDisabled}>
                      {bidding && <Loader2 className="h-4 w-4 animate-spin" />}
                      {bidding ? 'Bidding…' : 'Place Bid'}
                    </Button>
                  </div>

                  {errors.amount && (
                    <p className="text-xs text-destructive font-medium">{errors.amount.message}</p>
                  )}

                  {!isLive && (
                    <p className="text-xs text-muted-foreground">
                      Bidding is closed (status: {auction.status}).
                    </p>
                  )}
                </form>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* Similar Auctions */}
      {similarAuctions.length > 0 && (
        <section className="space-y-4 pt-6 border-t border-border">
          <h2 className="fluid-h2 font-bold">Similar Auctions</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {similarAuctions.map((item) => (
              <AuctionCard key={item._id} auction={item} />
            ))}
          </div>
        </section>
      )}

      {/* Sticky Mobile Bid Bar */}
      {isLive && !isOwner && (
        <div className="fixed bottom-16 inset-x-0 z-30 lg:hidden border-t border-border bg-background/95 backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-3 shadow-lg">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Current Bid</p>
            <p className="font-display text-lg font-bold tabular-nums">
              ${Number(auction.currentPrice).toLocaleString()}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={bidDisabled}
            onClick={() => placeAmount(minNext)}
            className="shrink-0"
          >
            {isWinning ? 'Leading' : `Bid $${minNext.toLocaleString()}`}
          </Button>
        </div>
      )}

      {/* Confirm High-Value Bid Dialog */}
      <Dialog
        open={confirmBidAmount !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmBidAmount(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogTitle>Confirm High-Value Bid</DialogTitle>
          <p className="text-sm text-muted-foreground">
            You are about to place a binding bid of{' '}
            <span className="font-semibold text-foreground">
              ${Number(confirmBidAmount || 0).toLocaleString()}
            </span>{' '}
            on {auction.title}.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setConfirmBidAmount(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                const amt = confirmBidAmount;
                setConfirmBidAmount(null);
                if (amt !== null) submitBidConfirmed(amt);
              }}
            >
              Confirm Bid
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Zoom Dialog */}
      <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
        <DialogContent className="max-w-3xl p-2">
          <DialogTitle className="sr-only">{auction.title} zoomed image</DialogTitle>
          <img
            src={images[selectedImg]}
            alt={auction.title}
            className="w-full max-h-[80vh] object-contain rounded-2xl"
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
