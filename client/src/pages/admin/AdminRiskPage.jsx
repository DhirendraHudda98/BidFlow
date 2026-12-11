import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { FlaskConical, Settings2, ShieldAlert } from 'lucide-react';
import { adminRiskApi } from '@/api/adminRisk';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminRiskPage() {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showConfig, setShowConfig] = useState(false);
  const [backtestResult, setBacktestResult] = useState(null);
  const [thresholdHighVal, setThresholdHighVal] = useState('');
  const [reauthPwd, setReauthPwd] = useState('');

  const status = searchParams.get('status') || 'open';
  const severity = searchParams.get('severity') || '';

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const flagsQuery = useQuery({
    queryKey: ['admin', 'risk', { status, severity }],
    queryFn: () =>
      adminRiskApi.listFlags({
        status,
        severity: severity || undefined,
      }),
  });

  const rulesQuery = useQuery({
    queryKey: ['admin', 'risk', 'rules'],
    queryFn: adminRiskApi.getRules,
    enabled: showConfig && can('fraud:configure'),
  });

  const handleBacktest = async () => {
    try {
      const payload = thresholdHighVal
        ? { newAccountHighValueAmount: Number(thresholdHighVal) }
        : {};
      const res = await adminRiskApi.backtestRules(payload);
      setBacktestResult(res);
      toast.success(`Backtest scanned ${res.sampleSize} bid pairs (0 flags created)`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Backtest failed');
    }
  };

  const handleToggleRule = async (ruleKey, nextVal) => {
    try {
      await adminRiskApi.updateRules({
        enabled: { [ruleKey]: nextVal },
        ...(reauthPwd ? { currentPassword: reauthPwd } : {}),
      });
      queryClient.invalidateQueries({ queryKey: ['admin', 'risk', 'rules'] });
      toast.success(`Rule ${ruleKey} ${nextVal ? 'enabled' : 'disabled'}`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Re-auth or valid config required');
    }
  };

  const items = flagsQuery.data?.items || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            Fraud & Risk Flags
          </h1>
          <p className="text-sm text-muted-foreground">
            Asynchronous rule-based risk signals (never on the atomic bid path).
          </p>
        </div>
        {can('fraud:configure') && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowConfig((s) => !s)}
          >
            <Settings2 className="h-4 w-4 mr-1.5" />
            {showConfig ? 'Hide Rules & Backtest' : 'Configure Rules & Backtest'}
          </Button>
        )}
      </div>

      {showConfig && can('fraud:configure') && (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="text-base">Risk Rules & 30-Day Dry-Run Backtest</CardTitle>
            <CardDescription>
              Toggle rules, inspect false-positive rates, or simulate changes without creating flags.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(rulesQuery.data?.rules?.enabled || {}).map(([ruleKey, isOn]) => {
                const fp = rulesQuery.data?.falsePositiveRates?.[ruleKey];
                return (
                  <label
                    key={ruleKey}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/70 p-3 cursor-pointer"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold">{ruleKey}</p>
                      {fp && (
                        <p className="text-[11px] text-muted-foreground">
                          FP rate: {(fp.falsePositiveRate * 100).toFixed(0)}% ({fp.reviewed} reviewed)
                        </p>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(isOn)}
                      onChange={(e) => handleToggleRule(ruleKey, e.target.checked)}
                      className="accent-primary"
                    />
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
              <Input
                type="password"
                value={reauthPwd}
                onChange={(e) => setReauthPwd(e.target.value)}
                placeholder="Password (for rule changes)"
                className="max-w-xs"
              />
              <Input
                type="number"
                value={thresholdHighVal}
                onChange={(e) => setThresholdHighVal(e.target.value)}
                placeholder="Test high-value $ threshold"
                className="max-w-xs"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleBacktest}>
                <FlaskConical className="h-4 w-4 mr-1.5" />
                Run 30d Backtest
              </Button>
            </div>

            {backtestResult && (
              <div className="rounded-xl bg-muted/50 p-3 text-xs">
                <p className="font-semibold">
                  Backtest result: {backtestResult.totalSimulated} simulated flag(s) across{' '}
                  {backtestResult.sampleSize} recent bid pairs
                </p>
                <pre className="mt-1 font-mono">
                  {JSON.stringify(backtestResult.simulatedCountsByRule, null, 2)}
                </pre>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-4 flex flex-wrap gap-3">
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => updateParam('status', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="open">Open</option>
            <option value="confirmed">Confirmed</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All</option>
          </select>
          <select
            aria-label="Filter by severity"
            value={severity}
            onChange={(e) => updateParam('severity', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All severities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Flags ({flagsQuery.data?.total || 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No risk flags matching this filter.</p>
          ) : (
            <div className="divide-y divide-border/60 text-sm">
              {items.map((f) => (
                <div key={f._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          f.severity === 'high'
                            ? 'destructive'
                            : f.severity === 'medium'
                            ? 'default'
                            : 'secondary'
                        }
                        className="uppercase text-[10px]"
                      >
                        {f.severity}
                      </Badge>
                      <span className="font-mono font-semibold text-xs">{f.ruleType}</span>
                      <Badge variant="outline">Score {f.score}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      User: {f.userId?.name || 'N/A'} · Auction: {f.auctionId?.title || 'N/A'} ·{' '}
                      {formatDistanceToNow(new Date(f.createdAt), { addSuffix: true })}
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link to={`/admin/risk/${f._id}`}>Inspect</Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
