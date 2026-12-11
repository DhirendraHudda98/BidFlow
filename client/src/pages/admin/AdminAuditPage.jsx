import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { adminSystemApi } from '@/api/adminSystem';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminAuditPage() {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(null);

  const query = useQuery({
    queryKey: ['admin', 'audit', { action, q }],
    queryFn: () =>
      adminSystemApi.listAudit({
        action: action || undefined,
        q: q || undefined,
      }),
  });

  const items = query.data?.items || [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <FileText className="h-5 w-5 text-primary" />
          Audit Log
        </h1>
        <p className="text-sm text-muted-foreground">
          Append-only staff action trail with request correlation and before/after diffs.
        </p>
      </div>

      <Card>
        <CardContent className="pt-4 flex flex-wrap gap-3">
          <Input
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Filter by action (e.g. auction.hide)..."
            className="max-w-xs"
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search reason..."
            className="max-w-xs"
          />
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Events ({query.data?.total || 0})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border/60 text-sm">
            {items.map((log) => (
              <button
                key={log._id}
                type="button"
                onClick={() => setSelected(log)}
                className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:bg-accent/50 px-2 rounded-lg transition-colors"
              >
                <div>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {log.action}
                  </Badge>{' '}
                  <span className="font-medium">{log.actorId?.name || 'System'}</span>
                  {log.reason && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-md">
                      {log.reason}
                    </p>
                  )}
                </div>
                <span className="text-xs text-muted-foreground shrink-0">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Entry Diff & Metadata</CardTitle>
          </CardHeader>
          <CardContent className="text-xs space-y-3">
            {!selected ? (
              <p className="text-muted-foreground">Select an audit entry to inspect before/after state.</p>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-muted-foreground truncate">
                    Req: {selected.requestId || 'N/A'}
                  </span>
                  {selected.requestId && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      onClick={() => {
                        navigator.clipboard.writeText(selected.requestId);
                        toast.success('Request ID copied');
                      }}
                    >
                      <Copy className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <div>
                  <p className="font-semibold mb-1">Before</p>
                  <pre className="bg-muted/50 rounded-lg p-2 overflow-x-auto font-mono">
                    {JSON.stringify(selected.before, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="font-semibold mb-1">After</p>
                  <pre className="bg-muted/50 rounded-lg p-2 overflow-x-auto font-mono">
                    {JSON.stringify(selected.after, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
