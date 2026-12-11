import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Shield, UserPlus, XCircle } from 'lucide-react';
import { adminOpsApi } from '@/api/adminOps';
import { adminFoundationApi } from '@/api/adminFoundation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminStaffPage() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('moderator');
  const [reauthPwd, setReauthPwd] = useState('');

  const staffQuery = useQuery({
    queryKey: ['admin', 'staff', 'overview'],
    queryFn: adminOpsApi.getStaffOverview,
  });

  const approvalsQuery = useQuery({
    queryKey: ['admin', 'approvals'],
    queryFn: () => adminFoundationApi.listApprovals('pending'),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'staff', 'overview'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'approvals'] });
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    try {
      await adminOpsApi.createInvite({
        email: email.trim(),
        name: name.trim(),
        role,
        ...(reauthPwd ? { currentPassword: reauthPwd } : {}),
      });
      setEmail('');
      setName('');
      setReauthPwd('');
      refresh();
      toast.success('Staff invite sent (expires in 48h)');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not send invite');
    }
  };

  const handleRevokeInvite = async (id) => {
    try {
      await adminOpsApi.revokeInvite(id);
      refresh();
      toast.success('Invite revoked');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to revoke invite');
    }
  };

  const handleDecideApproval = async (id, decision) => {
    const pwd = window.prompt('Confirm your password to decide this four-eyes request:');
    if (!pwd) return;
    try {
      await adminFoundationApi.decideApproval(id, { decision, currentPassword: pwd });
      refresh();
      toast.success(`Approval ${decision}d`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Decision failed');
    }
  };

  const staff = staffQuery.data?.staff || [];
  const invites = staffQuery.data?.invites || [];
  const approvals = approvalsQuery.data?.items || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Shield className="h-5 w-5 text-primary" />
          Staff & Roles
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage moderators, admins, invites, and pending four-eyes approvals.
        </p>
      </div>

      {/* Invite Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            Invite Staff Member
          </CardTitle>
          <CardDescription>Single-use signed invite link valid for 48 hours (requires re-auth).</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleInvite} className="grid sm:grid-cols-5 gap-3">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@bidflow.com"
              required
            />
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
            />
            <select
              aria-label="Staff role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="moderator">Moderator</option>
              <option value="admin">Admin</option>
            </select>
            <Input
              type="password"
              value={reauthPwd}
              onChange={(e) => setReauthPwd(e.target.value)}
              placeholder="Your password"
            />
            <Button type="submit">Send Invite</Button>
          </form>
        </CardContent>
      </Card>

      {/* Pending 4-Eyes Approvals */}
      {approvals.length > 0 && (
        <Card className="border-amber-500/40">
          <CardHeader>
            <CardTitle className="text-base">Pending Four-Eyes Approvals ({approvals.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border/60 text-sm">
            {approvals.map((a) => (
              <div key={a._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-mono font-semibold">{a.action}</span> · Requested by{' '}
                  {a.requestedBy?.name || 'Admin'}
                  <p className="text-xs text-muted-foreground">Reason: {a.reason}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => handleDecideApproval(a._id, 'approve')}>
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDecideApproval(a._id, 'reject')}
                  >
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Active Staff */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Staff ({staff.length})</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border/60 text-sm">
          {staff.map((s) => (
            <div key={s._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  <Badge variant="outline" className="capitalize">{s.role}</Badge>
                  <Badge variant={s.totpEnabled ? 'secondary' : 'destructive'}>
                    {s.totpEnabled ? '2FA On' : 'No 2FA'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {s.email} · Apps: {s.metrics?.applicationsReviewed || 0} · Reports:{' '}
                  {s.metrics?.reportsResolved || 0} · Risk: {s.metrics?.riskReviewed || 0}
                </p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Pending Invites */}
      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pending Invites ({invites.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border/60 text-sm">
            {invites.map((inv) => (
              <div key={inv._id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="font-medium">{inv.email}</span>{' '}
                  <Badge variant="outline" className="capitalize">{inv.role}</Badge>
                </div>
                <Button size="sm" variant="ghost" onClick={() => handleRevokeInvite(inv._id)}>
                  <XCircle className="h-4 w-4 mr-1" />
                  Revoke
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
