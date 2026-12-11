import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { adminRiskApi } from '@/api/adminRisk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminRiskDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [holdAuction, setHoldAuction] = useState(false);
  const [busy, setBusy] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'risk', id],
    queryFn: () => adminRiskApi.getFlag(id),
  });

  const flag = detailQuery.data?.flag;

  const handleReview = async (decision) => {
    if (reason.trim().length < 3) {
      toast.error('Please enter a review note (at least 3 characters)');
      return;
    }
    setBusy(true);
    try {
      await adminRiskApi.reviewFlag(id, {
        decision,
        reason: reason.trim(),
        holdAuction: decision === 'confirm' ? holdAuction : false,
      });
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'risk', id] });
      toast.success(`Risk flag ${decision}ed`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Review failed');
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading risk flag...</p>;
  }
  if (!flag) {
    return <p className="text-sm text-destructive">Risk flag not found.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/admin/risk"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Risk Queue
        </Link>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <h1 className="font-display text-2xl font-bold font-mono">{flag.ruleType}</h1>
          <Badge variant={flag.severity === 'high' ? 'destructive' : 'secondary'}>
            {flag.severity} · Score {flag.score}
          </Badge>
          <Badge variant="outline" className="capitalize">{flag.status}</Badge>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Relationship SVG */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Entity Relationship Graph</CardTitle>
              <CardDescription>Visual link between flagged account, auction, and evidence</CardDescription>
            </CardHeader>
            <CardContent>
              <svg viewBox="0 0 520 120" className="w-full h-28" role="img" aria-label="Risk relationship graph">
                <line x1="110" y1="60" x2="260" y2="60" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
                <line x1="260" y1="60" x2="410" y2="60" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
                <rect x="20" y="34" width="140" height="52" rx="12" fill="hsl(var(--muted))" stroke="hsl(var(--border))" />
                <text x="90" y="57" textAnchor="middle" fontSize="11" fill="currentColor" fontWeight="600">
                  {flag.userId?.name || 'Flagged User'}
                </text>
                <text x="90" y="73" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.65">
                  Subject
                </text>

                <rect x="200" y="34" width="120" height="52" rx="12" fill="hsl(var(--primary) / 0.14)" stroke="hsl(var(--primary))" />
                <text x="260" y="64" textAnchor="middle" fontSize="10" fill="currentColor" fontWeight="700">
                  {flag.ruleType}
                </text>

                <rect x="360" y="34" width="140" height="52" rx="12" fill="hsl(var(--muted))" stroke="hsl(var(--border))" />
                <text x="430" y="57" textAnchor="middle" fontSize="11" fill="currentColor" fontWeight="600">
                  {(flag.auctionId?.title || 'Account Signal').slice(0, 18)}
                </text>
                <text x="430" y="73" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.65">
                  Target
                </text>
              </svg>
            </CardContent>
          </Card>

          {flag.ruleType === 'duplicate_image' && flag.evidence?.matchedAuctionId && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Duplicate Image Comparison</CardTitle>
                <CardDescription>
                  Side-by-side view of the flagged listing and the earlier seller&apos;s listing (Hamming distance:{' '}
                  {flag.evidence.hammingDistance})
                </CardDescription>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Flagged Listing</p>
                  <p className="text-xs text-muted-foreground truncate">{flag.auctionId?.title || 'Current listing'}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(flag.evidence.newImages || []).slice(0, 4).map((url, idx) => (
                      <img key={idx} src={url} alt="Flagged listing" className="h-24 w-full object-cover rounded-lg border" />
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Matched Earlier Listing</p>
                  <Link
                    to={`/admin/auctions/${flag.evidence.matchedAuctionId}`}
                    className="text-xs text-primary hover:underline block truncate"
                  >
                    {flag.evidence.matchedTitle || flag.evidence.matchedAuctionId}
                  </Link>
                  <div className="grid grid-cols-2 gap-2">
                    {(flag.evidence.matchedImages || []).slice(0, 4).map((url, idx) => (
                      <img key={idx} src={url} alt="Matched listing" className="h-24 w-full object-cover rounded-lg border" />
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Structured Evidence (Privacy-Preserving)</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="text-xs bg-muted/50 rounded-xl p-4 overflow-x-auto font-mono">
                {JSON.stringify(flag.evidence, null, 2)}
              </pre>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Review Decision</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {flag.status !== 'open' ? (
              <div className="space-y-1">
                <p className="font-medium capitalize">Status: {flag.status}</p>
                <p className="text-xs text-muted-foreground">{flag.note}</p>
              </div>
            ) : (
              <>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Review note..."
                />
                {flag.auctionId && (
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={holdAuction}
                      onChange={(e) => setHoldAuction(e.target.checked)}
                      className="accent-primary"
                    />
                    Put auction under review if confirmed
                  </label>
                )}
                <div className="space-y-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => handleReview('confirm')}
                    className="w-full"
                  >
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    Confirm Risk
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleReview('dismiss')}
                    className="w-full"
                  >
                    <XCircle className="h-4 w-4 mr-1.5" />
                    Dismiss (False Positive)
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
