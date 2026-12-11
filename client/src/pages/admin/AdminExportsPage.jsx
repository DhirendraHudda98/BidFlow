import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Loader2 } from 'lucide-react';
import { adminSystemApi } from '@/api/adminSystem';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminExportsPage() {
  const queryClient = useQueryClient();
  const [type, setType] = useState('auctions');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [tokens, setTokens] = useState({});

  const listQuery = useQuery({
    queryKey: ['admin', 'exports'],
    queryFn: adminSystemApi.listExports,
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await adminSystemApi.createExport({
        type,
        ...(password ? { currentPassword: password } : {}),
      });
      setTokens((prev) => ({ ...prev, [res.job._id]: res.downloadToken }));
      setPassword('');
      queryClient.invalidateQueries({ queryKey: ['admin', 'exports'] });
      toast.success(`Export ready (${res.job.rowCount} rows)`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Export failed');
    } finally {
      setCreating(false);
    }
  };

  const items = listQuery.data?.items || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Download className="h-5 w-5 text-primary" />
          CSV Exports
        </h1>
        <p className="text-sm text-muted-foreground">
          Formula-injection safe CSV exports with 24-hour signed links. PII exports require re-auth.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Generate Export</CardTitle>
          <CardDescription>Capped at 100,000 rows per export and logged to AuditLog.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Export dataset"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="auctions">Auctions</option>
              <option value="bids">Bids</option>
              <option value="audit">Audit Log</option>
              <option value="users">Users (Re-auth required)</option>
              <option value="reports">Reports (Re-auth required)</option>
            </select>
            {(type === 'users' || type === 'reports') && (
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password (re-auth)"
                className="max-w-xs"
              />
            )}
            <Button type="submit" disabled={creating}>
              {creating && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Create CSV Export
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Exports</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border/60 text-sm">
          {items.map((job) => (
            <div key={job._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-medium capitalize">{job.type}</span>{' '}
                <Badge variant="secondary">{job.rowCount} rows</Badge>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Created {new Date(job.createdAt).toLocaleString()}
                </p>
              </div>
              {tokens[job._id] ? (
                <Button asChild size="sm" variant="outline">
                  <a
                    href={`/api/admin/exports/${job._id}/download?token=${encodeURIComponent(tokens[job._id])}`}
                    download
                  >
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Download CSV
                  </a>
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Token shown once at creation</span>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
