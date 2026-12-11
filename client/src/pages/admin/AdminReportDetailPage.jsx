import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, EyeOff, ShieldAlert, XCircle } from 'lucide-react';
import { adminReportsApi } from '@/api/adminReports';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminReportDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'report', id],
    queryFn: () => adminReportsApi.getReport(id),
  });

  const report = detailQuery.data?.report;
  const target = detailQuery.data?.target;
  const reporterStats = detailQuery.data?.reporterStats;

  const handleResolve = async (action) => {
    if (reason.trim().length < 3) {
      toast.error('Please enter a resolution reason (at least 3 characters)');
      return;
    }
    setBusy(true);
    try {
      await adminReportsApi.resolveReport(id, { action, reason: reason.trim() });
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'report', id] });
      toast.success(`Report resolved (${action})`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to resolve report');
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading report...</p>;
  }
  if (!report) {
    return <p className="text-sm text-destructive">Report not found.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/admin/reports"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Reports
        </Link>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <h1 className="font-display text-2xl font-bold capitalize">
            {report.targetType} Report: {report.reason.replace('_', ' ')}
          </h1>
          <Badge variant="outline" className="capitalize">{report.status}</Badge>
          {reporterStats?.lowReliability && (
            <Badge variant="destructive">Low Reporter Reliability</Badge>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Report Details</CardTitle>
              <CardDescription>
                {report.reporterIds?.length || 1} unique reporter(s) · Priority {report.priority}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm space-y-3">
              <p className="whitespace-pre-wrap">
                {report.description || 'No additional description provided.'}
              </p>
              {reporterStats && (
                <p className="text-xs text-muted-foreground">
                  Lead reporter history: {reporterStats.dismissedCount}/{reporterStats.totalResolved}{' '}
                  prior reports dismissed.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Target Snapshot</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {!target ? (
                <p className="text-muted-foreground">Target no longer exists.</p>
              ) : report.targetType === 'auction' ? (
                <div className="space-y-2">
                  <p className="font-semibold">{target.title}</p>
                  <p className="text-xs text-muted-foreground">
                    Status: {target.status} · Moderation: {target.moderationStatus} · Price: $
                    {target.currentPrice}
                  </p>
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/admin/auctions/${target._id}`}>Open Auction in Admin</Link>
                  </Button>
                </div>
              ) : (
                <pre className="text-xs bg-muted/50 rounded-xl p-3 overflow-x-auto">
                  {JSON.stringify(target, null, 2)}
                </pre>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Resolution</CardTitle>
            <CardDescription>Notifies reporter(s) with a generic outcome message.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {['actioned', 'dismissed'].includes(report.status) ? (
              <div className="space-y-1">
                <p className="font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Resolved: {report.resolution?.action}
                </p>
                <p className="text-xs text-muted-foreground">{report.resolution?.note}</p>
              </div>
            ) : (
              <>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Resolution reason..."
                />
                <div className="space-y-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleResolve('dismiss')}
                    className="w-full"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1.5" />
                    Dismiss Report
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleResolve('warn_seller')}
                    className="w-full"
                  >
                    <ShieldAlert className="h-3.5 w-3.5 mr-1.5" />
                    Warn User / Seller
                  </Button>
                  {report.targetType !== 'user' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => handleResolve('hide_listing')}
                      className="w-full"
                    >
                      <EyeOff className="h-3.5 w-3.5 mr-1.5" />
                      Hide Listing
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => handleResolve('suspend_seller')}
                    className="w-full"
                  >
                    Suspend Seller (7d)
                  </Button>
                  {can('user:ban') && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => handleResolve('ban_user')}
                      className="w-full"
                    >
                      Ban User
                    </Button>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
