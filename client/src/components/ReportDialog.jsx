import { useState } from 'react';
import { toast } from 'sonner';
import { Flag, Loader2 } from 'lucide-react';
import apiClient from '@/api/client';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';

const REASONS = [
  { value: 'counterfeit', label: 'Counterfeit or replica' },
  { value: 'misleading', label: 'Misleading description or photos' },
  { value: 'prohibited', label: 'Prohibited item' },
  { value: 'shill_bidding', label: 'Suspected shill bidding' },
  { value: 'fraud', label: 'Fraud or scam' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'other', label: 'Other' },
];

export function ReportDialog({ targetType = 'auction', targetId, label = 'Report' }) {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('misleading');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!user) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.post('/reports', {
        targetType,
        targetId,
        reason,
        description: description.trim(),
      });
      toast.success('Report submitted. Thank you for helping keep BidFlow safe.');
      setDescription('');
      setOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Flag className="h-3.5 w-3.5 mr-1.5" />
        {label}
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-background p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-bold">Report {targetType}</h2>
            <form onSubmit={handleSubmit} className="space-y-4 text-sm">
              <div>
                <label htmlFor="report-reason" className="block font-medium mb-1">
                  Reason
                </label>
                <select
                  id="report-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
                >
                  {REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="report-desc" className="font-medium">
                    Details (optional)
                  </label>
                  <span className="text-xs text-muted-foreground">{description.length}/1000</span>
                </div>
                <textarea
                  id="report-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Provide any context that helps our moderation team..."
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                  Submit Report
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
