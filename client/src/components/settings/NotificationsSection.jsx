import { Bell, Lock, Moon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuthStore } from '@/store/authStore';

const LOCKED_EVENTS = new Set([
  'security',
  'auction_won',
  'seller_application_update',
  'listing_hidden',
]);

const EVENT_ROWS = [
  { key: 'outbid', label: 'Outbid on an auction', scope: 'all' },
  { key: 'auction_won', label: 'Auction won', scope: 'all' },
  { key: 'auction_lost', label: 'Auction ended without winning', scope: 'all' },
  { key: 'ending_soon', label: 'Watched auction ending soon', scope: 'all' },
  { key: 'watchlist_price_change', label: 'Watchlist price updates', scope: 'all' },
  { key: 'new_bid_on_my_auction', label: 'New bid on my listing', scope: 'seller' },
  { key: 'auction_ended_my_listing', label: 'My listing ended', scope: 'seller' },
  { key: 'seller_application_update', label: 'Seller verification decisions', scope: 'seller' },
  { key: 'listing_hidden', label: 'Listing moderation notices', scope: 'seller' },
  { key: 'staff_new_application', label: 'New seller application in queue', scope: 'staff' },
  { key: 'marketing', label: 'Product tips & curated highlights', scope: 'all' },
  { key: 'security', label: 'Security & sign-in alerts', scope: 'all' },
];

export default function NotificationsSection({ notifications, autosaveSection }) {
  const user = useAuthStore((s) => s.user);
  const isSeller = user?.accountType === 'seller';
  const isStaff = user?.role === 'moderator' || user?.role === 'admin';

  const events = notifications?.events || {};
  const quietHours = notifications?.quietHours || {
    enabled: false,
    start: '22:00',
    end: '07:00',
    timezone: 'UTC',
  };

  const visibleRows = EVENT_ROWS.filter((row) => {
    if (row.scope === 'seller') return isSeller;
    if (row.scope === 'staff') return isStaff;
    return true;
  });

  const toggleChannel = (eventKey, channel, value) => {
    if (LOCKED_EVENTS.has(eventKey)) return;
    const current = events[eventKey] || { inApp: true, email: false, push: false };
    autosaveSection('notifications', {
      events: {
        ...events,
        [eventKey]: {
          ...current,
          [channel]: value,
        },
      },
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />
            Notification Channels
          </CardTitle>
          <CardDescription>
            Choose where you receive updates. Critical security, win, and moderation alerts stay on.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-4">Event</th>
                  <th className="py-2 px-3 text-center">In-App</th>
                  <th className="py-2 px-3 text-center">Email</th>
                  <th className="py-2 pl-3 text-center">Push</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const locked = LOCKED_EVENTS.has(row.key);
                  const ch = events[row.key] || { inApp: true, email: false, push: false };
                  return (
                    <tr key={row.key} className="border-b border-border/60 last:border-0">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{row.label}</span>
                          {locked && (
                            <Badge variant="secondary" className="text-[11px] gap-1">
                              <Lock className="h-3 w-3" />
                              Always on
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} in-app`}
                          checked={locked ? true : Boolean(ch.inApp)}
                          disabled={locked}
                          onChange={(e) => toggleChannel(row.key, 'inApp', e.target.checked)}
                          className="h-4 w-4 accent-primary"
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} email`}
                          checked={locked ? true : Boolean(ch.email)}
                          disabled={locked}
                          onChange={(e) => toggleChannel(row.key, 'email', e.target.checked)}
                          className="h-4 w-4 accent-primary"
                        />
                      </td>
                      <td className="py-3 pl-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} push`}
                          checked={Boolean(ch.push)}
                          disabled
                          title="Browser push coming soon"
                          className="h-4 w-4 accent-primary opacity-40 cursor-not-allowed"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Moon className="h-5 w-5 text-primary" />
            Quiet Hours & Digest
          </CardTitle>
          <CardDescription>
            Quiet hours pause non-critical emails overnight. In-app notifications and critical alerts always arrive.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="font-medium">Enable Quiet Hours</p>
              <p className="text-xs text-muted-foreground">
                Hold non-critical email notifications during your rest window
              </p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(quietHours.enabled)}
              onChange={(e) =>
                autosaveSection('notifications', {
                  quietHours: { ...quietHours, enabled: e.target.checked },
                })
              }
              className="h-4 w-4 accent-primary"
            />
          </label>

          {quietHours.enabled && (
            <div className="grid sm:grid-cols-3 gap-4 rounded-xl border border-border/70 p-4">
              <div>
                <label htmlFor="qh-start" className="block text-xs font-medium mb-1">
                  Start
                </label>
                <Input
                  id="qh-start"
                  type="time"
                  value={quietHours.start || '22:00'}
                  onChange={(e) =>
                    autosaveSection('notifications', {
                      quietHours: { ...quietHours, start: e.target.value },
                    })
                  }
                />
              </div>
              <div>
                <label htmlFor="qh-end" className="block text-xs font-medium mb-1">
                  End
                </label>
                <Input
                  id="qh-end"
                  type="time"
                  value={quietHours.end || '07:00'}
                  onChange={(e) =>
                    autosaveSection('notifications', {
                      quietHours: { ...quietHours, end: e.target.value },
                    })
                  }
                />
              </div>
              <div>
                <label htmlFor="qh-tz" className="block text-xs font-medium mb-1">
                  Timezone
                </label>
                <Input
                  id="qh-tz"
                  value={quietHours.timezone || 'UTC'}
                  onChange={(e) =>
                    autosaveSection('notifications', {
                      quietHours: { ...quietHours, timezone: e.target.value },
                    })
                  }
                />
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="notif-digest" className="block font-medium mb-1">
                Non-urgent Email Digest
              </label>
              <select
                id="notif-digest"
                value={notifications?.digest || 'off'}
                onChange={(e) => autosaveSection('notifications', { digest: e.target.value })}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="off">Instant (no digest)</option>
                <option value="daily">Daily summary</option>
                <option value="weekly">Weekly summary</option>
              </select>
            </div>
            <div>
              <label htmlFor="ending-soon-mins" className="block font-medium mb-1">
                Ending Soon Lead Time
              </label>
              <select
                id="ending-soon-mins"
                value={notifications?.endingSoonMinutes || 15}
                onChange={(e) =>
                  autosaveSection('notifications', {
                    endingSoonMinutes: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value={5}>5 minutes before end</option>
                <option value={15}>15 minutes before end</option>
                <option value={30}>30 minutes before end</option>
                <option value={60}>60 minutes before end</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
