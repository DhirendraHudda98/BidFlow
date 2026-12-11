import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  UploadCloud,
} from 'lucide-react';
import { automationApi } from '@/api/automation';
import { getSocket } from '@/socket/socket';
import { useAuthStore } from '@/store/authStore';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const WIZARD_STEPS = [
  'Upload',
  'Map Columns',
  'Validate',
  'Options',
  'Review & Confirm',
  'Results',
];

const TARGET_FIELDS = [
  'externalId',
  'title',
  'description',
  'category',
  'condition',
  'startPrice',
  'reservePrice',
  'minIncrement',
  'durationHours',
  'images',
  'tags',
];

export function BulkImportWizard({ statusData, onBatchCompleted }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [step, setStep] = useState(0);
  const [templateCat, setTemplateCat] = useState('Cameras');
  const [busy, setBusy] = useState(false);

  const [batch, setBatch] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [mapping, setMapping] = useState({});
  const [rows, setRows] = useState([]);
  const [rowFilter, setRowFilter] = useState('');
  const [editingRow, setEditingRow] = useState(null);

  const [mode, setMode] = useState('draft');
  const [duplicatePolicy, setDuplicatePolicy] = useState('update');
  const [pricePct, setPricePct] = useState('100');
  const [aiEnrich, setAiEnrich] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState({ processed: 0, total: 0 });

  useEffect(() => {
    if (!batch?._id || !accessToken) return undefined;
    const socket = getSocket(accessToken);
    const onProgress = (payload) => {
      if (payload?.batchId === batch._id) {
        setProgress({ processed: payload.processed, total: payload.total });
      }
    };
    socket.on('automation:batch:progress', onProgress);
    return () => socket.off('automation:batch:progress', onProgress);
  }, [batch?._id, accessToken]);

  const loadRows = async (batchId, filterStatus = '') => {
    const res = await automationApi.listRows(batchId, {
      status: filterStatus || undefined,
      limit: 50,
    });
    setRows(res.rows || []);
  };

  const handleFileUpload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await automationApi.uploadImport({ file });
      setBatch(res.batch);
      setHeaders(res.headers || Object.keys(res.batch?.mapping || {}));
      setMapping(res.batch?.mapping || {});
      await loadRows(res.batch._id);
      toast.success(`Uploaded ${res.batch.stats?.total || 0} rows`);
      setStep(1);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Import upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRevalidate = async (nextStep = 2) => {
    if (!batch?._id) return;
    setBusy(true);
    try {
      const res = await automationApi.revalidate(batch._id, {
        mapping,
        priceRules: Number(pricePct) !== 100 ? { pct: Number(pricePct) } : {},
      });
      setBatch(res.batch);
      await loadRows(res.batch._id, rowFilter);
      setStep(nextStep);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRowFix = async (rowId) => {
    if (!editingRow) return;
    setBusy(true);
    try {
      const res = await automationApi.updateRow(batch._id, rowId, editingRow.raw);
      setBatch((prev) => ({ ...prev, stats: res.stats }));
      setEditingRow(null);
      await loadRows(batch._id, rowFilter);
      toast.success('Row updated and revalidated');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Row update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleProcess = async () => {
    if (!batch?._id) return;
    setBusy(true);
    setStep(5);
    try {
      const res = await automationApi.processBatch(batch._id);
      setBatch(res.batch);
      await loadRows(res.batch._id);
      toast.success(`Import ${res.batch.status}`);
      onBatchCompleted?.();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Batch processing failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!batch?._id) return;
    setBusy(true);
    try {
      const res = await automationApi.rollbackBatch(batch._id);
      setBatch(res.batch);
      await loadRows(res.batch._id);
      toast.success(`Rolled back ${res.rolledBackCount} listing(s)`);
      onBatchCompleted?.();
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Rollback failed');
    } finally {
      setBusy(false);
    }
  };

  const tierCfg = statusData?.tierConfig || {};

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-primary" />
              Bulk Import Wizard
            </CardTitle>
            <CardDescription>
              Step {step + 1} of {WIZARD_STEPS.length}: {WIZARD_STEPS[step]}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {WIZARD_STEPS.map((label, idx) => (
              <Badge key={label} variant={idx === step ? 'default' : 'outline'} className="text-[11px]">
                {idx + 1}. {label}
              </Badge>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Step 0: Upload */}
        {step === 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-3">
              <Label htmlFor="tpl-cat" className="text-xs">
                Category CSV Template:
              </Label>
              <select
                id="tpl-cat"
                value={templateCat}
                onChange={(e) => setTemplateCat(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                {['Cameras', 'Watches', 'Sneakers', 'Guitars/Instruments', 'Consoles/Games', 'Phones', 'Collectibles', 'Books', 'Other'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <a
                href={automationApi.getTemplateCsvUrl(templateCat)}
                download
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                Download template
              </a>
            </div>

            <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/40 bg-primary/[0.02] p-10 cursor-pointer hover:bg-primary/[0.05] transition">
              {busy ? (
                <Loader2 className="h-8 w-8 animate-spin text-primary mb-2" />
              ) : (
                <UploadCloud className="h-8 w-8 text-primary mb-2" />
              )}
              <span className="text-sm font-medium">
                {busy ? 'Parsing & validating...' : 'Drop CSV or JSON file here, or click to browse'}
              </span>
              <span className="text-xs text-muted-foreground mt-1">
                Max {tierCfg.maxRowsPerBatch || 20} rows per batch · {statusData?.settings?.maxFileMB || 5} MB max
              </span>
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                disabled={busy}
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>
        )}

        {/* Step 1: Map Columns */}
        {step === 1 && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Verify how your file columns map to BidFlow listing fields.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              {headers.map((h) => (
                <div key={h} className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs">
                  <span className="font-mono font-medium truncate">{h}</span>
                  <select
                    value={mapping[h] || ''}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [h]: e.target.value }))}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Ignore</option>
                    {TARGET_FIELDS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div className="flex justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(0)}>
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button type="button" disabled={busy} onClick={() => handleRevalidate(2)}>
                Validate Rows <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: Validate */}
        {step === 2 && batch && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="secondary">Total: {batch.stats?.total || 0}</Badge>
                <Badge variant="default">Valid: {batch.stats?.valid || 0}</Badge>
                <Badge variant={batch.stats?.invalid ? 'destructive' : 'outline'}>
                  Invalid: {batch.stats?.invalid || 0}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={rowFilter}
                  onChange={async (e) => {
                    const val = e.target.value;
                    setRowFilter(val);
                    await loadRows(batch._id, val);
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">All rows</option>
                  <option value="valid">Valid only</option>
                  <option value="invalid">Invalid only</option>
                </select>
                {batch.stats?.invalid > 0 && (
                  <a
                    href={automationApi.getErrorsCsvUrl(batch._id)}
                    download
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" /> Errors CSV
                  </a>
                )}
              </div>
            </div>

            <div className="overflow-x-auto max-h-80 border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 sticky top-0">
                  <tr className="text-left border-b">
                    <th className="p-2">#</th>
                    <th className="p-2">SKU</th>
                    <th className="p-2">Title</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Errors / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r._id} className="border-b last:border-0">
                      <td className="p-2 tabular-nums">{r.rowNumber}</td>
                      <td className="p-2 font-mono">{r.externalId || '—'}</td>
                      <td className="p-2 max-w-[200px] truncate">
                        {editingRow?._id === r._id ? (
                          <Input
                            value={editingRow.raw?.title || ''}
                            onChange={(e) =>
                              setEditingRow((p) => ({
                                ...p,
                                raw: { ...p.raw, title: e.target.value },
                              }))
                            }
                            className="h-7 text-xs"
                          />
                        ) : (
                          r.normalized?.title || r.raw?.title || '—'
                        )}
                      </td>
                      <td className="p-2">
                        <Badge variant={r.status === 'invalid' ? 'destructive' : 'secondary'}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="p-2">
                        {editingRow?._id === r._id ? (
                          <div className="flex gap-1">
                            <Button size="sm" className="h-7 text-xs" onClick={() => handleSaveRowFix(r._id)}>
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditingRow(null)}>
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-destructive truncate max-w-[220px]">
                              {(r.errors || []).map((e) => e.message).join('; ') || 'OK'}
                            </span>
                            {r.status === 'invalid' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => setEditingRow(r)}
                              >
                                Fix
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button type="button" disabled={(batch.stats?.valid || 0) === 0} onClick={() => setStep(3)}>
                Next: Options <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Options */}
        {step === 3 && (
          <div className="space-y-4 text-sm">
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="import-mode" className="text-xs">Mode</Label>
                <select
                  id="import-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="draft">Save as Drafts (Safest)</option>
                  {tierCfg.allowSchedule && <option value="schedule">Queue for Schedule</option>}
                  {tierCfg.allowPublishNow && <option value="publish_now">Publish Immediately</option>}
                </select>
              </div>
              <div>
                <Label htmlFor="dup-policy" className="text-xs">Duplicate SKU Policy</Label>
                <select
                  id="dup-policy"
                  value={duplicatePolicy}
                  onChange={(e) => setDuplicatePolicy(e.target.value)}
                  className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="update">Update existing drafts</option>
                  <option value="skip">Skip existing SKUs</option>
                </select>
              </div>
              <div>
                <Label htmlFor="price-pct" className="text-xs">Price Rule (% of startPrice)</Label>
                <Input
                  id="price-pct"
                  type="number"
                  min={10}
                  max={500}
                  value={pricePct}
                  onChange={(e) => setPricePct(e.target.value)}
                  className="mt-1 h-9 text-xs"
                />
              </div>
            </div>

            {statusData?.settings?.allowAiEnrich && (
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiEnrich}
                  onChange={(e) => setAiEnrich(e.target.checked)}
                />
                Enrich missing descriptions/attributes with AI (AI-suggested fields will be marked)
              </label>
            )}

            <div className="flex justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button type="button" onClick={() => handleRevalidate(4)}>
                Review & Confirm <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Review & Confirm */}
        {step === 4 && batch && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl bg-muted/50 p-4 space-y-1.5 text-xs">
              <p><strong>Valid rows to ingest:</strong> {batch.stats?.valid || 0}</p>
              <p><strong>Invalid rows skipped:</strong> {batch.stats?.invalid || 0}</p>
              <p><strong>Mode:</strong> {mode} · <strong>Duplicate policy:</strong> {duplicatePolicy}</p>
            </div>

            <label className="flex items-start gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm all imported items comply with BidFlow policies and I have the right to list them.
              </span>
            </label>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(3)}>
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
              </Button>
              <Button type="button" disabled={!confirmed || busy} onClick={handleProcess}>
                Start Import
              </Button>
            </div>
          </div>
        )}

        {/* Step 5: Progress & Results */}
        {step === 5 && batch && (
          <div className="space-y-4 text-sm">
            {busy ? (
              <div className="flex items-center gap-3 rounded-xl border p-4">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span>
                  Processing batch... {progress.total > 0 ? `${progress.processed}/${progress.total}` : ''}
                </span>
              </div>
            ) : (
              <div className="rounded-xl border bg-muted/40 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    {batch.status === 'failed' ? (
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-primary" />
                    )}
                    Batch {batch.status}
                  </span>
                  {batch.status !== 'rolled_back' &&
                    ((batch.stats?.created || 0) > 0 || (batch.stats?.updated || 0) > 0) && (
                    <Button type="button" size="sm" variant="destructive" onClick={handleRollback}>
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      Undo Batch
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant="default">Created: {batch.stats?.created || 0}</Badge>
                  <Badge variant="secondary">Updated: {batch.stats?.updated || 0}</Badge>
                  <Badge variant="outline">Skipped: {batch.stats?.skipped || 0}</Badge>
                  <Badge variant={batch.stats?.failed ? 'destructive' : 'outline'}>
                    Failed: {batch.stats?.failed || 0}
                  </Badge>
                </div>
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setBatch(null);
                setRows([]);
                setConfirmed(false);
                setStep(0);
              }}
            >
              Start Another Import
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
