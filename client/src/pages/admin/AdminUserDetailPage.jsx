import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Ban, Eye, KeyRound, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { adminManageApi } from '@/api/adminManage';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [revealEmail, setRevealEmail] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [reason, setReason] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'user', id, revealEmail],
    queryFn: () => adminManageApi.getUser(id, revealEmail),
  });

  const data = detailQuery.data;
  const targetUser = data?.user;
  const activity = data?.activity || {};
  const notes = data?.notes || [];
  const auditLogs = data?.auditLogs || [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'user', id] });

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setBusy(true);
    try {
      await adminManageApi.addUserNote(id, noteBody.trim());
      setNoteBody('');
      await refresh();
      toast.success('Internal note added');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to add note');
    } finally {
      setBusy(false);
    }
  };

  const handleBanToggle = async () => {
    if (reason.trim().length < 3) {
      toast.error('Reason is required');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        reason: reason.trim(),
        ...(reauthPassword ? { currentPassword: reauthPassword } : {}),
      };
      if (targetUser?.accountStatus === 'banned') {
        await adminManageApi.unbanUserSecure(id, payload);
        toast.success('User unbanned');
      } else {
        await adminManageApi.banUserSecure(id, payload);
        toast.success('User banned and sessions invalidated');
      }
      setReason('');
      setReauthPassword('');
      await refresh();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleForceReset = async () => {
    if (reason.trim().length < 3) {
      toast.error('Reason is required');
      return;
    }
    setBusy(true);
    try {
      await adminManageApi.forcePasswordReset(id, {
        reason: reason.trim(),
        ...(reauthPassword ? { currentPassword: reauthPassword } : {}),
      });
      setReason('');
      setReauthPassword('');
      await refresh();
      toast.success('Password reset forced & sessions revoked');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading user...</p>;
  }
  if (!targetUser) {
    return <p className="text-sm text-destructive">User not found.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/admin/users"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Users
        </Link>
        <div className="flex flex-wrap items-center gap-3 mt-1">
          <h1 className="font-display text-2xl font-bold">{targetUser.name}</h1>
          <Badge variant={targetUser.accountStatus === 'banned' ? 'destructive' : 'secondary'}>
            {targetUser.accountStatus}
          </Badge>
          <Badge variant="outline" className="capitalize">{targetUser.role}</Badge>
          <Badge variant="outline" className="capitalize">{targetUser.accountType}</Badge>
        </div>
        <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
          <span>{targetUser.email}</span>
          {targetUser.emailMasked && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 text-xs"
              onClick={() => setRevealEmail(true)}
            >
              <Eye className="h-3 w-3 mr-1" />
              Reveal (Audited)
            </Button>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Read-only Activity Summary */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Read-Only User Summary</CardTitle>
              <CardDescription>
                Listings, bids, active sessions, and seller applications (impersonation disabled).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-xs text-muted-foreground">Recent Listings</p>
                <p className="text-xl font-display font-bold">{activity.listings?.length || 0}</p>
              </div>
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-xs text-muted-foreground">Recent Bids</p>
                <p className="text-xl font-display font-bold">{activity.bids?.length || 0}</p>
              </div>
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-xs text-muted-foreground">Active Sessions</p>
                <p className="text-xl font-display font-bold">{activity.sessions?.length || 0}</p>
              </div>
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-xs text-muted-foreground">Seller Status</p>
                <p className="text-xl font-display font-bold capitalize">
                  {targetUser.sellerStatus || 'N/A'}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Staff Notes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Internal Staff Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {can('user:note') && (
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <Input
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Add an internal note..."
                    maxLength={1000}
                  />
                  <Button type="submit" size="sm" disabled={busy}>
                    <MessageSquarePlus className="h-4 w-4 mr-1" />
                    Add
                  </Button>
                </form>
              )}
              <div className="space-y-2 text-sm">
                {notes.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No notes yet.</p>
                ) : (
                  notes.map((n) => (
                    <div key={n._id} className="rounded-xl border border-border/60 p-3">
                      <p>{n.body}</p>
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {n.authorId?.name || 'Staff'} · {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Admin Actions & Audit */}
        <div className="space-y-6">
          {can('user:ban') && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Admin Enforcement</CardTitle>
                <CardDescription>Requires reason and re-authentication.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason..."
                />
                <Input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Your password (re-auth)"
                />
                <Button
                  type="button"
                  size="sm"
                  variant={targetUser.accountStatus === 'banned' ? 'outline' : 'destructive'}
                  disabled={busy}
                  onClick={handleBanToggle}
                  className="w-full"
                >
                  {targetUser.accountStatus === 'banned' ? (
                    <>
                      <ShieldCheck className="h-4 w-4 mr-1.5" />
                      Unban User
                    </>
                  ) : (
                    <>
                      <Ban className="h-4 w-4 mr-1.5" />
                      Ban User
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={handleForceReset}
                  className="w-full"
                >
                  <KeyRound className="h-4 w-4 mr-1.5" />
                  Force Password Reset
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">User Audit Trail</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {auditLogs.length === 0 ? (
                <p className="text-muted-foreground">No audit entries for this user.</p>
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
