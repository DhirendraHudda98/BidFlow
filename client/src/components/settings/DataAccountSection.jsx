import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Download, Loader2, Store, Trash2 } from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function DataAccountSection() {
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const [exporting, setExporting] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await settingsApi.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bidflow-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Your data export is downloading');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to export data');
    } finally {
      setExporting(false);
    }
  };

  const handleScheduleDeletion = async (e) => {
    e.preventDefault();
    setDeleting(true);
    try {
      await settingsApi.scheduleAccountDeletion({
        confirm: confirmText.trim(),
        ...(password ? { currentPassword: password } : {}),
      });
      setConfirmText('');
      setPassword('');
      await fetchMe();
      toast.success('Account scheduled for deletion in 14 days');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not schedule deletion');
    } finally {
      setDeleting(false);
    }
  };

  const handleCancelDeletion = async () => {
    setDeleting(true);
    try {
      await settingsApi.cancelAccountDeletion();
      await fetchMe();
      toast.success('Scheduled account deletion cancelled');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not cancel deletion');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            Account Type
          </CardTitle>
          <CardDescription>
            Current account type:{' '}
            <Badge variant="secondary" className="capitalize ml-1">
              {user?.accountType || 'buyer'}
            </Badge>
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {user?.accountType === 'buyer' ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted-foreground">
                Want to list items on BidFlow? Upgrade to a Seller account (one-way upgrade).
              </p>
              <Button asChild size="sm" variant="outline">
                <Link to="/seller/onboarding">Upgrade to Seller</Link>
              </Button>
            </div>
          ) : (
            <p className="text-muted-foreground">
              Your account is a Seller account ({user?.sellerStatus || 'unverified'}). Seller accounts cannot be downgraded to Buyer.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            Download My Data
          </CardTitle>
          <CardDescription>
            Export a JSON archive of your profile, settings, bids, auctions, watchlist, and notifications.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={handleExport} disabled={exporting}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Download className="h-4 w-4 mr-1.5" />}
            Download JSON Export
          </Button>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            Delete Account
          </CardTitle>
          <CardDescription>
            Account deletion has a 14-day grace period and is blocked while you have live auctions or active winning bids.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {user?.deletionScheduledFor ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <p className="font-medium">
                Your account is scheduled for deletion on{' '}
                {new Date(user.deletionScheduledFor).toLocaleString()}.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={handleCancelDeletion} disabled={deleting}>
                Cancel Scheduled Deletion
              </Button>
            </div>
          ) : (
            <form onSubmit={handleScheduleDeletion} className="space-y-3 max-w-md">
              <div>
                <label htmlFor="del-pwd" className="block font-medium mb-1">
                  Current Password
                </label>
                <Input
                  id="del-pwd"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Required unless recently verified"
                />
              </div>
              <div>
                <label htmlFor="del-confirm" className="block font-medium mb-1">
                  Type <span className="font-mono font-bold">DELETE</span> to confirm
                </label>
                <Input
                  id="del-confirm"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  required
                />
              </div>
              <Button type="submit" variant="destructive" disabled={deleting || confirmText.trim() !== 'DELETE'}>
                {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
                Schedule Account Deletion
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
