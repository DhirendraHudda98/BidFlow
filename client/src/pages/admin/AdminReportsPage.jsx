import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { adminReportsApi } from '@/api/adminReports';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminReportsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const status = searchParams.get('status') || 'open';
  const targetType = searchParams.get('targetType') || '';
  const page = Number(searchParams.get('page')) || 1;

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next, { replace: true });
  };

  const query = useQuery({
    queryKey: ['admin', 'reports', { status, targetType, page }],
    queryFn: () =>
      adminReportsApi.listReports({
        status,
        targetType: targetType || undefined,
        page,
        limit: 20,
      }),
  });

  const items = query.data?.items || [];
  const total = query.data?.total || 0;

  const handleClaim = async (id) => {
    try {
      await adminReportsApi.claimReport(id);
      queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] });
      toast.success('Report claimed for 30 minutes');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not claim report');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-primary" />
          Reports Queue
        </h1>
        <p className="text-sm text-muted-foreground">{total} matching reports</p>
      </div>

      <Card>
        <CardContent className="pt-4 flex flex-wrap gap-3">
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => updateParam('status', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="open">Open</option>
            <option value="in_review">In Review</option>
            <option value="actioned">Actioned</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All</option>
          </select>
          <select
            aria-label="Filter by target type"
            value={targetType}
            onChange={(e) => updateParam('targetType', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All targets</option>
            <option value="auction">Auction</option>
            <option value="user">User</option>
            <option value="bid">Bid</option>
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Prioritized Queue</CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reports in this view.</p>
          ) : (
            <div className="divide-y divide-border/60 text-sm">
              {items.map((r) => (
                <div key={r._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="capitalize">
                        {r.targetType}
                      </Badge>
                      <Badge variant="secondary" className="capitalize">
                        {r.reason.replace('_', ' ')}
                      </Badge>
                      <Badge>Priority {r.priority}</Badge>
                      {r.reporterIds?.length > 1 && (
                        <Badge variant="destructive">{r.reporterIds.length} reports</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Opened {formatDistanceToNow(new Date(r.createdAt), { addSuffix: true })}
                      {r.assignedTo ? ` · Claimed by ${r.assignedTo.name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {['open', 'in_review'].includes(r.status) && (
                      <Button size="sm" variant="outline" onClick={() => handleClaim(r._id)}>
                        Claim
                      </Button>
                    )}
                    <Button asChild size="sm">
                      <Link to={`/admin/reports/${r._id}`}>Review</Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
