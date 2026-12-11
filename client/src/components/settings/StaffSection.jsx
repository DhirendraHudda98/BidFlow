import { Shield } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function StaffSection({ staff, autosaveSection }) {
  const filters = staff?.queueDefaultFilters || { status: 'pending', assignedToMe: false };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-primary" />
          Staff Moderation Queue
        </CardTitle>
        <CardDescription>
          Configure your default verification queue filters, sorting, and staff alerts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="staff-default-status" className="block font-medium mb-1">
              Default Queue Status Filter
            </label>
            <select
              id="staff-default-status"
              value={filters.status || 'pending'}
              onChange={(e) =>
                autosaveSection('staff', {
                  queueDefaultFilters: { ...filters, status: e.target.value },
                })
              }
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="all">All applications</option>
              <option value="pending">Pending review</option>
              <option value="needs_info">Needs info</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label htmlFor="staff-queue-sort" className="block font-medium mb-1">
              Default Queue Sort
            </label>
            <select
              id="staff-queue-sort"
              value={staff?.queueSort || 'oldest'}
              onChange={(e) => autosaveSection('staff', { queueSort: e.target.value })}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="oldest">Oldest first (SLA priority)</option>
              <option value="newest">Newest first</option>
            </select>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 border-t border-border/60 pt-4 cursor-pointer">
          <div>
            <p className="font-medium">Only show applications assigned to me by default</p>
            <p className="text-xs text-muted-foreground">
              Focuses the queue on your active caseload when opening Staff Queue
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(filters.assignedToMe)}
            onChange={(e) =>
              autosaveSection('staff', {
                queueDefaultFilters: { ...filters, assignedToMe: e.target.checked },
              })
            }
            className="h-4 w-4 accent-primary"
          />
        </label>

        <label className="flex items-center justify-between gap-4 border-t border-border/60 pt-4 cursor-pointer">
          <div>
            <p className="font-medium">Desktop Alerts for New Applications</p>
            <p className="text-xs text-muted-foreground">
              Highlight newly submitted seller applications in real time
            </p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(staff?.desktopAlertsForNewApplications ?? true)}
            onChange={(e) =>
              autosaveSection('staff', {
                desktopAlertsForNewApplications: e.target.checked,
              })
            }
            className="h-4 w-4 accent-primary"
          />
        </label>

        <div className="border-t border-border/60 pt-4 max-w-xs">
          <label htmlFor="staff-digest" className="block font-medium mb-1">
            Staff Queue Email Digest
          </label>
          <select
            id="staff-digest"
            value={staff?.emailDigest || 'hourly'}
            onChange={(e) => autosaveSection('staff', { emailDigest: e.target.value })}
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="off">Off</option>
            <option value="hourly">Hourly summary</option>
            <option value="daily">Daily summary</option>
          </select>
        </div>
      </CardContent>
    </Card>
  );
}
