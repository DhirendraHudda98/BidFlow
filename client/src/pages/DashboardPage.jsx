import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import NumberFlow from '@number-flow/react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ArrowUpDown,
  Gavel,
  Heart,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Trophy,
} from 'lucide-react';
import { auctionsApi } from '@/api/auctions';
import { watchlistApi } from '@/api/watchlist';
import { usePermissions } from '@/hooks/usePermissions';
import { SellerStatusBadge } from '@/components/SellerStatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Pagination } from '@/components/ui/pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/EmptyState';

export function DashboardPage() {
  const queryClient = useQueryClient();
  const { user, can } = usePermissions();
  const [sortAsc, setSortAsc] = useState(false);
  const [listingQuery, setListingQuery] = useState('');
  const [listingStatus, setListingStatus] = useState('all');
  const [publishingId, setPublishingId] = useState(null);
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const handlePublishDraft = async (auctionId) => {
    setPublishingId(auctionId);
    try {
      await auctionsApi.publish(auctionId);
      toast.success('Listing published!');
      queryClient.invalidateQueries({ queryKey: ['me', 'auctions'] });
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not publish listing');
    } finally {
      setPublishingId(null);
    }
  };

  const handleRemoveWatch = async (auctionId) => {
    try {
      await watchlistApi.remove(auctionId);
      toast.success('Removed from watchlist');
      queryClient.invalidateQueries({ queryKey: ['watchlist'] });
    } catch {
      toast.error('Could not update watchlist');
    }
  };

  const {
    data: listingsData,
    isLoading: l1,
    isError: e1,
    isFetching: f1,
    refetch: refetchListings,
  } = useQuery({
    queryKey: ['me', 'auctions'],
    queryFn: () => auctionsApi.myAuctions({ limit: 50 }),
  });

  const {
    data: bidsData,
    isLoading: l2,
    isError: e2,
    isFetching: f2,
    refetch: refetchBids,
  } = useQuery({
    queryKey: ['me', 'bids'],
    queryFn: () => auctionsApi.myBids({ limit: 50 }),
  });

  const {
    data: watchData,
    isLoading: l3,
    isError: e3,
    isFetching: f3,
    refetch: refetchWatch,
  } = useQuery({
    queryKey: ['watchlist'],
    queryFn: () => watchlistApi.list({ limit: 50 }),
  });

  const listings = useMemo(() => listingsData?.items || [], [listingsData]);
  const bids = useMemo(() => bidsData?.items || [], [bidsData]);
  const watchlist = useMemo(() => watchData?.items || [], [watchData]);
  const wonItems = useMemo(
    () => bids.filter((a) => a.status === 'ended' && a.isWinning && a.reserveMet),
    [bids]
  );
  const outbidLiveCount = useMemo(
    () => bids.filter((a) => a.status === 'live' && !a.isWinning).length,
    [bids]
  );

  const filteredListings = useMemo(() => {
    const qLower = listingQuery.trim().toLowerCase();
    return listings.filter((a) => {
      if (listingStatus !== 'all' && a.status !== listingStatus) return false;
      if (qLower && !String(a.title || '').toLowerCase().includes(qLower)) return false;
      return true;
    });
  }, [listings, listingQuery, listingStatus]);

  const sortedListings = useMemo(() => {
    const copy = [...filteredListings];
    copy.sort((a, b) => (sortAsc ? a.currentPrice - b.currentPrice : b.currentPrice - a.currentPrice));
    return copy;
  }, [filteredListings, sortAsc]);

  const pagedListings = sortedListings.slice((page - 1) * pageSize, page * pageSize);
  const totalPages = Math.max(1, Math.ceil(sortedListings.length / pageSize));

  const chartData = useMemo(
    () =>
      listings.slice(0, 6).map((a) => ({
        name: a.title.slice(0, 12),
        bids: a.bidCount,
        price: a.currentPrice,
      })),
    [listings]
  );

  const loading = l1 || l2 || l3;
  const fetching = f1 || f2 || f3;
  const hasError = e1 || e2 || e3;

  const refetchAll = () => {
    refetchListings();
    refetchBids();
    refetchWatch();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="fluid-h2 font-bold">Dashboard</h1>
          {outbidLiveCount > 0 && (
            <Badge variant="warning" className="text-xs">
              Outbid on {outbidLiveCount} live {outbidLiveCount === 1 ? 'lot' : 'lots'}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={refetchAll} disabled={fetching}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${fetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button asChild size="sm">
            <Link to="/auctions/new">
              <Plus className="h-3.5 w-3.5 mr-1" /> New Listing
            </Link>
          </Button>
          {user?.accountType === 'seller' && (
            <>
              <Button asChild size="sm" variant="outline">
                <Link to="/seller/automation">Automation Hub</Link>
              </Button>
              <SellerStatusBadge status={user.sellerStatus} />
            </>
          )}
        </div>
      </div>

      {user?.accountType === 'seller' && user?.sellerStatus !== 'approved' && (
        <div className="rounded-2xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <Lock className="h-5 w-5 text-warning shrink-0" />
            <div>
              <p className="font-semibold">Publishing is locked until seller verification is approved</p>
              <p className="text-xs text-muted-foreground">
                You can save draft listings now and publish them as soon as your account is approved.
              </p>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link to="/seller/onboarding">Complete Onboarding</Link>
          </Button>
        </div>
      )}

      {/* Stat Cards */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'My Listings', value: listings.length, icon: Package },
            { label: 'Active Bids', value: bids.length, icon: Gavel },
            { label: 'Won Items', value: wonItems.length, icon: Trophy },
            { label: 'Watchlist', value: watchlist.length, icon: Heart },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label}>
                <CardContent className="pt-5 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
                    <p className="font-display text-3xl font-bold mt-1 tabular-nums">
                      <NumberFlow value={stat.value} />
                    </p>
                  </div>
                  <div className="h-10 w-10 rounded-2xl bg-primary/10 text-primary grid place-items-center">
                    <Icon className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {hasError && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="py-4 flex items-center justify-between gap-4">
            <p className="text-sm text-destructive font-medium">
              Some dashboard data failed to load.
            </p>
            <Button size="sm" variant="outline" onClick={refetchAll}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Chart */}
      {chartData.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bids per Listing</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                  <Tooltip />
                  <Bar dataKey="bids" fill="hsl(var(--primary))" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : (
        <Tabs defaultValue="listings">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="listings">My Listings ({listings.length})</TabsTrigger>
            <TabsTrigger value="bids">My Bids ({bids.length})</TabsTrigger>
            <TabsTrigger value="won">Won ({wonItems.length})</TabsTrigger>
            <TabsTrigger value="watchlist">Watchlist ({watchlist.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="listings" className="space-y-4">
            {listings.length === 0 ? (
              <EmptyState
                title="No listings yet"
                description="Create your first live auction in 4 quick steps."
                actionLabel="Sell an item"
                actionTo="/auctions/new"
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[200px] max-w-xs">
                    <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={listingQuery}
                      onChange={(e) => {
                        setListingQuery(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Filter my listings…"
                      className="pl-9 h-9"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Listing status">
                    {['all', 'live', 'draft', 'scheduled', 'ended'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        aria-pressed={listingStatus === st}
                        onClick={() => {
                          setListingStatus(st);
                          setPage(1);
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-medium border capitalize transition ${
                          listingStatus === st
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-card text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <Card>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Bids</TableHead>
                        <TableHead className="text-right">
                          <button
                            type="button"
                            onClick={() => setSortAsc((v) => !v)}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            Price <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedListings.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                            No listings match this filter.
                          </TableCell>
                        </TableRow>
                      ) : (
                        pagedListings.map((a) => (
                          <TableRow key={a._id}>
                            <TableCell className="font-medium">
                              <Link to={`/auctions/${a._id}`} className="hover:underline">
                                {a.title}
                              </Link>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Badge variant={a.status === 'live' ? 'success' : 'secondary'}>
                                  {a.status}
                                </Badge>
                                {a.status === 'draft' && can('listing:publish') && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-xs"
                                    disabled={publishingId === a._id}
                                    onClick={() => handlePublishDraft(a._id)}
                                  >
                                    {publishingId === a._id ? 'Publishing…' : 'Publish'}
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="tabular-nums">{a.bidCount}</TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              ${Number(a.currentPrice).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                  <div className="p-4 border-t border-border">
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                  </div>
                </Card>
              </>
            )}
          </TabsContent>

          <TabsContent value="bids">
            {bids.length === 0 ? (
              <EmptyState
                title="No bids placed yet"
                description="Explore live auctions and place your first bid."
                actionLabel="Browse auctions"
                actionTo="/"
              />
            ) : (
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Auction</TableHead>
                      <TableHead>Your Highest</TableHead>
                      <TableHead>Current Price</TableHead>
                      <TableHead className="text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bids.map((a) => (
                      <TableRow key={a._id}>
                        <TableCell className="font-medium">
                          <Link to={`/auctions/${a._id}`} className="hover:underline">
                            {a.title}
                          </Link>
                        </TableCell>
                        <TableCell className="tabular-nums">
                          ${Number(a.myHighestBid).toLocaleString()}
                        </TableCell>
                        <TableCell className="tabular-nums font-semibold">
                          ${Number(a.currentPrice).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Badge variant={a.isWinning ? 'success' : 'warning'}>
                            {a.isWinning ? 'Winning' : 'Outbid'}
                          </Badge>
                          {!a.isWinning && a.status === 'live' && (
                            <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                              <Link to={`/auctions/${a._id}`}>Re-bid</Link>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="won">
            {wonItems.length === 0 ? (
              <EmptyState
                title="No won auctions yet"
                description="Items you win with reserve met will appear here."
                actionLabel="Browse live auctions"
                actionTo="/"
              />
            ) : (
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Winning Price</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {wonItems.map((a) => (
                      <TableRow key={a._id}>
                        <TableCell className="font-medium">
                          <Link to={`/auctions/${a._id}`} className="hover:underline">
                            {a.title}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right font-bold text-success tabular-nums">
                          ${Number(a.currentPrice).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="watchlist">
            {watchlist.length === 0 ? (
              <EmptyState
                title="Watchlist is empty"
                description="Heart any auction to track it here."
                actionLabel="Explore auctions"
                actionTo="/"
              />
            ) : (
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Current Bid</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {watchlist.map((a) => (
                      <TableRow key={a._id}>
                        <TableCell className="font-medium">
                          <Link to={`/auctions/${a._id}`} className="hover:underline">
                            {a.title}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge variant={a.status === 'live' ? 'success' : 'secondary'}>
                            {a.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          ${Number(a.currentPrice).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Remove ${a.title} from watchlist`}
                            onClick={() => handleRemoveWatch(a._id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
