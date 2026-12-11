import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, AlertCircle, CheckCircle2, Play, Wrench } from 'lucide-react';
import { adminSystemApi } from '@/api/adminSystem';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function AdminSystemPage() {
  const [consistency, setConsistency] = useState(null);
  const [checking, setChecking] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['admin', 'system', 'health'],
    queryFn: adminSystemApi.getHealth,
    refetchInterval: 15_000,
  });

  const h = healthQuery.data;

  const handleRunChecks = async () => {
    setChecking(true);
    try {
      const res = await adminSystemApi.runConsistency();
      setConsistency(res);
      toast.success('Consistency check complete');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Check failed');
    } finally {
      setChecking(false);
    }
  };

  const handleFix = async (type, targetId) => {
    const pwd = window.prompt('Confirm password to apply fix:');
    if (!pwd) return;
    try {
      await adminSystemApi.fixConsistency({
        type,
        targetId,
        reason: `Admin consistency fix (${type})`,
        currentPassword: pwd,
      });
      toast.success('Finding fixed');
      handleRunChecks();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Fix failed');
    }
  };

  const handleQueueAction = async (action) => {
    const pwd = window.prompt(`Confirm password to ${action} queue:`);
    if (!pwd) return;
    try {
      await adminSystemApi.controlQueue(action, { currentPassword: pwd });
      healthQuery.refetch();
      toast.success(`Queue ${action} executed`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Queue action failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          System Health & Consistency
        </h1>
        <p className="text-sm text-muted-foreground">
          Live infrastructure metrics, BullMQ queue controls, and data consistency checks.
        </p>
      </div>

      {/* Health Cards */}
      {h?.aiCircuit?.open && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive flex items-center justify-between">
          <span>
            AI Provider Circuit Breaker is OPEN ({h.aiCircuit.consecutiveFailures} consecutive failures).
          </span>
          <Link to="/admin/ai" className="underline font-medium text-xs">
            Inspect AI Health
          </Link>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">MongoDB</p>
            <p className="font-display font-bold text-lg capitalize mt-1">
              {h?.mongoState || '...'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Redis / BullMQ</p>
            <p className="font-display font-bold text-lg mt-1">
              {h?.redisConfigured ? 'Connected' : 'In-Memory'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Connected Sockets</p>
            <p className="font-display font-bold text-lg tabular-nums mt-1">
              {h?.connectedSockets ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Memory / Uptime</p>
            <p className="font-display font-bold text-lg tabular-nums mt-1">
              {h?.memoryMb ?? 0} MB · {h?.uptimeSeconds ?? 0}s
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Queue Controls */}
      {h?.queue && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Auction Lifecycle Queue</CardTitle>
              <CardDescription>
                {h.queue.isPaused ? 'Queue is paused' : 'Queue is active'}
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => handleQueueAction('retry_failed')}>
                Retry Failed
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleQueueAction(h.queue.isPaused ? 'resume' : 'pause')}
              >
                {h.queue.isPaused ? 'Resume' : 'Pause'}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3 text-sm">
            {Object.entries(h.queue.counts || {}).map(([k, v]) => (
              <Badge key={k} variant={k === 'failed' && v > 0 ? 'destructive' : 'secondary'}>
                {k}: {v}
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Consistency Checks */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Wrench className="h-4 w-4 text-primary" />
              Data Consistency Checks
            </CardTitle>
            <CardDescription>Report-only scan; fixes require explicit confirmation.</CardDescription>
          </div>
          <Button size="sm" onClick={handleRunChecks} disabled={checking}>
            <Play className="h-3.5 w-3.5 mr-1.5" />
            Run Scan
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {!consistency ? (
            <p className="text-muted-foreground">Click &quot;Run Scan&quot; to check for overdue auctions or mismatches.</p>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="font-medium">
                  Overdue Live Auctions: {consistency.findings.overdueLiveAuctions.length}
                </p>
                {consistency.findings.overdueLiveAuctions.map((a) => (
                  <div key={a._id} className="flex items-center justify-between py-1.5 text-xs">
                    <span>{a.title}</span>
                    <Button size="sm" variant="outline" onClick={() => handleFix('overdue_live', a._id)}>
                      Close Now
                    </Button>
                  </div>
                ))}
              </div>
              <div>
                <p className="font-medium">
                  Price Mismatches: {consistency.findings.priceMismatchAuctions.length}
                </p>
                {consistency.findings.priceMismatchAuctions.map((a) => (
                  <div key={a._id} className="flex items-center justify-between py-1.5 text-xs">
                    <span>{a.title}</span>
                    <Button size="sm" variant="outline" onClick={() => handleFix('price_mismatch', a._id)}>
                      Sync Price
                    </Button>
                  </div>
                ))}
              </div>
              <p className="font-medium flex items-center gap-1.5">
                {consistency.findings.approvedSellersMissingApplication.length === 0 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-500" />
                )}
                Approved Sellers Missing Application:{' '}
                {consistency.findings.approvedSellersMissingApplication.length}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent 5xx Error Events */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Error Events</CardTitle>
          <CardDescription>Grouped unhandled 5xx errors (30-day retention).</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {!h?.recentErrors?.length ? (
            <p className="text-muted-foreground">No unhandled 5xx errors recorded.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {h.recentErrors.map((err) => (
                <div key={err._id} className="py-2 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-destructive">{err.message}</p>
                    <p className="text-xs text-muted-foreground font-mono">
                      {err.route} · Req: {err.requestId || 'N/A'}
                    </p>
                  </div>
                  <Badge variant="secondary">{err.count}x</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
