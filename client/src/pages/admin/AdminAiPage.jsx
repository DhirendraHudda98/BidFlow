import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Power, Save, Sparkles } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { aiApi } from '@/api/ai';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function AdminAiPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canConfigure = can('ai:configure');

  const [statusFilter, setStatusFilter] = useState('');
  const [form, setForm] = useState(null);
  const [killReason, setKillReason] = useState('');
  const [saving, setSaving] = useState(false);

  const usageQuery = useQuery({
    queryKey: ['admin', 'ai', 'usage'],
    queryFn: () => aiApi.getAdminUsage(30),
  });

  const jobsQuery = useQuery({
    queryKey: ['admin', 'ai', 'jobs', statusFilter],
    queryFn: () => aiApi.listAdminJobs({ status: statusFilter || undefined, limit: 20 }),
  });

  const usage = usageQuery.data?.usage;
  const jobs = jobsQuery.data?.jobs || [];

  useEffect(() => {
    if (usage?.settings && !form) {
      setForm({
        dailyQuotaApproved: usage.settings.dailyQuotaApproved ?? 20,
        dailyQuotaUnverified: usage.settings.dailyQuotaUnverified ?? 5,
        monthlyBudgetMicros: usage.settings.monthlyBudgetMicros ?? 50_000_000,
        requireStaffReviewForHighRiskBrands: Boolean(usage.settings.requireStaffReviewForHighRiskBrands),
        showAiBadgeToBuyers: Boolean(usage.settings.showAiBadgeToBuyers),
      });
    }
  }, [usage, form]);

  const handleKillSwitch = async () => {
    if (!usage) return;
    const nextEnabled = !usage.settings?.enabled;
    setSaving(true);
    try {
      await aiApi.toggleKillSwitch({
        enabled: nextEnabled,
        reason: nextEnabled ? 'Re-enabled by admin' : killReason.trim() || 'Emergency kill switch',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'ai'] });
      toast.success(nextEnabled ? 'AI assistant enabled' : 'AI assistant disabled');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to toggle kill switch');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      await aiApi.updateAdminSettings({
        dailyQuotaApproved: Number(form.dailyQuotaApproved),
        dailyQuotaUnverified: Number(form.dailyQuotaUnverified),
        monthlyBudgetMicros: Number(form.monthlyBudgetMicros),
        requireStaffReviewForHighRiskBrands: Boolean(form.requireStaffReviewForHighRiskBrands),
        showAiBadgeToBuyers: Boolean(form.showAiBadgeToBuyers),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'ai'] });
      toast.success('AI settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to save AI settings');
    } finally {
      setSaving(false);
    }
  };

  if (usageQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading AI usage & settings...</p>;
  }

  const budgetUsd = ((usage?.settings?.monthlyBudgetMicros || 0) / 1_000_000).toFixed(2);
  const monthCostUsd = ((usage?.monthCostMicros || 0) / 1_000_000).toFixed(4);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" />
            AI Listing Assistant
          </h1>
          <p className="text-sm text-muted-foreground">
            Usage telemetry, budget guardrails, kill switch, and job inspection
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={usage?.settings?.enabled ? 'default' : 'destructive'}>
            {usage?.settings?.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
          {usage?.circuit?.open && (
            <Badge variant="destructive" className="gap-1">
              <AlertTriangle className="h-3 w-3" />
              Circuit Breaker Open
            </Badge>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>30d Volume</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{usage?.total ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {usage?.succeeded ?? 0} succeeded · {usage?.cacheHits ?? 0} cache hits
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Failure Rate</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {((usage?.failureRate || 0) * 100).toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {usage?.failed ?? 0} failed · {usage?.blocked ?? 0} blocked
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>p95 Latency</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{usage?.p95LatencyMs ?? 0} ms</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Last 30 days</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monthly Spend</CardDescription>
            <CardTitle className="text-2xl tabular-nums">${monthCostUsd}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Cap: ${budgetUsd} / month
          </CardContent>
        </Card>
      </div>

      {/* Daily volume chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily AI Job Volume</CardTitle>
        </CardHeader>
        <CardContent>
          {usage?.byDay?.length ? (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={usage.byDay}>
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={32} />
                  <Tooltip />
                  <Bar dataKey="succeeded" stackId="a" fill="hsl(var(--primary))" />
                  <Bar dataKey="failed" stackId="a" fill="hsl(var(--destructive))" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No AI jobs recorded in the last 30 days.</p>
          )}
        </CardContent>
      </Card>

      {canConfigure && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Emergency Kill Switch</CardTitle>
              <CardDescription>
                Immediately disable or re-enable AI-assisted listing analysis across the platform.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                placeholder="Reason (optional)"
                value={killReason}
                onChange={(e) => setKillReason(e.target.value)}
              />
              <Button
                type="button"
                variant={usage?.settings?.enabled ? 'destructive' : 'default'}
                disabled={saving}
                onClick={handleKillSwitch}
                className="gap-2"
              >
                <Power className="h-4 w-4" />
                {usage?.settings?.enabled ? 'Disable AI Assistant' : 'Re-enable AI Assistant'}
              </Button>
            </CardContent>
          </Card>

          {form && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Quotas, Budget & Moderation Rules</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveSettings} className="space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <Label htmlFor="dailyQuotaApproved" className="text-xs">
                        Approved Daily Quota
                      </Label>
                      <Input
                        id="dailyQuotaApproved"
                        type="number"
                        value={form.dailyQuotaApproved}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, dailyQuotaApproved: e.target.value }))
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="dailyQuotaUnverified" className="text-xs">
                        Unverified Daily Quota
                      </Label>
                      <Input
                        id="dailyQuotaUnverified"
                        type="number"
                        value={form.dailyQuotaUnverified}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, dailyQuotaUnverified: e.target.value }))
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="monthlyBudgetMicros" className="text-xs">
                        Monthly Cap (micros)
                      </Label>
                      <Input
                        id="monthlyBudgetMicros"
                        type="number"
                        value={form.monthlyBudgetMicros}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, monthlyBudgetMicros: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.requireStaffReviewForHighRiskBrands}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          requireStaffReviewForHighRiskBrands: e.target.checked,
                        }))
                      }
                    />
                    Require staff review before publishing high-risk brands
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.showAiBadgeToBuyers}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, showAiBadgeToBuyers: e.target.checked }))
                      }
                    />
                    Show AI-assisted disclosure badge to buyers
                  </label>
                  <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
                    <Save className="h-3.5 w-3.5" />
                    Save AI Settings
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Recent Jobs */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Recent AI Jobs</CardTitle>
            <CardDescription>Latest listing analysis requests</CardDescription>
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            aria-label="Filter jobs by status"
          >
            <option value="">All statuses</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="blocked">Blocked</option>
            <option value="queued">Queued</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Provider / Model</th>
                  <th className="py-2 pr-3">Latency</th>
                  <th className="py-2 pr-3">Cache</th>
                  <th className="py-2">Created</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j._id} className="border-b last:border-0">
                    <td className="py-2 pr-3">{j.userId?.email || j.userId?._id || '—'}</td>
                    <td className="py-2 pr-3">
                      <Badge
                        variant={
                          j.status === 'failed' || j.status === 'blocked'
                            ? 'destructive'
                            : 'secondary'
                        }
                      >
                        {j.status}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 font-mono">
                      {j.provider || '—'} / {j.model || '—'}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{j.latencyMs ?? 0} ms</td>
                    <td className="py-2 pr-3">{j.cacheHit ? 'Hit' : 'Miss'}</td>
                    <td className="py-2 text-muted-foreground">
                      {new Date(j.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {jobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-muted-foreground">
                      No AI jobs match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
