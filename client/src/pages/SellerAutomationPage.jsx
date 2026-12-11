import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Layers,
  Lock,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { automationApi } from '@/api/automation';
import { BulkImportWizard } from '@/components/automation/BulkImportWizard';
import { SchedulesTab } from '@/components/automation/SchedulesTab';
import { ApiWebhooksTab } from '@/components/automation/ApiWebhooksTab';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function SellerAutomationPage() {
  const queryClient = useQueryClient();

  const statusQuery = useQuery({
    queryKey: ['automation', 'status'],
    queryFn: automationApi.getStatus,
  });

  const statusData = statusQuery.data;
  const unlocked =
    statusData &&
    statusData.sellerStatus === 'approved' &&
    statusData.emailVerified &&
    ((statusData.automationTier || 0) >= 1 || statusData.isHouseAccount);

  const historyQuery = useQuery({
    queryKey: ['automation', 'imports'],
    enabled: Boolean(unlocked),
    queryFn: () => automationApi.listImports({ limit: 20 }),
  });

  const handleRollback = async (batchId) => {
    try {
      const res = await automationApi.rollbackBatch(batchId);
      await queryClient.invalidateQueries({ queryKey: ['automation'] });
      toast.success(`Rolled back ${res.rolledBackCount} listing(s)`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Rollback failed');
    }
  };

  if (statusQuery.isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10">
        <p className="text-sm text-muted-foreground">Loading Seller Automation Hub...</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold flex items-center gap-2">
            <Layers className="h-6 w-6 text-primary" />
            Seller Automation Hub
          </h1>
          <p className="text-sm text-muted-foreground">
            Bulk CSV/JSON imports, drip schedules, API keys, and usage quotas
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant={unlocked ? 'default' : 'secondary'}>
            {statusData?.isHouseAccount ? 'House Account' : `Tier ${statusData?.automationTier || 0}`}
          </Badge>
          {statusData?.settings?.killSwitch && (
            <Badge variant="destructive">Kill Switch Active</Badge>
          )}
        </div>
      </div>

      {statusData?.automationPausedUntil &&
        new Date(statusData.automationPausedUntil) > new Date() && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Automation is paused for your account until{' '}
              {new Date(statusData.automationPausedUntil).toLocaleString()}:{' '}
              {statusData.automationPauseReason || 'Contact support for details'}
            </span>
          </div>
        )}

      {!unlocked ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Lock className="h-5 w-5 text-muted-foreground" />
              Automation Locked (Tier {statusData?.automationTier || 0})
            </CardTitle>
            <CardDescription>
              Bulk import and automated publishing unlock once your seller account meets Tier 1 criteria.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>• Approved &amp; email-verified seller account ({statusData?.sellerStatus || 'unverified'})</p>
            <p>• Tier 1: CSV/JSON import up to 20 rows/batch, 2 batches/day</p>
            <p>• Tier 2: Up to 200 rows/batch, Seller API keys, drip schedules (≥10 completed orders, ≥4.5 rating, 30+ days active)</p>
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="import" className="space-y-4">
          <TabsList className="flex-wrap">
            <TabsTrigger value="import">Bulk Import</TabsTrigger>
            <TabsTrigger value="schedules">Schedules</TabsTrigger>
            <TabsTrigger value="api">API &amp; Webhooks</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="usage">Usage</TabsTrigger>
          </TabsList>

          <TabsContent value="import">
            <BulkImportWizard
              statusData={statusData}
              onBatchCompleted={() => queryClient.invalidateQueries({ queryKey: ['automation'] })}
            />
          </TabsContent>

          <TabsContent value="schedules">
            <SchedulesTab />
          </TabsContent>

          <TabsContent value="api">
            <ApiWebhooksTab statusData={statusData} />
          </TabsContent>

          <TabsContent value="history">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Import History</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Source</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Created / Updated / Invalid</th>
                        <th className="py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(historyQuery.data?.batches || []).map((b) => (
                        <tr key={b._id} className="border-b last:border-0">
                          <td className="py-2 pr-3">{new Date(b.createdAt).toLocaleString()}</td>
                          <td className="py-2 pr-3 uppercase">{b.source}</td>
                          <td className="py-2 pr-3">
                            <Badge variant={b.status === 'failed' ? 'destructive' : 'secondary'}>
                              {b.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {b.stats?.created || 0} / {b.stats?.updated || 0} / {b.stats?.invalid || 0}
                          </td>
                          <td className="py-2">
                            {['completed', 'partially_completed'].includes(b.status) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => handleRollback(b._id)}
                              >
                                <RotateCcw className="h-3 w-3 mr-1" />
                                Rollback
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {(historyQuery.data?.batches || []).length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-muted-foreground">
                            No import batches yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="usage">
            <div className="grid sm:grid-cols-3 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Rows Submitted Today</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">
                    {statusData?.usageToday?.rowsSubmitted || 0} / {statusData?.tierConfig?.dailyRowsQuota || 0}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Listings Created Today</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">
                    {statusData?.usageToday?.listingsCreated || 0}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Approved Automated Listings</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">
                    {statusData?.automationStats?.approvedAutomatedListings || 0}
                  </CardTitle>
                </CardHeader>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
