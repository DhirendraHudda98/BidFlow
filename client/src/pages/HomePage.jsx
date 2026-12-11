import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { Drawer } from 'vaul';
import { VirtuosoGrid } from 'react-virtuoso';
import {
  ArrowRight,
  Car,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Flame,
  Gavel,
  Palette,
  RefreshCw,
  Search,
  ShieldCheck,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Watch,
} from 'lucide-react';
import { LotCard } from '@/components/lots/LotCard';
import { SkeletonCard } from '@/components/SkeletonCard';
import { EmptyState } from '@/components/EmptyState';
import { Hero } from '@/components/hero/Hero';
import { LOTS } from '@/components/hero/heroData';
import SpotlightCard from '@/components/SpotlightCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useCategoriesQuery,
  useEndingSoonQuery,
  useLotsQuery,
} from '@/hooks/useLotsQuery';
import { useScrollReveal } from '@/hooks/useScrollReveal';
import { cn } from '@/lib/cn';
import { getSocket } from '@/socket/socket';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';

const CATEGORY_CARDS = [
  { name: 'Watches', icon: Watch },
  { name: 'Electronics', icon: Cpu },
  { name: 'Art', icon: Palette },
  { name: 'Fashion', icon: Shirt },
  { name: 'Collectibles', icon: Sparkles },
  { name: 'Vehicles', icon: Car },
];

export function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const dark = useThemeStore((s) => s.dark);
  const pageScopeRef = useRef(null);

  useScrollReveal(pageScopeRef);

  const status = searchParams.get('status') ?? 'live';
  const category = searchParams.get('category') ?? '';
  const chip = searchParams.get('chip') ?? 'all';
  const sort = searchParams.get('sort') ?? 'endingSoon';
  const q = searchParams.get('q') ?? '';
  const maxPrice = Number(searchParams.get('maxPrice') ?? 5000);
  const page = Math.max(1, Number(searchParams.get('page') ?? 1));

  const [searchInput, setSearchInput] = useState(q);
  const [carouselHover, setCarouselHover] = useState(false);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: 'start',
    loop: false,
    containScroll: 'trimSnaps',
  });

  const syncCarouselButtons = useCallback(() => {
    if (!emblaApi) return;
    setCanScrollPrev(emblaApi.canScrollPrev());
    setCanScrollNext(emblaApi.canScrollNext());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return undefined;
    syncCarouselButtons();
    emblaApi.on('select', syncCarouselButtons);
    emblaApi.on('reInit', syncCarouselButtons);
    return () => {
      emblaApi.off('select', syncCarouselButtons);
      emblaApi.off('reInit', syncCarouselButtons);
    };
  }, [emblaApi, syncCarouselButtons]);

  const updateParam = (updates) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([k, v]) => {
      if (v === '' || v === undefined || v === null) {
        next.delete(k);
      } else {
        next.set(k, String(v));
      }
    });
    setSearchParams(next, { replace: true });
  };

  const { data: contentData, isLoading: isCategoriesLoading } = useCategoriesQuery();

  const categoryCards = useMemo(() => {
    const iconMap = new Map(CATEGORY_CARDS.map((c) => [c.name.toLowerCase(), c.icon]));
    const apiCategories = contentData?.categories || [];
    if (apiCategories.length > 0) {
      return apiCategories.map((c) => ({
        name: c.name,
        slug: c.slug || c.name.toLowerCase(),
        itemCount: typeof c.itemCount === 'number' ? c.itemCount : 0,
        icon: iconMap.get(String(c.name || '').toLowerCase()) || Sparkles,
      }));
    }
    const counts = contentData?.categoryCounts || {};
    return CATEGORY_CARDS.map((c) => ({
      name: c.name,
      slug: c.name.toLowerCase(),
      itemCount: counts[c.name] ?? 0,
      icon: c.icon,
    }));
  }, [contentData]);

  const dynamicCategories = useMemo(() => {
    const base = CATEGORY_CARDS.map((c) => c.name);
    const fromApi = (contentData?.categories || []).map((c) => c.name);
    return Array.from(new Set([...base, ...fromApi]));
  }, [contentData]);

  const {
    items: endingSoon,
    isLoading: isEndingSoonLoading,
    isError: isEndingSoonError,
    refetch: refetchEndingSoon,
  } = useEndingSoonQuery(10);

  const {
    items: auctions,
    total,
    isLoading,
    isError,
    refetch,
  } = useLotsQuery({ status, category, q, chip, maxPrice, sort, page, limit: 12 });

  const totalPages = Math.max(1, Math.ceil(total / 12));

  useEffect(() => {
    if (!emblaApi || carouselHover || endingSoon.length <= 1) return undefined;
    const timer = setInterval(() => {
      if (emblaApi.canScrollNext()) emblaApi.scrollNext();
      else emblaApi.scrollTo(0);
    }, 4500);
    return () => clearInterval(timer);
  }, [emblaApi, carouselHover, endingSoon.length]);

  const liveSocket = useMemo(() => {
    if (endingSoon.length === 0 && auctions.length === 0) return null;
    return getSocket(accessToken);
  }, [endingSoon.length, auctions.length, accessToken]);

  useEffect(() => {
    if (!liveSocket) return undefined;
    const onBidNew = (payload) => {
      if (!payload?.auctionId) return;
      queryClient.setQueriesData({ queryKey: ['auctions'] }, (prev) => {
        if (!prev?.items) return prev;
        return {
          ...prev,
          items: prev.items.map((item) =>
            item._id === payload.auctionId
              ? {
                  ...item,
                  currentPrice: payload.currentPrice ?? item.currentPrice,
                  bidCount: payload.bidCount ?? item.bidCount,
                  endsAt: payload.endsAt ?? item.endsAt,
                }
              : item
          ),
        };
      });
    };
    liveSocket.on('bid:new', onBidNew);
    return () => {
      liveSocket.off('bid:new', onBidNew);
    };
  }, [liveSocket, queryClient]);

  const heroLots = useMemo(() => {
    if (endingSoon.length === 0) return null;
    return endingSoon.slice(0, 5).map((a, i) => {
      const theme = LOTS[i % LOTS.length];
      const remainingSec = Math.max(
        30,
        Math.floor((new Date(a.endsAt).getTime() - Date.now()) / 1000)
      );
      return {
        id: a._id,
        name: a.title,
        category: a.category,
        img: a.images?.[0] || theme.img,
        bg: theme.bg,
        ink: theme.ink,
        accent: theme.accent,
        startBid: a.startPrice,
        currentBid: a.currentPrice,
        increment: a.minIncrement || 5,
        bidCount: a.bidCount || 0,
        endsInSec: remainingSec,
        watchers: 24 + i * 11,
        isLiveBackend: true,
      };
    });
  }, [endingSoon]);

  const handleSearch = (e) => {
    e.preventDefault();
    updateParam({ q: searchInput, page: 1 });
  };

  const renderFilterControls = () => (
    <>
      <Select
        value={status}
        onValueChange={(val) => updateParam({ status: val, page: 1 })}
      >
        <SelectTrigger className="w-[140px]" aria-label="Filter by status">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="live">Live</SelectItem>
          <SelectItem value="scheduled">Upcoming</SelectItem>
          <SelectItem value="ended">Ended</SelectItem>
          <SelectItem value="all">All Statuses</SelectItem>
        </SelectContent>
      </Select>

      <Select
        value={category || 'all'}
        onValueChange={(val) => updateParam({ category: val === 'all' ? '' : val, page: 1 })}
      >
        <SelectTrigger className="w-[155px]" aria-label="Filter by category">
          <SelectValue placeholder="Category" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Categories</SelectItem>
          {dynamicCategories.map((name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
          <SelectItem value="Other">Other</SelectItem>
        </SelectContent>
      </Select>

      <Select value={sort} onValueChange={(val) => updateParam({ sort: val, page: 1 })}>
        <SelectTrigger className="w-[165px]" aria-label="Sort auctions">
          <SelectValue placeholder="Sort" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="endingSoon">Ending Soon</SelectItem>
          <SelectItem value="newest">Newest</SelectItem>
          <SelectItem value="priceAsc">Price: Low to High</SelectItem>
          <SelectItem value="priceDesc">Price: High to Low</SelectItem>
        </SelectContent>
      </Select>

      <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-input bg-card text-xs">
        <span className="text-muted-foreground whitespace-nowrap">Max ${maxPrice}</span>
        <input
          type="range"
          min="100"
          max="5000"
          step="100"
          value={maxPrice}
          aria-label="Maximum price"
          onChange={(e) => updateParam({ maxPrice: e.target.value })}
          className="w-24 accent-primary"
        />
      </div>
    </>
  );

  return (
    <div>
      <Hero lots={heroLots} socket={liveSocket} />

      <div ref={pageScopeRef} className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-16">
        {/* Ending Soon Embla Carousel */}
        <section
          id="ending-soon"
          data-reveal
          aria-labelledby="ending-soon-heading"
          onMouseEnter={() => setCarouselHover(true)}
          onMouseLeave={() => setCarouselHover(false)}
        >
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-destructive" aria-hidden="true" />
              <h2 id="ending-soon-heading" className="fluid-h2 font-bold">
                Ending Soon
              </h2>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label="Scroll previous"
                disabled={!canScrollPrev}
                onClick={() => emblaApi?.scrollPrev()}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Scroll next"
                disabled={!canScrollNext}
                onClick={() => emblaApi?.scrollNext()}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {isEndingSoonLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : isEndingSoonError ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 flex items-center justify-between gap-4">
              <p className="text-sm text-destructive">Failed to load ending soon lots.</p>
              <Button variant="outline" size="sm" onClick={() => refetchEndingSoon()}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Retry
              </Button>
            </div>
          ) : endingSoon.length > 0 ? (
            <div className="overflow-hidden" ref={emblaRef}>
              <div className="flex gap-5">
                {endingSoon.map((item) => (
                  <div
                    key={item._id}
                    className="flex-[0_0_84%] sm:flex-[0_0_45%] lg:flex-[0_0_30%] xl:flex-[0_0_23%] min-w-0"
                  >
                    <LotCard auction={item} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* Categories */}
        <section id="categories" data-reveal aria-labelledby="categories-heading" className="space-y-5">
          <h2 id="categories-heading" className="fluid-h2 font-bold">
            Browse by Category
          </h2>
          {isCategoriesLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 rounded-2xl border border-border bg-muted/40 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {categoryCards.map((cat) => {
                const Icon = cat.icon;
                const active =
                  category.toLowerCase() === cat.name.toLowerCase() ||
                  category.toLowerCase() === cat.slug.toLowerCase();
                return (
                  <Link
                    key={cat.slug || cat.name}
                    to={active ? '/' : `/?category=${encodeURIComponent(cat.slug)}`}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      active
                        ? 'border-primary bg-primary/10 text-primary shadow-soft'
                        : 'border-border bg-card hover:bg-muted/60 hover:-translate-y-0.5 text-foreground'
                    )}
                  >
                    <Icon className="h-6 w-6" aria-hidden="true" />
                    <span className="text-xs font-semibold">{cat.name}</span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {cat.itemCount} {cat.itemCount === 1 ? 'lot' : 'lots'}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Sticky Filter Bar + Live Now Grid */}
        <section id="live-auctions" aria-labelledby="live-auctions-heading" className="space-y-6">
          <h2 id="live-auctions-heading" className="sr-only">
            Live Auctions
          </h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lot filters">
            {[
              { id: 'all', label: 'All Lots' },
              { id: 'ending1h', label: 'Ending < 1h' },
              { id: 'official', label: 'Official' },
              { id: 'charity', label: 'Charity' },
            ].map((item) => {
              const isSelected = chip === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => updateParam({ chip: item.id === 'all' ? '' : item.id, page: 1 })}
                  className={cn(
                    'px-3.5 py-1.5 rounded-full text-xs font-medium border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    isSelected
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/50'
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <div className="sticky top-2 z-20 rounded-2xl border border-border bg-card/90 backdrop-blur-md p-3 shadow-soft flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <form onSubmit={handleSearch} className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search live auctions…"
                className="pl-10"
              />
            </form>

            {/* Desktop Filters */}
            <div className="hidden md:flex flex-wrap items-center gap-2">
              {renderFilterControls()}
            </div>

            {/* Mobile Vaul Filter Drawer */}
            <div className="md:hidden flex justify-end">
              <Drawer.Root>
                <Drawer.Trigger asChild>
                  <Button variant="outline" className="w-full">
                    <SlidersHorizontal className="h-4 w-4" /> Filters &amp; Sort
                  </Button>
                </Drawer.Trigger>
                <Drawer.Portal>
                  <Drawer.Overlay className="fixed inset-0 z-50 bg-black/50" />
                  <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-card border-t border-border p-6 space-y-4">
                    <div className="mx-auto w-12 h-1.5 rounded-full bg-muted" />
                    <Drawer.Title className="font-display text-lg font-semibold">
                      Filter Auctions
                    </Drawer.Title>
                    <div className="flex flex-col gap-3">{renderFilterControls()}</div>
                  </Drawer.Content>
                </Drawer.Portal>
              </Drawer.Root>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : isError ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center space-y-3">
              <p className="text-sm font-medium text-destructive">
                Unable to load auctions right now.
              </p>
              <Button variant="outline" onClick={() => refetch()}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Retry
              </Button>
            </div>
          ) : auctions.length === 0 ? (
            <EmptyState
              title="No auctions match your filters"
              description="Try clearing your search query or adjusting the category and price slider."
              actionLabel="Reset filters"
              onAction={() => {
                setSearchInput('');
                setSearchParams(new URLSearchParams(), { replace: true });
              }}
            />
          ) : auctions.length > 24 ? (
            <VirtuosoGrid
              useWindowScroll
              data={auctions}
              listClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
              itemContent={(_index, item) => <LotCard key={item._id} auction={item} />}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {auctions.map((item) => (
                  <LotCard key={item._id} auction={item} />
                ))}
              </div>
              <Pagination
                page={page}
                totalPages={totalPages}
                onPageChange={(nextPage) => updateParam({ page: nextPage })}
                className="pt-4"
              />
            </>
          )}
        </section>

        {/* How it works */}
        <section id="how-it-works" className="space-y-6">
          <h2 data-reveal className="fluid-h2 font-bold text-center">
            How BidFlow Works
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: '01',
                title: 'Join a Live Room',
                desc: 'Subscribe to any auction room with zero-lag Socket.IO updates and server-synced countdowns.',
              },
              {
                step: '02',
                title: 'Bid Atomically',
                desc: 'Every bid is validated in one atomic database operation with idempotency protection.',
              },
              {
                step: '03',
                title: 'Fair Anti-Sniping',
                desc: 'Late bids in the final 60 seconds automatically extend the clock so everyone gets a fair shot.',
              },
            ].map((item) => (
              <div key={item.step} data-reveal>
                <SpotlightCard
                  theme={dark ? 'dark' : 'light'}
                  spotlightColor="hsl(var(--primary) / 0.2)"
                  intensity={0.08}
                  borderGlow={0.35}
                  spotlightSize={200}
                  flare={false}
                  className="h-full rounded-3xl border border-border/80 bg-card p-6 shadow-soft transition-transform duration-200 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5"
                >
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-widest uppercase bg-primary/10 text-primary tabular-nums">
                    Step {item.step}
                  </span>
                  <h3 className="font-display text-lg font-semibold tracking-tight mt-3">
                    {item.title}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{item.desc}</p>
                </SpotlightCard>
              </div>
            ))}
          </div>
        </section>

        {/* Trust strip */}
        <section data-reveal className="rounded-3xl border border-border bg-card/70 px-6 py-6 grid grid-cols-1 sm:grid-cols-3 gap-6 text-center sm:text-left">
          <div className="flex items-center justify-center sm:justify-start gap-3">
            <ShieldCheck className="h-7 w-7 text-success shrink-0" />
            <div>
              <p className="font-semibold text-sm">Verified Sellers</p>
              <p className="text-xs text-muted-foreground">Authenticated accounts &amp; transparent history</p>
            </div>
          </div>
          <div className="flex items-center justify-center sm:justify-start gap-3">
            <Gavel className="h-7 w-7 text-primary shrink-0" />
            <div>
              <p className="font-semibold text-sm">Concurrency-Safe Bids</p>
              <p className="text-xs text-muted-foreground">Atomic MongoDB updates, zero race conditions</p>
            </div>
          </div>
          <div className="flex items-center justify-center sm:justify-start gap-3">
            <Timer className="h-7 w-7 text-warning shrink-0" />
            <div>
              <p className="font-semibold text-sm">60s Anti-Sniping</p>
              <p className="text-xs text-muted-foreground">Automatic clock extensions on late bids</p>
            </div>
          </div>
        </section>

        {/* Footer CTA */}
        <section className="rounded-3xl bg-primary text-primary-foreground p-8 sm:p-12 flex flex-col md:flex-row items-center justify-between gap-6 shadow-lifted">
          <div>
            <h2 className="fluid-h2 font-bold">Ready to launch your next drop?</h2>
            <p className="text-sm opacity-90 mt-2 max-w-xl">
              List an item in under a minute with real-time bidding, reserve price protection, and
              automated winner notifications.
            </p>
          </div>
          <Button asChild size="lg" variant="accent" className="shrink-0">
            <Link to="/auctions/new">
              Sell an Item <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </section>
      </div>
    </div>
  );
}
