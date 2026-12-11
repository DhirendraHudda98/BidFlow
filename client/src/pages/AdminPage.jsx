import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Eye, EyeOff, Search, ShieldAlert, UserPlus } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { staffApi } from '@/api/staff';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function AdminPage() {
  const [auctions, setAuctions] = useState([]);
  const [users, setUsers] = useState([]);
  const [staff, setStaff] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [stats, setStats] = useState(null);
  const [filterText, setFilterText] = useState('');
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('moderator');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [a, u, s, log, st] = await Promise.all([
        adminApi.listAuctions({ limit: 50 }),
        adminApi.listUsers({ limit: 50 }),
        adminApi.listStaff(),
        adminApi.getAuditLog({ limit: 30 }),
        adminApi.getStats(),
      ]);
      setAuctions(a.items || []);
      setUsers(u.items || []);
      setStaff(s.items || []);
      setAuditLogs(log.items || []);
      setStats(st);
    } catch {
      toast.error('Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCancel = async () => {
    if (!confirmTarget) return;
    try {
      await adminApi.cancelAuction(confirmTarget._id);
      toast.success(`Cancelled "${confirmTarget.title}"`);
      setConfirmTarget(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Cancel failed');
    }
  };

  const handleToggleHide = async (auction) => {
    try {
      if (auction.moderationStatus === 'hidden') {
        await staffApi.unhideAuction(auction._id);
        toast.success('Listing restored');
      } else {
        await staffApi.hideAuction(auction._id, 'Hidden by admin moderation');
        toast.success('Listing hidden');
      }
      load();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Moderation action failed');
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await adminApi.assignRole(userId, role);
      toast.success(`Role updated to ${role}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not update role');
    }
  };

  const handleBanToggle = async (u) => {
    try {
      if (u.accountStatus === 'banned') {
        await adminApi.unbanUser(u._id);
        toast.success('User unbanned');
      } else {
        await adminApi.banUser(u._id, 'Banned by administrator');
        toast.success('User banned and sessions invalidated');
      }
      load();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Action failed');
    }
  };

  const handleInviteStaff = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      await adminApi.inviteStaff({ email: inviteEmail.trim(), role: inviteRole });
      toast.success(`Assigned ${inviteRole} role to ${inviteEmail}`);
      setInviteEmail('');
      load();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Staff invite failed');
    }
  };

  const filteredAuctions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return auctions;
    return auctions.filter(
      (a) => a.title.toLowerCase().includes(q) || a.status.toLowerCase().includes(q)
    );
  }, [auctions, filterText]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-6 w-6 text-primary" />
          <h1 className="fluid-h2 font-bold">Admin Console</h1>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter auctions or status…"
            className="pl-9"
          />
        </div>
      </div>

      {/* Platform Stats */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Users</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">{stats.totalUsers}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Verified Sellers</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">{stats.verifiedSellers}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Pending Applications</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">{stats.pendingApplications}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Live Auctions</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">{stats.liveAuctions}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground">Loading admin data…</p>
      ) : (
        <Tabs defaultValue="auctions">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="auctions">Auctions ({filteredAuctions.length})</TabsTrigger>
            <TabsTrigger value="users">Users ({users.length})</TabsTrigger>
            <TabsTrigger value="staff">Staff ({staff.length})</TabsTrigger>
            <TabsTrigger value="audit">Audit Log ({auditLogs.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="auctions">
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Moderation</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAuctions.map((a) => (
                    <TableRow key={a._id}>
                      <TableCell className="font-medium">{a.title}</TableCell>
                      <TableCell>
                        <Badge variant={a.status === 'live' ? 'success' : 'secondary'}>
                          {a.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={a.moderationStatus === 'hidden' ? 'destructive' : 'outline'}>
                          {a.moderationStatus || 'live_ok'}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums font-semibold">
                        ${Number(a.currentPrice).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button size="sm" variant="outline" onClick={() => handleToggleHide(a)}>
                          {a.moderationStatus === 'hidden' ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          {a.moderationStatus === 'hidden' ? 'Unhide' : 'Hide'}
                        </Button>
                        {a.status !== 'cancelled' && a.status !== 'ended' && (
                          <Button size="sm" variant="destructive" onClick={() => setConfirmTarget(a)}>
                            Force Cancel
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          <TabsContent value="users">
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type / Seller</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u._id}>
                      <TableCell>
                        <p className="font-medium">{u.name}</p>
                        <p className="text-xs text-muted-foreground">{u.email}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        {u.accountType} {u.sellerStatus ? `(${u.sellerStatus})` : ''}
                      </TableCell>
                      <TableCell>
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u._id, e.target.value)}
                          className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
                        >
                          <option value="user">user</option>
                          <option value="moderator">moderator</option>
                          <option value="admin">admin</option>
                        </select>
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.accountStatus === 'banned' ? 'destructive' : 'success'}>
                          {u.accountStatus || 'active'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant={u.accountStatus === 'banned' ? 'outline' : 'destructive'}
                          onClick={() => handleBanToggle(u)}
                        >
                          {u.accountStatus === 'banned' ? 'Unban' : 'Ban'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          <TabsContent value="staff" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-primary" /> Invite or Promote Staff
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleInviteStaff} className="flex flex-wrap gap-3">
                  <Input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="staff@bidflow.dev"
                    className="max-w-xs"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="h-10 rounded-xl border border-input bg-card px-3 text-sm"
                  >
                    <option value="moderator">moderator</option>
                    <option value="admin">admin</option>
                  </select>
                  <Button type="submit">Assign Role</Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff Member</TableHead>
                    <TableHead className="text-right">Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staff.map((s) => (
                    <TableRow key={s._id}>
                      <TableCell>
                        <p className="font-medium">{s.name}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge>{s.role}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>

          <TabsContent value="audit">
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Action</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLogs.map((log) => (
                    <TableRow key={log._id}>
                      <TableCell className="font-mono text-xs font-semibold">{log.action}</TableCell>
                      <TableCell className="text-xs">
                        {log.actorId?.name || 'System'} ({log.actorRole})
                      </TableCell>
                      <TableCell className="text-xs">
                        {log.targetType}: {log.targetId.slice(-6)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {log.reason || '—'}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {new Date(log.createdAt).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      <Dialog open={Boolean(confirmTarget)} onOpenChange={(open) => !open && setConfirmTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Force Cancel Auction?</DialogTitle>
            <DialogDescription>
              This will immediately cancel &ldquo;{confirmTarget?.title}&rdquo; even if bids have
              been placed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(null)}>
              Keep Live
            </Button>
            <Button variant="destructive" onClick={handleCancel}>
              Confirm Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
