import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Layers, Power, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { automationApi } from '@/api/automation';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminAutomationPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canConfigure = can('automation:configure');

  const [selected, setSelected] = useState([]);
  const [reason, setReason] = useState('');
  const [killReason, setKillReason] = useState('');
  const [busy, setBusy] = useState(false);

  const analyticsQuery = useQuery({
    queryKey: ['admin', 'automation', 'analytics'],
    queryFn: automationApi.getAnalytics,
  });

  const heldQuery = useQuery({
    queryKey: ['admin', 'automation', 'held'],
    queryFn: () => automationApi.listHeld({ limit: 50 }),
  });

  const analytics = analyticsQuery.data;
  const heldAuctions = heldQuery.data?.auctions || [];

  const toggleSelect = (id) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleDecide = async (decision) => {
    if (selected.length === 0) {
      toast.error('Select at least one listing');
      return;
    }
    if (reason.trim().length < 3) {
      toast.error('Enter a review reason (at least 3 characters)');
      return;
    }
    setBusy(true);
    try {
      const res = await automationApi.decideHeld({
        auctionIds: selected,
        decision,
        reason: reason.trim(),
      });
      setSelected([]);
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'automation'] });
      toast.success(`${res.count} listing(s) ${decision === 'approve' ? 'approved' : 'rejected'}`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Decision failed');
    } finally {
      setBusy(false);
    }
  };

  const handleKillSwitch = async () => {
    const nextKill = !analytics?.automation?.killSwitch;
    setBusy(true);
    try {
      await automationApi.toggleKillSwitch({
        killSwitch: nextKill,
        reason: nextKill ? killReason.trim() || 'Emergency stop' : 'Cleared by admin',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'automation'] });
      toast.success(nextKill ? 'Automation kill switch activated' : 'Automation resumed');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to toggle kill switch');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Layers className="h-6 w-6 text-primary" />
            Automation &amp; Held Queue
          </h1>
          <p className="text-sm text-muted-foreground">
            Review held automated listings, manage seller tiers, and control the global kill switch
          </p>
        </div>
        <Badge variant={analytics?.automation?.killSwitch ? 'destructive' : 'default'}>
          {analytics?.automation?.killSwitch ? 'Kill Switch ON' : 'Automation Active'}
        </Badge>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Held for Review</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{analytics?.heldCount ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Import Batches</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{analytics?.totalBatches ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        {canConfigure && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Emergency Kill Switch</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Input
                placeholder="Reason (optional)"
                value={killReason}
                onChange={(e) => setKillReason(e.target.value)}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant={analytics?.automation?.killSwitch ? 'default' : 'destructive'}
                disabled={busy}
                onClick={handleKillSwitch}
                className="gap-1.5"
              >
                <Power className="h-3.5 w-3.5" />
                {analytics?.automation?.killSwitch ? 'Resume Automation' : 'Activate Kill Switch'}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Held Automation Listings</CardTitle>
          <CardDescription>
            Listings held due to Tier 1 review policy, high-risk brands, or risk anomalies
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="Review reason (min 3 chars)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="max-w-xs h-9 text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={busy || selected.length === 0}
              onClick={() => handleDecide('approve')}
              className="gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve ({selected.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy || selected.length === 0}
              onClick={() => handleDecide('reject')}
              className="gap-1.5"
            >
              <XCircle className="h-3.5 w-3.5" />
              Reject ({selected.length})
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-2">
                    <input
                      type="checkbox"
                      aria-label="Select all held listings"
                      checked={heldAuctions.length > 0 && selected.length === heldAuctions.length}
                      onChange={(e) =>
                        setSelected(e.target.checked ? heldAuctions.map((a) => a._id) : [])
                      }
                    />
                  </th>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Start Price</th>
                  <th className="py-2">Source</th>
                </tr>
              </thead>
              <tbody>
                {heldAuctions.map((a) => (
                  <tr key={a._id} className="border-b last:border-0">
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${a.title}`}
                        checked={selected.includes(a._id)}
                        onChange={() => toggleSelect(a._id)}
                      />
                    </td>
                    <td className="py-2 pr-3 font-medium">{a.title}</td>
                    <td className="py-2 pr-3">
                      {a.sellerId?.email || '—'} (Tier {a.sellerId?.automationTier ?? 0})
                    </td>
                    <td className="py-2 pr-3">{a.category}</td>
                    <td className="py-2 pr-3 tabular-nums">${a.startPrice}</td>
                    <td className="py-2 uppercase">{a.source}</td>
                  </tr>
                ))}
                {heldAuctions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-muted-foreground">
                      No held automation listings waiting for review.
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
