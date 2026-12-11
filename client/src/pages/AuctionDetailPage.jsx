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
import { format, formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import ReactMarkdown from 'react-markdown';
import { Drawer } from 'vaul';
import { ReportDialog } from '@/components/ReportDialog';
import { GlassShatter } from '@/components/ui/GlassShatter';
import { settingsApi } from '@/api/settings';

const PriceHistoryChart = lazy(() =>
  import('@/components/PriceHistoryChart').then((m) => ({ default: m.PriceHistoryChart }))
);
const Auction3DViewer = lazy(() =>
  import('@/components/Auction3DViewer').then((m) => ({ default: m.Auction3DViewer }))
);
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit,
  Eye,
  FileDown,
  Heart,
  HelpCircle,
  Image as ImageIcon,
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
import { downloadAuctionReceiptPdf } from '@/lib/pdfReceipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { LotCard } from '@/components/lots/LotCard';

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
  const [viewMode, setViewMode] = useState('2d');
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
  const [confirmMaxBid, setConfirmMaxBid] = useState(null);
  const [dontAskUnder, setDontAskUnder] = useState(() => {
    try {
      return Number(localStorage.getItem('bidflow-skip-confirm-under') || 0);
    } catch {
      return 0;
    }
  });
  const [skipConfirmChecked, setSkipConfirmChecked] = useState(false);
  const [autoBidEnabled, setAutoBidEnabled] = useState(false);
  const [maxBidInput, setMaxBidInput] = useState('');
  const [bidsPage, setBidsPage] = useState(1);
  const [loadingMoreBids, setLoadingMoreBids] = useState(false);
  const [hasMoreBids, setHasMoreBids] = useState(true);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [connStatus, setConnStatus] = useState('live');
  const [timerAnnouncement, setTimerAnnouncement] = useState('');
  const [winShatterKey, setWinShatterKey] = useState(0);

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: false });
  const countdown = useCountdown(auction?.endsAt, serverOffsetMs);

  const minNext =
    auction?.minNextBid ??
    (auction
      ? (auction.bidCount || 0) === 0 && auction.useTieredIncrement
        ? auction.startPrice
        : Math.round((auction.currentPrice + (auction.effectiveIncrement || auction.minIncrement || 1)) * 100) / 100
      : 1);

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
      setConnStatus('live');
      socket.emit('auction:join', { auctionId: id });
    };

    const onDisconnect = () => {
      setDisconnected(true);
      setConnStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting');
    };

    const onReconnectAttempt = () => {
      setConnStatus('reconnecting');
    };

    const onState = (snapshot) => {
      if (snapshot?.auction?._id !== id) return;
      setAuction(snapshot.auction);
      setBids(snapshot.bids || []);
      setHasMoreBids((snapshot.bids || []).length >= 20);
      setBidsPage(1);
      if (typeof snapshot.viewers === 'number') setViewerCount(snapshot.viewers);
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
          minNextBid: payload.minNextBid ?? prev.minNextBid,
          reserveStatus: payload.reserveStatus ?? prev.reserveStatus,
          endsAt: payload.endsAt ?? prev.endsAt,
        };
      });
      if (payload.serverTime) {
        setServerOffsetMs(new Date(payload.serverTime).getTime() - Date.now());
      }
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
      toast.info('Anti-sniping triggered: Extended +2:00');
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
    socket.io.on('reconnect_attempt', onReconnectAttempt);
    socket.on('auction:state', onState);
    socket.on('bid:new', onBidNew);
    socket.on('viewers:count', onViewers);
    socket.on('viewers:update', onViewers);
    socket.on('user:outbid', onOutbid);
    socket.on('bid:outbid', onOutbid);
    socket.on('auction:extended', onExtended);
    socket.on('auction:ended', onEnded);

    if (socket.connected) joinRoom();

    return () => {
      socket.emit('auction:leave', { auctionId: id });
      socket.off('connect', joinRoom);
      socket.off('disconnect', onDisconnect);
      socket.io.off('reconnect_attempt', onReconnectAttempt);
      socket.off('auction:state', onState);
      socket.off('bid:new', onBidNew);
      socket.off('viewers:count', onViewers);
      socket.off('viewers:update', onViewers);
      socket.off('user:outbid', onOutbid);
      socket.off('bid:outbid', onOutbid);
      socket.off('auction:extended', onExtended);
      socket.off('auction:ended', onEnded);
    };
  }, [id, accessToken, user, queryClient]);

  // Threshold-only screen reader timer announcements (5m, 1m, ended)
  useEffect(() => {
    if (!auction) return;
    if (countdown.isEnded) {
      setTimerAnnouncement('Auction has ended');
    } else if (countdown.totalSeconds === 60) {
      setTimerAnnouncement('1 minute remaining in auction');
    } else if (countdown.totalSeconds === 300) {
      setTimerAnnouncement('5 minutes remaining in auction');
    }
  }, [auction, countdown.isEnded, countdown.totalSeconds]);

  const submitBidConfirmed = (amount, maxBidValue = null) => {
    const socket = getSocket(accessToken);
    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${user._id}-${Date.now()}-${Math.random()}`;

    setBidding(true);
    const payload = { auctionId: id, amount, idempotencyKey };
    if (maxBidValue) payload.maxBid = maxBidValue;

    socket.emit('bid:place', payload, (ack) => {
      setBidding(false);
      if (ack?.ok) {
        toast.success(
          maxBidValue
            ? `Auto-bid active up to $${Number(maxBidValue).toLocaleString()}!`
            : `Bid of $${Number(amount).toLocaleString()} placed!`
        );
        setMobileSheetOpen(false);
      } else {
        const errCode = ack?.error?.code;
        const nextMin = ack?.error?.minNextBid;
        if ((errCode === 'OUTBID_RACE' || errCode === 'BID_TOO_LOW') && nextMin) {
          setValue('amount', nextMin, { shouldValidate: true });
          toast.error('Price changed, please review the updated minimum bid.');
        } else {
          toast.error(ack?.error?.message || 'Bid rejected');
        }
      }
    });
  };

  const placeAmount = (amount, maxBidValue = null) => {
    if (!user) {
      navigate('/login');
      return;
    }

    const threshold = biddingPrefs?.confirmBidAboveAmount;
    const shouldSkipLocal = dontAskUnder > 0 && Number(amount) < dontAskUnder;
    if (
      !shouldSkipLocal &&
      (threshold === null || threshold === undefined || Number(amount) >= Number(threshold))
    ) {
      setConfirmBidAmount(Number(amount));
      setConfirmMaxBid(maxBidValue ? Number(maxBidValue) : null);
      return;
    }

    submitBidConfirmed(amount, maxBidValue);
  };

  const onSubmitBid = (values) => {
    const parsedMax = autoBidEnabled && maxBidInput ? Number(maxBidInput) : null;
    if (parsedMax !== null && (!Number.isFinite(parsedMax) || parsedMax < values.amount)) {
      toast.error('Max auto-bid must be greater than or equal to your bid');
      return;
    }
    placeAmount(values.amount, parsedMax);
  };

  const handleLoadMoreBids = async () => {
    if (loadingMoreBids || !hasMoreBids) return;
    setLoadingMoreBids(true);
    try {
      const nextPage = bidsPage + 1;
      const res = await auctionsApi.getBids(id, { page: nextPage, limit: 20 });
      const nextItems = res?.items || [];
      setBids((prev) => [...prev, ...nextItems]);
      setBidsPage(nextPage);
      setHasMoreBids(nextItems.length >= 20);
    } catch {
      toast.error('Could not load older bids');
    } finally {
      setLoadingMoreBids(false);
    }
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
            <div className="absolute top-4 right-4 z-10 inline-flex rounded-full bg-background/85 backdrop-blur border border-border p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === '2d'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" /> Photos
              </button>
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === '3d'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Box className="h-3.5 w-3.5" /> 3D View
              </button>
            </div>

            {viewMode === '3d' ? (
              <Suspense fallback={<Skeleton className="aspect-[4/3] w-full" />}>
                <Auction3DViewer
                  imageUrl={images[selectedImg]}
                  modelUrl={auction.model3dUrl}
                  title={auction.title}
                />
              </Suspense>
            ) : (
              <>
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
              </>
            )}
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
            <CardContent className="pt-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>{sellerInitials}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-display font-semibold text-sm">{sellerName}</p>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Star className="h-3.5 w-3.5 text-warning fill-warning" />
                    <span>
                      4.9 · 312 reviews
                      {auction.sellerId?.createdAt
                        ? ` · Member since ${format(new Date(auction.sellerId.createdAt), 'yyyy')}`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {auction.sellerId?.sellerStatus === 'approved' && (
                  <Badge variant="success">Verified Seller</Badge>
                )}
                {sellerStoreSlug && (
                  <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                    <Link to={`/sellers/${sellerStoreSlug}`}>Profile</Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Tabs: Description / Bid History / Shipping */}
          <Tabs defaultValue="description">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="description">Description</TabsTrigger>
              <TabsTrigger value="history">Bid history ({auction.bidCount ?? bids.length})</TabsTrigger>
              <TabsTrigger value="shipping">Shipping</TabsTrigger>
            </TabsList>

            <TabsContent value="description">
              <Card>
                <CardContent className="pt-6 space-y-4">
                  {showAiBadgeToBuyers && auction.aiAssist?.accepted && (
                    <Badge variant="outline" className="text-[11px]">
                      AI-assisted listing draft (reviewed by seller)
                    </Badge>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-2xl bg-muted/40 p-3.5 text-xs">
                    <div>
                      <p className="text-muted-foreground">Condition</p>
                      <p className="font-semibold text-foreground mt-0.5">
                        {auction.condition || 'Verified Pre-Owned'}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Category</p>
                      <p className="font-semibold text-foreground mt-0.5">{auction.category}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Brand / Model</p>
                      <p className="font-semibold text-foreground mt-0.5">
                        {auction.brandModel || 'See details'}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Included</p>
                      <p className="font-semibold text-foreground mt-0.5">
                        {auction.whatsIncluded || 'Item + Inspection'}
                      </p>
                    </div>
                  </div>
                  <div className="text-sm text-foreground/85 leading-relaxed space-y-2 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-foreground [&_ul]:list-disc [&_ul]:pl-5">
                    <ReactMarkdown>{auction.description}</ReactMarkdown>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="history" className="space-y-4">
              <Suspense fallback={<Skeleton className="h-56 w-full rounded-2xl" />}>
                <PriceHistoryChart data={chartData} />
              </Suspense>

              <Card>
                <CardContent className="pt-6 space-y-3">
                  {bids.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No bids yet. Be the first to bid!
                    </p>
                  ) : (
                    <>
                      <Virtuoso
                        style={{ height: Math.min(320, bids.length * 58) }}
                        data={bids}
                        itemContent={(_index, bid) => (
                          <div className="py-3 flex items-center justify-between border-b border-border/60 last:border-0 text-sm">
                            <div>
                              <div className="flex items-center gap-2">
                                <p className="font-medium">
                                  {bid.bidderAlias || bid.bidderName}
                                </p>
                                {bid.type === 'auto' && (
                                  <Badge variant="outline" className="text-[10px] h-4 px-1.5">
                                    Auto-bid
                                  </Badge>
                                )}
                              </div>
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
                      {hasMoreBids && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={loadingMoreBids}
                          onClick={handleLoadMoreBids}
                        >
                          {loadingMoreBids ? 'Loading…' : 'Load more bids'}
                        </Button>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="shipping">
              <Card>
                <CardContent className="pt-6 grid sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Shipping Estimate</p>
                    <p className="font-semibold mt-0.5">
                      ${Number(auction.shippingEstimate ?? 15).toLocaleString()} insured tracked
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Delivery Window</p>
                    <p className="font-semibold mt-0.5">3–5 business days after payment</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Dispatch Location</p>
                    <p className="font-semibold mt-0.5">
                      {auction.shippingLocation || 'Austin, TX · Ships within 2 business days'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Return Policy</p>
                    <p className="font-semibold mt-0.5">
                      {auction.returnPolicy ||
                        '14-day buyer protection return if item differs from description'}
                    </p>
                  </div>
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
                    role="timer"
                    className={`flex items-center justify-end gap-1.5 font-display font-bold tabular-nums ${
                      countdown.isUrgent
                        ? 'text-destructive animate-pulse'
                        : countdown.totalSeconds > 0 && countdown.totalSeconds <= 300
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-foreground'
                    }`}
                  >
                    <Clock className="w-4 h-4" aria-hidden="true" />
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
                  <span className="sr-only" aria-live="polite">
                    {timerAnnouncement}
                  </span>
                  {auction.endsAt && (
                    <p className="text-[11px] text-foreground/70 mt-0.5">
                      Ends {format(new Date(auction.endsAt), 'MMM d, h:mm a')}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2 text-xs text-foreground/75 mt-1">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          connStatus === 'live'
                            ? 'bg-emerald-500'
                            : connStatus === 'reconnecting'
                              ? 'bg-amber-500 animate-pulse'
                              : 'bg-destructive'
                        }`}
                        aria-hidden="true"
                      />
                      {connStatus === 'live'
                        ? 'Live'
                        : connStatus === 'reconnecting'
                          ? 'Reconnecting…'
                          : 'Offline'}
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      {auction.bidCount} bids
                    </span>
                  </div>
                </div>
              </div>

              {(auction.bidCount || 0) > 0 && auction.reserveStatus && auction.reserveStatus !== 'none' ? (
                <div className="flex items-center gap-2 text-xs font-medium">
                  <ShieldCheck
                    className={`w-4 h-4 ${
                      auction.reserveStatus === 'met' ? 'text-success' : 'text-warning'
                    }`}
                  />
                  <span>
                    {auction.reserveStatus === 'met' ? 'Reserve met' : 'Reserve not met'}
                  </span>
                </div>
              ) : auction.reserveStatus === 'has_reserve' ? (
                <div className="flex items-center gap-2 text-xs text-foreground/75">
                  <ShieldCheck className="w-4 h-4 text-muted-foreground" />
                  <span>Has reserve price</span>
                </div>
              ) : null}

              <p className="text-[11px] text-foreground/75">
                Bids in the last 2 min extend the auction.
              </p>

              {!user ? (
                <Button asChild className="w-full">
                  <Link to="/login">Sign in to bid</Link>
                </Button>
              ) : !user.emailVerified ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-1">
                  <p className="font-semibold text-foreground">Email verification required</p>
                  <p className="text-foreground/80">
                    Verify your email address in Settings before placing bids.
                  </p>
                </div>
              ) : isOwner ? (
                <div className="space-y-2">
                  <p className="text-xs text-foreground/75">
                    You are the seller of this listing. Bidding on your own lot is disabled.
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
                  <div>
                    <p className="text-[11px] font-medium text-foreground/75 mb-1.5">Raise to</p>
                    <div className="grid grid-cols-3 gap-2">
                      {[5, 10, 25].map((inc) => {
                        const val = Math.round((auction.currentPrice + inc) * 100) / 100;
                        return (
                          <Button
                            key={inc}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bidDisabled}
                            onClick={() => setValue('amount', val, { shouldValidate: true })}
                          >
                            +${inc} (${val})
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="bid-amount-input" className="text-xs font-medium">
                      Your bid
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                          $
                        </span>
                        <Input
                          id="bid-amount-input"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          disabled={bidDisabled}
                          aria-invalid={Boolean(errors.amount)}
                          aria-describedby="bid-helper-text"
                          className="pl-7"
                          {...register('amount')}
                        />
                      </div>
                      <Button type="submit" disabled={bidDisabled}>
                        {bidding && <Loader2 className="h-4 w-4 animate-spin" />}
                        {bidding ? 'Bidding…' : isWinning ? 'Leading' : 'Place Bid'}
                      </Button>
                    </div>
                    <p id="bid-helper-text" className="text-[11px] text-foreground/75">
                      Minimum bid: ${Number(minNext).toLocaleString()}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/30 p-2.5 space-y-2">
                    <label className="flex items-center justify-between gap-2 text-xs font-medium cursor-pointer">
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={autoBidEnabled}
                          onChange={(e) => setAutoBidEnabled(e.target.checked)}
                          className="accent-primary"
                        />
                        Set max (auto-bid)
                      </span>
                      <HelpCircle
                        className="h-3.5 w-3.5 text-muted-foreground"
                        title="We automatically bid the minimum needed to keep you ahead up to your max."
                      />
                    </label>
                    {autoBidEnabled && (
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min={minNext}
                        value={maxBidInput}
                        onChange={(e) => setMaxBidInput(e.target.value)}
                        placeholder={`Max amount (e.g. ${minNext + 50})`}
                        aria-label="Maximum auto-bid amount"
                        className="h-8 text-xs"
                      />
                    )}
                  </div>

                  {errors.amount && (
                    <p className="text-xs text-destructive font-medium" role="alert">
                      {errors.amount.message}
                    </p>
                  )}

                  {!isLive && (
                    <div className="space-y-2">
                      <p className="text-xs text-foreground/75">
                        Bidding is closed (status: {auction.status}).
                      </p>
                      {isWinning && auction.reserveMet && (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full gap-1.5"
                          onClick={() =>
                            downloadAuctionReceiptPdf({
                              auction,
                              buyerName: user?.name || 'Winning Bidder',
                            })
                          }
                        >
                          <FileDown className="h-4 w-4" /> Download Receipt (PDF)
                        </Button>
                      )}
                    </div>
                  )}
                </form>
              )}
            </CardContent>
          </Card>

          {/* Trust & Information */}
          <Card>
            <CardContent className="pt-5 space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">BidFlow Buyer Protection</p>
                  <p className="text-foreground/75">Verified escrow checkout &amp; 14-day dispute coverage.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <CreditCard className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Payment Methods</p>
                  <p className="text-foreground/75">Cards, Apple Pay, Wire Transfer upon auction close.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Truck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Tracked Insured Shipping</p>
                  <p className="text-foreground/75">
                    Est. ${Number(auction.shippingEstimate ?? 15).toLocaleString()} · Ships in 2 business days.
                  </p>
                </div>
              </div>
              <details className="pt-2 border-t border-border group">
                <summary className="flex items-center justify-between cursor-pointer font-semibold py-1 list-none">
                  <span>How bidding works</span>
                  <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="mt-2 space-y-1.5 text-foreground/75 leading-relaxed">
                  <li>• <strong>Tiered increments:</strong> $5 (&lt;$100), $10 ($100–$499), $25 ($500–$999), $50 ($1k+).</li>
                  <li>• <strong>Anti-sniping:</strong> Valid bids in the final 2 minutes extend the clock by 2 minutes.</li>
                  <li>• <strong>Proxy auto-bid:</strong> Set a private max; we bid only the minimum needed to lead.</li>
                  <li>• <strong>Reserve price:</strong> Hidden minimum; lot only sells once reserve is met.</li>
                </ul>
              </details>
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
              <LotCard key={item._id} auction={item} />
            ))}
          </div>
        </section>
      )}

      {/* Sticky Mobile Bid Bar + Bottom Sheet */}
      {isLive && !isOwner && (
        <Drawer.Root open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
          <div className="fixed bottom-16 inset-x-0 z-30 lg:hidden border-t border-border bg-background/95 backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-3 shadow-lg">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {auction.bidCount > 0 ? 'Current Bid' : 'Starting Price'}
              </p>
              <p className="font-display text-lg font-bold tabular-nums">
                ${Number(auction.currentPrice).toLocaleString()}
              </p>
            </div>
            <Drawer.Trigger asChild>
              <Button type="button" size="sm" disabled={bidDisabled} className="shrink-0">
                {isWinning ? 'Leading' : 'Place bid'}
              </Button>
            </Drawer.Trigger>
          </div>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-card border-t border-border p-6 space-y-4">
              <div className="mx-auto w-12 h-1.5 rounded-full bg-muted" />
              <Drawer.Title className="font-display text-lg font-semibold">
                Bid on {auction.title}
              </Drawer.Title>
              <p className="text-xs text-muted-foreground">
                Minimum next bid: ${Number(minNext).toLocaleString()}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[5, 10, 25].map((inc) => {
                  const val = Math.round((auction.currentPrice + inc) * 100) / 100;
                  return (
                    <Button
                      key={inc}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={bidDisabled}
                      onClick={() => placeAmount(val)}
                    >
                      +${inc} (${val})
                    </Button>
                  );
                })}
              </div>
              <Button
                type="button"
                className="w-full"
                disabled={bidDisabled}
                onClick={() => placeAmount(minNext)}
              >
                Bid ${Number(minNext).toLocaleString()}
              </Button>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}

      {/* Confirm Bid Dialog */}
      <Dialog
        open={confirmBidAmount !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmBidAmount(null);
            setConfirmMaxBid(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogTitle>
            Bid ${Number(confirmBidAmount || 0).toLocaleString()} on {auction.title}?
          </DialogTitle>
          <div className="space-y-2 rounded-xl bg-muted/40 p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Your bid</span>
              <span className="font-semibold tabular-nums">
                ${Number(confirmBidAmount || 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Shipping estimate</span>
              <span className="tabular-nums">${Number(auction.shippingEstimate ?? 15).toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Buyer protection (3%)</span>
              <span className="tabular-nums">
                ${(Number(confirmBidAmount || 0) * 0.03).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 font-semibold text-sm">
              <span>Est. total</span>
              <span className="tabular-nums">
                $
                {(
                  Number(confirmBidAmount || 0) * 1.03 +
                  Number(auction.shippingEstimate ?? 15)
                ).toFixed(2)}
              </span>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={skipConfirmChecked}
              onChange={(e) => setSkipConfirmChecked(e.target.checked)}
              className="accent-primary"
            />
            Don&apos;t ask again for bids under $100
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setConfirmBidAmount(null);
                setConfirmMaxBid(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                const amt = confirmBidAmount;
                const mx = confirmMaxBid;
                if (skipConfirmChecked) {
                  setDontAskUnder(100);
                  try {
                    localStorage.setItem('bidflow-skip-confirm-under', '100');
                  } catch {
                    // ignore storage errors
                  }
                }
                setConfirmBidAmount(null);
                setConfirmMaxBid(null);
                if (amt !== null) submitBidConfirmed(amt, mx);
              }}
            >
              Confirm Bid
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Zoom Dialog */}
      <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
        <DialogContent className="max-w-3xl p-2 relative">
          <DialogTitle className="sr-only">{auction.title} zoomed image</DialogTitle>
          <img
            src={images[selectedImg]}
            alt={auction.title}
            className="w-full max-h-[80vh] object-contain rounded-2xl"
          />
          {images.length > 1 && (
            <>
              <Button
                type="button"
                size="icon"
                variant="secondary"
                aria-label="Previous image"
                onClick={() =>
                  setSelectedImg((prev) => (prev - 1 + images.length) % images.length)
                }
                className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-background/85 backdrop-blur"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="secondary"
                aria-label="Next image"
                onClick={() => setSelectedImg((prev) => (prev + 1) % images.length)}
                className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-background/85 backdrop-blur"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
