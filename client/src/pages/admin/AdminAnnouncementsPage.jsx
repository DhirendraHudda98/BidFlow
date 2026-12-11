import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Megaphone, Send, XCircle } from 'lucide-react';
import { adminOpsApi } from '@/api/adminOps';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminAnnouncementsPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('all');
  const [critical, setCritical] = useState(false);
  const [sendEmail, setSendEmail] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [busy, setBusy] = useState(false);

  const listQuery = useQuery({
    queryKey: ['admin', 'announcements'],
    queryFn: adminOpsApi.listAnnouncements,
  });

  const handleSend = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await adminOpsApi.createAnnouncement({
        title: title.trim(),
        body: body.trim(),
        audience,
        critical,
        channels: { inAppNotification: true, email: sendEmail, inAppBanner: false },
        ...(scheduledFor ? { scheduledFor: new Date(scheduledFor).toISOString() } : {}),
      });
      setTitle('');
      setBody('');
      setScheduledFor('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      toast.success(scheduledFor ? 'Announcement scheduled' : 'Announcement broadcast sent');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to send announcement');
    } finally {
      setBusy(false);
    }
  };

  const items = listQuery.data?.items || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-primary" />
          Announcements
        </h1>
        <p className="text-sm text-muted-foreground">
          Max 3 broadcasts per 24 hours. Non-critical announcements respect user marketing opt-outs.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Compose Broadcast</CardTitle>
          <CardDescription>Send immediately or schedule for a future time.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSend} className="space-y-4 text-sm max-w-xl">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement title..."
              maxLength={120}
              required
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Message body..."
              rows={3}
              maxLength={2000}
              required
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
            />
            <div className="grid sm:grid-cols-2 gap-3">
              <select
                aria-label="Target audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="all">All active users</option>
                <option value="buyers">Buyers only</option>
                <option value="sellers">Sellers only</option>
                <option value="staff">Staff only</option>
              </select>
              <Input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="accent-primary"
                />
                Also send email
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={critical}
                  onChange={(e) => setCritical(e.target.checked)}
                  className="accent-primary"
                />
                Critical (bypass opt-outs)
              </label>
            </div>
            <Button type="submit" disabled={busy}>
              <Send className="h-4 w-4 mr-1.5" />
              {scheduledFor ? 'Schedule Broadcast' : 'Send Broadcast'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Broadcast History</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border/60 text-sm">
          {items.map((a) => (
            <div key={a._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{a.title}</span>
                  <Badge variant="outline" className="capitalize">{a.status}</Badge>
                  <Badge variant="secondary" className="capitalize">{a.audience}</Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Recipients: {a.stats?.targetCount || 0} · Sent: {a.stats?.sentCount || 0}
                </p>
              </div>
              {a.status === 'scheduled' && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await adminOpsApi.cancelAnnouncement(a._id);
                    queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
                    toast.success('Scheduled broadcast cancelled');
                  }}
                >
                  <XCircle className="h-4 w-4 mr-1" />
                  Cancel
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
