import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import {
  Check,
  ExternalLink,
  Eye,
  FileText,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { staffApi } from '@/api/staff';
import { useAuthStore } from '@/store/authStore';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

const REJECT_TEMPLATES = [
  'Document image is blurry or unreadable',
  'Name on ID does not match seller profile',
  'Expired identification document',
  'Insufficient proof of address',
];

const STATUS_TABS = [
  { value: 'pending', label: 'Pending' },
  { value: 'needs_info', label: 'Needs Info' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: '', label: 'All' },
];

const STATUS_BADGE = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  needs_info: 'secondary',
};

export function StaffQueuePage() {
  const navigate = useNavigate();
  const accessToken = useAuthStore((s) => s.accessToken);
  const logout = useAuthStore((s) => s.logout);
  const { can } = usePermissions();
  const [items, setItems] = useState([]);
  const [liveConnected, setLiveConnected] = useState(false);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [selected, setSelected] = useState(null);
  const [pastAttempts, setPastAttempts] = useState([]);
  const [noteText, setNoteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decisionModal, setDecisionModal] = useState(null);
  const [reason, setReason] = useState('');
  const [docPreview, setDocPreview] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api$/, '');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const data = await staffApi.listApplications({
        status: statusFilter || undefined,
        assignedToMe: assignedToMe ? 'true' : undefined,
        q: debouncedQ || undefined,
      });
      setItems(data.items || []);
      setStats(data.stats || null);
    } catch {
      setError(true);
      toast.error('Failed to load review queue');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, assignedToMe, debouncedQ]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  // Live /staff Socket.IO sync so queue updates automatically
  useEffect(() => {
    if (!accessToken) return undefined;
    const baseUrl = import.meta.env.VITE_SOCKET_URL || '';
    const socket = io(`${baseUrl}/staff`, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
    });
    socket.on('staff:ready', () => setLiveConnected(true));
    socket.on('disconnect', () => setLiveConnected(false));
    socket.on('staff:queue:update', () => {
      loadQueue();
    });
    return () => {
      socket.disconnect();
    };
  }, [accessToken, loadQueue]);

  // Keyboard shortcuts: A (approve), R (reject) when a pending application is selected
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey) {
        return;
      }
      if (e.key === 'Escape') {
        if (docPreview) setDocPreview(null);
        else if (decisionModal) setDecisionModal(null);
        else if (selected) setSelected(null);
        return;
      }
      if (selected?.status === 'pending' && !decisionModal && !docPreview) {
        if (e.key.toLowerCase() === 'a') setDecisionModal('approved');
        else if (e.key.toLowerCase() === 'r') setDecisionModal('rejected');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, decisionModal, docPreview]);

  const handlePickNextPending = async () => {
    const nextUnassigned =
      items.find((a) => a.status === 'pending' && !a.assignedTo) ||
      items.find((a) => a.status === 'pending');
    if (!nextUnassigned) {
      toast.info('No pending applications in queue');
      return;
    }
    try {
      if (!nextUnassigned.assignedTo) {
        await staffApi.claimApplication(nextUnassigned._id);
      }
      await openDetail(nextUnassigned._id);
      loadQueue();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not claim next application');
    }
  };

  const openDetail = async (id) => {
    try {
      const data = await staffApi.getApplication(id);
      setSelected(data.application);
      setPastAttempts(data.pastAttempts || []);
    } catch {
      toast.error('Could not load application detail');
    }
  };

  const handleClaim = async (id) => {
    try {
      await staffApi.claimApplication(id);
      toast.success('Application claimed for 30 minutes');
      loadQueue();
      if (selected?._id === id) openDetail(id);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not claim application');
    }
  };

  const handleViewDoc = async (doc) => {
    try {
      const { url } = await staffApi.getSignedDocumentUrl(doc._id);
      setZoom(1);
      setRotation(0);
      setDocPreview({ ...doc, fullUrl: `${apiBase}${url}` });
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not open document');
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim() || !selected || submitting) return;
    setSubmitting(true);
    try {
      const { application } = await staffApi.addNote(selected._id, noteText.trim());
      setSelected(application);
      setNoteText('');
      toast.success('Internal note added');
    } catch {
      toast.error('Could not add note');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async () => {
    if (!selected || !decisionModal || submitting) return;
    setSubmitting(true);
    try {
      await staffApi.decideApplication(selected._id, {
        decision: decisionModal,
        reason: reason.trim() || undefined,
        version: selected.version,
      });
      toast.success(`Application ${decisionModal}`);
      setDecisionModal(null);
      setReason('');
      setSelected(null);
      loadQueue();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Decision failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-6 w-6 text-primary" />
          <h1 className="fluid-h2 font-bold">Staff Seller Verification Queue</h1>
          <Badge variant={liveConnected ? 'success' : 'secondary'} className="text-[10px] gap-1">
            <Wifi className="h-3 w-3" />
            {liveConnected ? 'Live' : 'Polling'}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={handlePickNextPending}>
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Pick Next Pending
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={loadQueue} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {can('admin:overview') && (
            <Button asChild size="sm" variant="outline" className="gap-1.5 text-xs">
              <Link to="/admin">
                <LayoutDashboard className="h-3.5 w-3.5" /> Admin
              </Link>
            </Button>
          )}
          <Button asChild size="sm" variant="ghost" className="gap-1.5 text-xs">
            <Link to="/">
              Live Site <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      {loading && !stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className={stats.pendingCount > 0 ? 'border-amber-500/40 bg-amber-500/5' : ''}>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Pending Review</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">
                {stats.pendingCount}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Avg Review Time</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">
                {stats.avgReviewHours}h
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Approval Rate</p>
              <p className="font-display text-3xl font-bold mt-1 tabular-nums">
                {stats.approvalRate}%
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Oldest Pending</p>
              <p className="font-display text-sm font-semibold mt-2">
                {stats.oldestPendingAt
                  ? formatDistanceToNow(new Date(stats.oldestPendingAt), { addSuffix: true })
                  : 'Queue clear'}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search applicant name or email…"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Status filter">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value || 'all'}
              type="button"
              aria-pressed={statusFilter === tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                statusFilter === tab.value
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Button
          type="button"
          variant={assignedToMe ? 'default' : 'outline'}
          size="sm"
          onClick={() => setAssignedToMe((v) => !v)}
        >
          Assigned to me
        </Button>
      </div>

      {error ? (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="py-5 flex items-center justify-between gap-4">
            <p className="text-sm text-destructive font-medium">
              Failed to load verification applications.
            </p>
            <Button size="sm" variant="outline" onClick={loadQueue}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Queue Table */}
          <Card className={selected ? 'lg:col-span-6' : 'lg:col-span-12'}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Applicant</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Claimed By</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  [1, 2, 3, 4].map((i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={4}>
                        <Skeleton className="h-10 w-full rounded-lg" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                      No applications in this queue.
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((app) => (
                    <TableRow
                      key={app._id}
                      className={selected?._id === app._id ? 'bg-primary/5' : undefined}
                    >
                      <TableCell>
                        <p className="font-medium text-sm">{app.userId?.name}</p>
                        <p className="text-xs text-muted-foreground">{app.userId?.email}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_BADGE[app.status] || 'secondary'}>
                          {app.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {app.assignedTo?.name || 'Unassigned'}
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        {app.status === 'pending' && (
                          <Button size="sm" variant="outline" onClick={() => handleClaim(app._id)}>
                            Claim
                          </Button>
                        )}
                        <Button size="sm" onClick={() => openDetail(app._id)}>
                          Review
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>

          {/* Detail Panel */}
          {selected && (
            <Card className="lg:col-span-6">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                  <span>
                    {selected.userId?.name} (Attempt #{selected.attemptNumber})
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge variant={STATUS_BADGE[selected.status] || 'secondary'}>
                      {selected.status}
                    </Badge>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      aria-label="Close detail panel"
                      onClick={() => setSelected(null)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </CardTitle>
              </CardHeader>
            <CardContent className="space-y-5 text-sm">
              <div className="rounded-2xl bg-muted/50 p-4 space-y-1.5 text-xs">
                <p>
                  <strong>Display Name:</strong> {selected.profileSnapshot?.displayName || '—'}
                </p>
                <p>
                  <strong>Country / Type:</strong> {selected.profileSnapshot?.country || '—'} ·{' '}
                  {selected.profileSnapshot?.businessType || 'individual'}
                </p>
                <p>
                  <strong>Email Verified:</strong> {selected.userId?.emailVerified ? 'Yes' : 'No'}
                </p>
                {pastAttempts.length > 0 && (
                  <p>
                    <strong>Past Attempts:</strong> {pastAttempts.length}
                  </p>
                )}
              </div>

              {/* Documents */}
              <div className="space-y-2">
                <p className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  Verification Documents
                </p>
                <div className="space-y-2">
                  {(selected.documents || []).map((doc) => (
                    <div
                      key={doc._id}
                      className="flex items-center justify-between p-2.5 rounded-xl border border-border text-xs"
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-primary" />
                        <span className="font-medium">{doc.originalName}</span>
                        <Badge variant="outline">{doc.type}</Badge>
                      </span>
                      <Button size="sm" variant="outline" onClick={() => handleViewDoc(doc)}>
                        <Eye className="h-3.5 w-3.5" /> View
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Decision Buttons */}
              {selected.status === 'pending' && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="default"
                    className="bg-success text-success-foreground"
                    onClick={() => setDecisionModal('approved')}
                  >
                    <Check className="h-4 w-4" /> Approve
                  </Button>
                  <Button variant="outline" onClick={() => setDecisionModal('needs_info')}>
                    Request Info
                  </Button>
                  <Button variant="destructive" onClick={() => setDecisionModal('rejected')}>
                    Reject
                  </Button>
                </div>
              )}

              {/* Internal Notes */}
              <div className="space-y-2 pt-3 border-t border-border">
                <p className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  Staff Internal Notes
                </p>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {(selected.internalNotes || []).map((n) => (
                    <div key={n._id} className="p-2.5 rounded-xl bg-muted/40 text-xs">
                      <p className="font-semibold">{n.authorName}</p>
                      <p className="text-muted-foreground mt-0.5">{n.note}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <Input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Add internal staff note…"
                  />
                  <Button type="submit" size="sm" disabled={submitting || !noteText.trim()}>
                    Add
                  </Button>
                </form>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
      )}

      {/* Decision Confirm Dialog */}
      <Dialog
        open={Boolean(decisionModal)}
        onOpenChange={(open) => {
          if (!open) {
            setDecisionModal(null);
            setReason('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="capitalize">{decisionModal?.replace('_', ' ')} Application</DialogTitle>
            <DialogDescription>
              This decision will notify the applicant and write an immutable audit log entry.
            </DialogDescription>
          </DialogHeader>

          {decisionModal !== 'approved' && (
            <div className="space-y-3">
              {decisionModal === 'rejected' && (
                <div className="flex flex-wrap gap-1.5">
                  {REJECT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setReason(tpl)}
                      className="text-[11px] px-2.5 py-1 rounded-full border border-border hover:bg-muted"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              )}
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason / instructions for the applicant (required)…"
                rows={3}
              />
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDecisionModal(null)}>
              Cancel
            </Button>
            <Button
              variant={decisionModal === 'rejected' ? 'destructive' : 'default'}
              onClick={handleDecision}
            >
              Confirm Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Secure Document Viewer Dialog */}
      <Dialog open={Boolean(docPreview)} onOpenChange={(open) => !open && setDocPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span>{docPreview?.originalName}</span>
              <div className="flex gap-1.5">
                <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}>
                  <ZoomIn className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="outline" onClick={() => setRotation((r) => (r + 90) % 360)}>
                  <RotateCw className="h-4 w-4" />
                </Button>
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-muted/40 rounded-2xl p-4">
            {docPreview?.mimeType === 'application/pdf' ? (
              <iframe src={docPreview.fullUrl} title={docPreview.originalName} className="w-full h-[65vh]" />
            ) : (
              <img
                src={docPreview?.fullUrl}
                alt={docPreview?.originalName}
                style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                className="max-h-[60vh] object-contain transition-transform"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
