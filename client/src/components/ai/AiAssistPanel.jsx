import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Camera,
  Loader2,
  Sparkles,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { aiApi } from '@/api/ai';
import { useAuthStore } from '@/store/authStore';
import { getSocket } from '@/socket/socket';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const ACTIVE_JOB_KEY = 'bidflow-active-ai-job';

export function AiAssistPanel({
  assets,
  onAssetsUploaded,
  onDraftReady,
  onManualSkip,
  aiJob,
  setAiJob,
}) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [hint, setHint] = useState('');
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [activeJobId, setActiveJobId] = useState(() => localStorage.getItem(ACTIVE_JOB_KEY));
  const [stepIdx, setStepIdx] = useState(0);

  const quotaQuery = useQuery({
    queryKey: ['ai', 'quota'],
    queryFn: aiApi.getQuota,
  });

  const quota = quotaQuery.data?.quota;

  // Resume active job after refresh
  useEffect(() => {
    const savedId = localStorage.getItem(ACTIVE_JOB_KEY);
    if (savedId && !aiJob) {
      setAnalyzing(true);
      aiApi
        .getJob(savedId)
        .then((res) => {
          const j = res.job;
          if (j.status === 'succeeded' || j.status === 'blocked') {
            localStorage.removeItem(ACTIVE_JOB_KEY);
            setAiJob(j);
            setAnalyzing(false);
            if (j.result) onDraftReady(j);
          } else if (j.status === 'failed' || j.status === 'cancelled') {
            localStorage.removeItem(ACTIVE_JOB_KEY);
            setAnalyzing(false);
          }
        })
        .catch(() => {
          localStorage.removeItem(ACTIVE_JOB_KEY);
          setAnalyzing(false);
        });
    }
  }, [aiJob, onDraftReady, setAiJob]);

  // Socket + polling fallback while analyzing
  useEffect(() => {
    if (!analyzing || !activeJobId) return undefined;
    const jobId = activeJobId;

    const stepTimer = setInterval(() => {
      setStepIdx((i) => (i + 1) % 3);
    }, 1200);

    const socket = getSocket(accessToken);
    const onSocketUpdate = (payload) => {
      if (payload?.jobId !== jobId) return;
      if (['succeeded', 'blocked', 'failed', 'cancelled'].includes(payload.status)) {
        localStorage.removeItem(ACTIVE_JOB_KEY);
        setActiveJobId(null);
        setAnalyzing(false);
        if (payload.status === 'succeeded' || payload.status === 'blocked') {
          const completed = { _id: jobId, status: payload.status, result: payload.result };
          setAiJob(completed);
          if (payload.result) onDraftReady(completed);
        } else if (payload.status === 'failed') {
          toast.error('AI analysis failed — you can continue manually.');
        }
      }
    };
    socket.on('ai:job:update', onSocketUpdate);

    const pollTimer = setInterval(async () => {
      try {
        const res = await aiApi.getJob(jobId);
        const j = res.job;
        if (['succeeded', 'blocked', 'failed', 'cancelled'].includes(j.status)) {
          localStorage.removeItem(ACTIVE_JOB_KEY);
          setActiveJobId(null);
          setAnalyzing(false);
          if (j.status === 'succeeded' || j.status === 'blocked') {
            setAiJob(j);
            if (j.result) onDraftReady(j);
          } else if (j.status === 'failed') {
            toast.error('AI analysis failed — you can continue manually.');
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 800);

    return () => {
      clearInterval(stepTimer);
      clearInterval(pollTimer);
      socket.off('ai:job:update', onSocketUpdate);
    };
  }, [analyzing, activeJobId, accessToken, onDraftReady, setAiJob]);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).slice(0, 6 - assets.length);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const res = await aiApi.uploadImages(files);
      onAssetsUploaded([...assets, ...(res.assets || [])]);
      toast.success(`Uploaded ${res.assets?.length || 0} photo(s) (EXIF stripped)`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyze = async () => {
    if (assets.length === 0) {
      toast.error('Upload at least 1 photo first');
      return;
    }
    setAnalyzing(true);
    setStepIdx(0);
    try {
      const res = await aiApi.startAnalysis({
        imageIds: assets.map((a) => a._id),
        hint: hint.trim(),
      });
      localStorage.setItem(ACTIVE_JOB_KEY, res.jobId);
      setActiveJobId(res.jobId);
      quotaQuery.refetch();
    } catch (err) {
      setAnalyzing(false);
      toast.error(
        err.response?.data?.error?.message || 'AI unavailable — you can fill in manually'
      );
    }
  };

  const handleCancel = async () => {
    const jobId = localStorage.getItem(ACTIVE_JOB_KEY);
    if (!jobId) return;
    try {
      await aiApi.cancelJob(jobId);
    } catch {
      // Ignore
    }
    localStorage.removeItem(ACTIVE_JOB_KEY);
    setAnalyzing(false);
    toast.info('AI analysis cancelled');
  };

  const progressSteps = [
    'Looking at your photos...',
    'Checking category templates...',
    'Drafting your listing...',
  ];

  const flags = aiJob?.result?.flags;
  const photoTips = aiJob?.result?.photoTips || [];

  return (
    <Card className="border-primary/30 bg-primary/[0.02]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="h-5 w-5 text-primary" />
              Photos & AI Listing Assistant
            </CardTitle>
            <CardDescription>
              Upload item photos to generate an editable draft. Nothing is published without your review.
            </CardDescription>
          </div>
          {quota && (
            <Badge variant="outline">
              {quota.enabled
                ? `${quota.remainingToday}/${quota.dailyLimit} AI analyses left today`
                : 'AI Disabled'}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-background px-4 py-2.5 cursor-pointer hover:bg-accent/50 transition">
            <UploadCloud className="h-4 w-4 text-primary" />
            <span>{uploading ? 'Uploading...' : 'Select Photos'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={uploading || analyzing}
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
            />
          </label>
          <label className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 cursor-pointer hover:bg-accent/50 transition sm:hidden">
            <Camera className="h-4 w-4 text-primary" />
            <span>Take Photo</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={uploading || analyzing}
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
            />
          </label>
        </div>

        {assets.some((a) => a.flags?.lowQuality) && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Tip: One or more photos look low-resolution. Adding a sharper close-up helps buyers and AI.
          </p>
        )}

        <div className="space-y-1.5">
          <label htmlFor="ai-hint" className="block text-xs font-medium">
            Optional hint (anything the photos don&apos;t show)
          </label>
          <Input
            id="ai-hint"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            maxLength={200}
            placeholder="e.g. Includes original box and charger, minor scratch on back"
            disabled={analyzing}
          />
        </div>

        {analyzing ? (
          <div className="rounded-xl border border-primary/30 bg-background p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <div>
                <p className="font-medium">{progressSteps[stepIdx]}</p>
                <p className="text-xs text-muted-foreground">Resilient to page refresh</p>
              </div>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={handleCancel}>
              <XCircle className="h-4 w-4 mr-1" />
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={
                uploading ||
                assets.length === 0 ||
                (quota && (!quota.enabled || quota.remainingToday <= 0 || quota.budgetExhausted))
              }
              onClick={handleAnalyze}
            >
              <Sparkles className="h-4 w-4 mr-1.5" />
              Analyze with AI
            </Button>
            <Button type="button" variant="outline" onClick={onManualSkip}>
              Fill in manually
            </Button>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          Privacy notice: Uploaded photos (with EXIF/GPS stripped) are sent to an AI provider to draft your listing.
        </p>

        {/* Safety & Photo Coach Warnings */}
        {flags && (flags.prohibited || flags.multipleItems || flags.noItem || flags.possibleFace || flags.possibleDocument) && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1 text-xs">
            {flags.prohibited && (
              <p className="font-semibold text-destructive flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" />
                This item may not be allowed on BidFlow. Please review policy before publishing.
              </p>
            )}
            {flags.multipleItems && (
              <p>Multiple distinct items detected. Confirm this is a bundle or split into separate listings.</p>
            )}
            {flags.noItem && (
              <p>No clear sellable item detected. Please upload a clearer photo of the item.</p>
            )}
            {(flags.possibleFace || flags.possibleDocument) && (
              <p>Privacy notice: A face or document/screen may be visible. Consider replacing that photo.</p>
            )}
          </div>
        )}

        {photoTips.length > 0 && (
          <div className="rounded-xl bg-muted/50 p-3 text-xs space-y-1">
            <p className="font-semibold">Photo Coach Tips</p>
            {photoTips.map((tip, i) => (
              <p key={i} className="text-muted-foreground">• {tip}</p>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
