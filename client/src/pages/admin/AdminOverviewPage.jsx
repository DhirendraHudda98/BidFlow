import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  Clock,
  Download,
  Gavel,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wifi,
} from 'lucide-react';
import { adminFoundationApi } from '@/api/adminFoundation';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const QUEUE_META = {
  sellerApplications: { label: 'Seller Applications', icon: UserCheck, severity: 'warn' },
  reports: { label: 'Open Reports', icon: AlertTriangle, severity: 'high' },
  riskFlags: { label: 'Unreviewed Risk Flags', icon: ShieldCheck, severity: 'high' },
  approvals: { label: 'Pending 4-Eyes Approvals', icon: Clock, severity: 'warn' },
  failedJobs: { label: 'Failed Queue Jobs', icon: Activity, severity: 'high' },
};

function deltaLabel(current, prev) {
  if (prev === null || prev === undefined) return null;
  if (prev === 0) return current > 0 ? '+100%' : '0%';
  const pct = (((current - prev) / prev) * 100).toFixed(0);
  return `${Number(pct) >= 0 ? '+' : ''}${pct}%`;
}

function downloadCsv(filename, headers, rows) {
  const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AdminOverviewPage() {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [range, setRange] = useState('30d');
  const [compare, setCompare] = useState(false);
  const [actionFilter, setActionFilter] = useState('');
  const [rebuilding, setRebuilding] = useState(false);

  const overviewQuery = useQuery({
    queryKey: ['admin', 'overview', actionFilter],
    queryFn: () => adminFoundationApi.getOverview(actionFilter || undefined),
    refetchInterval: 30_000,
  });

  const trendsQuery = useQuery({
    queryKey: ['admin', 'trends', range, compare],
    queryFn: () => adminFoundationApi.getTrends(range, compare),
  });

  // Keyboard shortcuts: 1/2/3 for trend range, R to refresh overview
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey) {
        return;
      }
      if (e.key === '1') setRange('7d');
      else if (e.key === '2') setRange('30d');
      else if (e.key === '3') setRange('90d');
      else if (e.key.toLowerCase() === 'r') {
        overviewQuery.refetch();
        trendsQuery.refetch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overviewQuery, trendsQuery]);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      await adminFoundationApi.rebuildStats(range === '7d' ? 7 : range === '90d' ? 90 : 30);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'trends'] });
      toast.success('Daily stats rebuilt');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to rebuild stats');
    } finally {
      setRebuilding(false);
    }
  };

  const overview = overviewQuery.data;
  const trends = trendsQuery.data;
  const queueEntries = Object.entries(overview?.needsAttention || {});

  return (
    <div className="space-y-6">
      {/* 1. Work Queues First */}
      <section aria-labelledby="needs-attention-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 id="needs-attention-heading" className="font-display text-2xl font-bold tracking-tight">
              Needs Attention
            </h1>
            <p className="text-sm text-muted-foreground">
              Items waiting for human review right now.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {overview?.generatedAt && (
              <span className="text-xs text-muted-foreground">
                Updated {formatDistanceToNow(new Date(overview.generatedAt), { addSuffix: true })}
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                overviewQuery.refetch();
                trendsQuery.refetch();
              }}
              disabled={overviewQuery.isFetching}
              aria-label="Refresh dashboard (R)"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${overviewQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {overviewQuery.isLoading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
        ) : overviewQuery.isError ? (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent className="py-5 flex items-center justify-between gap-4">
              <p className="text-sm text-destructive font-medium">
                Failed to load moderation queues and live stats.
              </p>
              <Button size="sm" variant="outline" onClick={() => overviewQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {queueEntries.map(([key, item]) => {
              const meta = QUEUE_META[key] || { label: key, icon: Activity, severity: 'warn' };
              const Icon = meta.icon;
              const hasItems = (item.count || 0) > 0;
              const cardTone = !hasItems
                ? 'opacity-80 group-hover:opacity-100 group-hover:border-primary/50'
                : meta.severity === 'high'
                  ? 'border-destructive/50 bg-destructive/5 group-hover:border-destructive'
                  : 'border-amber-500/50 bg-amber-500/5 group-hover:border-amber-500';
              return (
                <Link key={key} to={item.to} className="block group">
                  <Card className={`h-full transition-colors ${cardTone}`}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardDescription className="font-medium text-foreground">
                          {meta.label}
                        </CardDescription>
                        <Icon
                          className={`h-4 w-4 ${
                            hasItems && meta.severity === 'high'
                              ? 'text-destructive'
                              : hasItems
                                ? 'text-amber-500'
                                : 'text-muted-foreground group-hover:text-primary'
                          }`}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-3xl font-display tabular-nums">
                          {item.count}
                        </CardTitle>
                        {hasItems && (
                          <Badge
                            variant={meta.severity === 'high' ? 'destructive' : 'secondary'}
                            className="text-[10px] uppercase"
                          >
                            {meta.severity === 'high' ? 'Action' : 'Pending'}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="text-xs text-muted-foreground">
                      {item.oldestAt
                        ? `Oldest: ${formatDistanceToNow(new Date(item.oldestAt), { addSuffix: true })}`
                        : 'Queue clear'}
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Live Now */}
      <section aria-label="Live platform activity" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Live Auctions',
            value: overview?.liveNow?.liveAuctions ?? 0,
            icon: Gavel,
          },
          {
            label: 'Bids (Last 5m)',
            value: overview?.liveNow?.bidsLast5Min ?? 0,
            icon: TrendingUp,
          },
          {
            label: 'Connected Sockets',
            value: overview?.liveNow?.connectedSockets ?? 0,
            icon: Wifi,
          },
          {
            label: 'Ending Within 1h',
            value: overview?.liveNow?.endingWithin1Hour ?? 0,
            icon: Clock,
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardContent className="pt-5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="text-2xl font-display font-bold tabular-nums mt-1">{stat.value}</p>
                </div>
                <Icon className="h-5 w-5 text-primary/70" />
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* 3. Trends */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Platform Trends</h2>
          <div className="flex flex-wrap items-center gap-2">
            {['7d', '30d', '90d'].map((r) => (
              <Button
                key={r}
                type="button"
                size="sm"
                variant={range === r ? 'default' : 'outline'}
                onClick={() => setRange(r)}
              >
                {r}
              </Button>
            ))}
            <label className="flex items-center gap-1.5 text-xs px-2 cursor-pointer">
              <input
                type="checkbox"
                checked={compare}
                onChange={(e) => setCompare(e.target.checked)}
                className="accent-primary"
              />
              Compare previous
            </label>
            {trends?.series?.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsv(
                    `bidflow-trends-${range}.csv`,
                    ['Date', 'GMV', 'Auctions Created', 'Auctions Sold'],
                    trends.series.map((s) => [s.date, s.gmv, s.auctionsCreated, s.auctionsSold])
                  )
                }
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
            )}
            {can('system:control') && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={rebuilding}
                onClick={handleRebuild}
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${rebuilding ? 'animate-spin' : ''}`} />
                Rebuild Stats
              </Button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        {trendsQuery.isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-20 rounded-2xl" />
            ))}
          </div>
        ) : trendsQuery.isError ? (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent className="py-5 flex items-center justify-between gap-4">
              <p className="text-sm text-destructive font-medium">
                Unable to load platform trend analytics.
              </p>
              <Button size="sm" variant="outline" onClick={() => trendsQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : trends?.totals ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
            {[
              {
                label: 'GMV',
                val: `$${trends.totals.gmv.toLocaleString()}`,
                delta: deltaLabel(trends.totals.gmv, trends.previousTotals?.gmv),
              },
              {
                label: 'Fee Estimate',
                val: `$${trends.totals.platformFeeEstimate.toLocaleString()}`,
                delta: deltaLabel(
                  trends.totals.platformFeeEstimate,
                  trends.previousTotals?.platformFeeEstimate
                ),
              },
              {
                label: 'Sell-Through',
                val: `${(trends.totals.sellThroughRate * 100).toFixed(1)}%`,
                delta: null,
              },
              {
                label: 'New Users',
                val: trends.totals.newUsers,
                delta: deltaLabel(trends.totals.newUsers, trends.previousTotals?.newUsers),
              },
              {
                label: 'Total Bids',
                val: trends.totals.totalBids,
                delta: deltaLabel(trends.totals.totalBids, trends.previousTotals?.totalBids),
              },
            ].map((k) => (
              <Card key={k.label}>
                <CardContent className="pt-4">
                  <p className="text-xs text-muted-foreground">{k.label}</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display font-bold text-lg tabular-nums">{k.val}</span>
                    {k.delta && (
                      <Badge variant="secondary" className="text-[10px]">
                        {k.delta}
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}

        <div className="grid lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Gross Merchandise Value (GMV)</CardTitle>
              <CardDescription>Daily winning totals for sold auctions</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              {trendsQuery.isLoading ? (
                <Skeleton className="h-full w-full rounded-xl" />
              ) : !trends?.series?.length ? (
                <div className="h-full grid place-items-center text-sm text-muted-foreground">
                  No GMV data recorded in this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trends.series}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      dataKey="gmv"
                      stroke="hsl(var(--primary))"
                      fill="hsl(var(--primary))"
                      fillOpacity={0.18}
                      name="GMV ($)"
                    />
                    {compare && (
                      <Area
                        type="monotone"
                        dataKey="previousGmv"
                        stroke="hsl(var(--muted-foreground))"
                        strokeDasharray="4 4"
                        fill="none"
                        name="Previous ($)"
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Auctions Created vs Sold</CardTitle>
              <CardDescription>Daily listing volume and conversions</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              {trendsQuery.isLoading ? (
                <Skeleton className="h-full w-full rounded-xl" />
              ) : !trends?.series?.length ? (
                <div className="h-full grid place-items-center text-sm text-muted-foreground">
                  No auction volume recorded in this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trends.series}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="auctionsCreated" fill="hsl(var(--primary))" name="Created" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="auctionsSold" fill="#10b981" name="Sold" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 4. Recent Activity */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Recent Audit Activity</CardTitle>
            <CardDescription>Latest recorded moderation and platform events</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {overview?.recentActivity?.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsv(
                    'bidflow-recent-audit.csv',
                    ['Timestamp', 'Actor', 'Action', 'Reason'],
                    overview.recentActivity.map((log) => [
                      log.createdAt,
                      log.actorId?.name || 'System',
                      log.action,
                      log.reason || '',
                    ])
                  )
                }
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
            )}
            <select
              aria-label="Filter recent activity"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs"
            >
              <option value="">All actions</option>
              <option value="seller.approved">Seller approved</option>
              <option value="seller.rejected">Seller rejected</option>
              <option value="user.banned">User banned</option>
              <option value="platform.settings_updated">Platform settings updated</option>
            </select>
          </div>
        </CardHeader>
        <CardContent>
          {!overview?.recentActivity?.length ? (
            <p className="text-sm text-muted-foreground">No recent activity matching this filter.</p>
          ) : (
            <div className="divide-y divide-border/60 text-sm">
              {overview.recentActivity.map((log) => (
                <div key={log._id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-medium">{log.actorId?.name || 'System'}</span>{' '}
                    <span className="text-muted-foreground">performed</span>{' '}
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {log.action}
                    </Badge>
                    {log.reason && (
                      <p className="text-xs text-muted-foreground mt-0.5">Reason: {log.reason}</p>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatDistanceToNow(new Date(log.createdAt), { addSuffix: true })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
