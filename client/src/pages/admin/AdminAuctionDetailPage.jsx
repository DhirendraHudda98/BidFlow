import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Clock, Eye, EyeOff, ShieldAlert, Star, XCircle } from 'lucide-react';
import { adminManageApi } from '@/api/adminManage';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminAuctionDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [reason, setReason] = useState('');
  const [extendMinutes, setExtendMinutes] = useState(30);
  const [reauthPassword, setReauthPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'auction', id],
    queryFn: () => adminManageApi.getAuction(id),
  });

  const auction = detailQuery.data?.auction;
  const bids = detailQuery.data?.bids || [];
  const auditLogs = detailQuery.data?.auditLogs || [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'auction', id] });

  const handleModerate = async (action) => {
    if (reason.trim().length < 3) {
      toast.error('Please provide a reason (at least 3 characters)');
      return;
    }
    setBusy(true);
    try {
      await adminManageApi.moderateAuction(id, {
        action,
        reason: reason.trim(),
        version: auction?.version,
      });
      setReason('');
      await refresh();
      toast.success(`Auction ${action} applied`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExtend = async () => {
    if (reason.trim().length < 3) {
      toast.error('Reason is required');
      return;
    }
    setBusy(true);
    try {
      await adminManageApi.extendAuction(id, {
        minutes: Number(extendMinutes),
        reason: reason.trim(),
      });
      setReason('');
      await refresh();
      toast.success(`Extended auction by ${extendMinutes} minutes`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Extend failed');
    } finally {
      setBusy(false);
    }
  };

  const handleForceCancel = async () => {
    if (reason.trim().length < 3) {
      toast.error('Reason is required');
      return;
    }
    if (
      !window.confirm(
        `This will cancel "${auction?.title}", void ${auction?.bidCount || 0} bids, and notify all bidders. Continue?`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await adminManageApi.forceCancelAuction(id, {
        reason: reason.trim(),
        ...(reauthPassword ? { currentPassword: reauthPassword } : {}),
      });
      setReason('');
      setReauthPassword('');
      await refresh();
      toast.success('Auction force-cancelled and bidders notified');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Force-cancel failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFeature = async () => {
    setBusy(true);
    try {
      await adminManageApi.toggleFeatureAuction(id);
      await refresh();
      toast.success('Featured status updated');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to update featured status');
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading auction...</p>;
  }
  if (!auction) {
    return <p className="text-sm text-destructive">Auction not found.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            to="/admin/auctions"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Auctions
          </Link>
          <h1 className="font-display text-2xl font-bold">{auction.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline" className="capitalize">{auction.status}</Badge>
            <Badge variant={auction.moderationStatus === 'hidden' ? 'destructive' : 'secondary'}>
              {auction.moderationStatus}
            </Badge>
            {auction.featured && <Badge>Featured</Badge>}
            <span className="font-mono text-muted-foreground">{auction._id}</span>
          </div>
        </div>
        {can('content:manage') && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleFeature}>
            <Star className="h-4 w-4 mr-1.5" />
            {auction.featured ? 'Unfeature' : 'Feature on Hero'}
          </Button>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Summary & Seller</CardTitle>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Current Price</p>
                <p className="text-2xl font-display font-bold tabular-nums">${auction.currentPrice}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Bid Count</p>
                <p className="text-2xl font-display font-bold tabular-nums">{auction.bidCount || 0}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Seller</p>
                <Link
                  to={`/admin/users/${auction.sellerId?._id}`}
                  className="font-medium text-primary hover:underline"
                >
                  {auction.sellerId?.name || 'Unknown'}
                </Link>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Ends At</p>
                <p>{new Date(auction.endsAt).toLocaleString()}</p>
              </div>
            </CardContent>
          </Card>

          {auction.aiAssist?.accepted && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">AI Assist Metadata (Staff Only)</CardTitle>
                <CardDescription>
                  Provider: {auction.aiAssist.provider || '—'} · Model: {auction.aiAssist.model || '—'} ·
                  Prompt: {auction.aiAssist.promptVersion || '—'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Suggested: </span>
                  {(auction.aiAssist.fieldsSuggested || []).join(', ') || 'None'}
                </div>
                <div>
                  <span className="text-muted-foreground">Accepted as-is: </span>
                  {(auction.aiAssist.fieldsAcceptedAsIs || []).join(', ') || 'None'}
                </div>
                <div>
                  <span className="text-muted-foreground">Edited by seller: </span>
                  {(auction.aiAssist.fieldsEdited || []).join(', ') || 'None'}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Bid Timeline ({bids.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {bids.length === 0 ? (
                <p className="text-sm text-muted-foreground">No bids placed yet.</p>
              ) : (
                <div className="divide-y divide-border/60 text-sm max-h-72 overflow-y-auto">
                  {bids.map((b) => (
                    <div key={b._id} className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-medium">{b.bidderId?.name || 'Bidder'}</span>
                        {b.voided && (
                          <Badge variant="destructive" className="ml-2 text-[10px]">
                            Voided
                          </Badge>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="font-semibold tabular-nums">${b.amount}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {new Date(b.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Staff Actions */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Staff Actions</CardTitle>
              <CardDescription>Reason is required and logged to AuditLog.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <label htmlFor="auction-reason" className="block font-medium mb-1">
                  Action Reason
                </label>
                <Input
                  id="auction-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Policy / moderation reason..."
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handleModerate('hide')}
                >
                  <EyeOff className="h-3.5 w-3.5 mr-1" />
                  Hide
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handleModerate('unhide')}
                >
                  <Eye className="h-3.5 w-3.5 mr-1" />
                  Unhide
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handleModerate('under_review')}
                >
                  <ShieldAlert className="h-3.5 w-3.5 mr-1" />
                  Under Review
                </Button>
              </div>

              {can('auction:extend') && auction.status === 'live' && (
                <div className="border-t border-border/60 pt-4 space-y-2">
                  <label htmlFor="extend-mins" className="block font-medium text-xs">
                    Extend Live Auction (minutes, max 1440)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="extend-mins"
                      type="number"
                      min={1}
                      max={1440}
                      value={extendMinutes}
                      onChange={(e) => setExtendMinutes(e.target.value)}
                    />
                    <Button type="button" size="sm" disabled={busy} onClick={handleExtend}>
                      <Clock className="h-3.5 w-3.5 mr-1" />
                      Extend
                    </Button>
                  </div>
                </div>
              )}

              {can('auction:forceCancel') && ['live', 'scheduled'].includes(auction.status) && (
                <div className="border-t border-border/60 pt-4 space-y-2">
                  <p className="text-xs font-semibold text-destructive">Danger Zone: Force-Cancel</p>
                  <Input
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Password (re-auth)"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={handleForceCancel}
                    className="w-full"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1.5" />
                    Force-Cancel & Void Bids
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Audit Trail</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {auditLogs.length === 0 ? (
                <p className="text-muted-foreground">No staff actions recorded yet.</p>
              ) : (
                auditLogs.map((l) => (
                  <div key={l._id} className="border-b border-border/60 pb-2 last:border-0">
                    <span className="font-mono font-semibold">{l.action}</span> by{' '}
                    <span>{l.actorId?.name || 'System'}</span>
                    {l.reason && <p className="text-muted-foreground">Reason: {l.reason}</p>}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
