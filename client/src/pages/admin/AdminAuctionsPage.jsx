import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Eye, EyeOff, Gavel, Search, Star } from 'lucide-react';
import { adminManageApi } from '@/api/adminManage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminAuctionsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const q = searchParams.get('q') || '';
  const status = searchParams.get('status') || '';
  const moderationStatus = searchParams.get('moderationStatus') || '';
  const page = Number(searchParams.get('page')) || 1;

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next, { replace: true });
  };

  const query = useQuery({
    queryKey: ['admin', 'auctions', { q, status, moderationStatus, page }],
    queryFn: () =>
      adminManageApi.listAuctions({
        q: q || undefined,
        status: status || undefined,
        moderationStatus: moderationStatus || undefined,
        page,
        limit: 20,
      }),
  });

  const items = query.data?.items || [];
  const total = query.data?.total || 0;

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulk = async (action) => {
    if (!bulkReason.trim() || bulkReason.trim().length < 3) {
      toast.error('Please enter a reason (at least 3 characters)');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await adminManageApi.bulkModerateAuctions({
        ids: selectedIds,
        action,
        reason: bulkReason.trim(),
      });
      toast.success(`Updated ${res.updatedCount} auctions`);
      setSelectedIds([]);
      setBulkReason('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'auctions'] });
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Bulk action failed');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Gavel className="h-5 w-5 text-primary" />
            Auctions Management
          </h1>
          <p className="text-sm text-muted-foreground">{total} total listings</p>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-2.5" />
            <Input
              value={q}
              onChange={(e) => updateParam('q', e.target.value)}
              placeholder="Search by title or Auction ID..."
              className="pl-9"
            />
          </div>
          <select
            aria-label="Filter by lifecycle status"
            value={status}
            onChange={(e) => updateParam('status', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="live">Live</option>
            <option value="scheduled">Scheduled</option>
            <option value="ended">Ended</option>
            <option value="cancelled">Cancelled</option>
            <option value="draft">Draft</option>
          </select>
          <select
            aria-label="Filter by moderation status"
            value={moderationStatus}
            onChange={(e) => updateParam('moderationStatus', e.target.value)}
            className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All moderation</option>
            <option value="live_ok">Live OK</option>
            <option value="hidden">Hidden</option>
            <option value="under_review">Under review</option>
          </select>
        </CardContent>
      </Card>

      {/* Bulk bar */}
      {selectedIds.length > 0 && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="pt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">{selectedIds.length} selected</span>
            <Input
              value={bulkReason}
              onChange={(e) => setBulkReason(e.target.value)}
              placeholder="Reason for bulk action..."
              className="max-w-xs"
            />
            <Button size="sm" variant="destructive" disabled={bulkBusy} onClick={() => handleBulk('hide')}>
              <EyeOff className="h-3.5 w-3.5 mr-1" />
              Hide Selected
            </Button>
            <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => handleBulk('unhide')}>
              <Eye className="h-3.5 w-3.5 mr-1" />
              Unhide Selected
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Listings</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-2 w-8"></th>
                  <th className="py-2 pr-4">Listing</th>
                  <th className="py-2 px-3">Seller</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Moderation</th>
                  <th className="py-2 px-3 text-right">Price</th>
                  <th className="py-2 px-3 text-right">Bids</th>
                  <th className="py-2 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a._id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(a._id)}
                        onChange={() => toggleSelect(a._id)}
                        aria-label={`Select ${a.title}`}
                        className="accent-primary"
                      />
                    </td>
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-1.5 font-medium">
                        {a.featured && <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />}
                        <Link to={`/admin/auctions/${a._id}`} className="hover:underline">
                          {a.title}
                        </Link>
                      </div>
                      <span className="text-xs text-muted-foreground">{a.category}</span>
                    </td>
                    <td className="py-2.5 px-3 text-xs">{a.sellerId?.name || 'Unknown'}</td>
                    <td className="py-2.5 px-3">
                      <Badge variant="outline" className="capitalize">
                        {a.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge
                        variant={a.moderationStatus === 'hidden' ? 'destructive' : 'secondary'}
                      >
                        {a.moderationStatus}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                      ${a.currentPrice}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{a.bidCount || 0}</td>
                    <td className="py-2.5 pl-3 text-right">
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/admin/auctions/${a._id}`}>Inspect</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between pt-4 text-xs text-muted-foreground">
            <span>Page {page}</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => updateParam('page', String(page - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * 20 >= total}
                onClick={() => updateParam('page', String(page + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
