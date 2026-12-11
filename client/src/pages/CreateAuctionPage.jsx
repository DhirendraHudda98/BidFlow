import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  HelpCircle,
  MoveLeft,
  MoveRight,
  RefreshCw,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { auctionsApi } from '@/api/auctions';
import { aiApi } from '@/api/ai';
import apiClient from '@/api/client';
import { usePermissions } from '@/hooks/usePermissions';
import { AiAssistPanel } from '@/components/ai/AiAssistPanel';
import { PriceAdvisorCard } from '@/components/ai/PriceAdvisorCard';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MarkdownEditor } from '@/components/MarkdownEditor';
import { ImageCropModal } from '@/components/ImageCropModal';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AuctionCard } from '@/components/AuctionCard';

const DRAFT_KEY = 'bidflow-auction-draft';
const STEPS = ['Details', 'Images', 'Pricing & Schedule', 'Review'];
const CATEGORIES = [
  'Cameras',
  'Watches',
  'Sneakers',
  'Guitars/Instruments',
  'Consoles/Games',
  'Phones',
  'Collectibles',
  'Books',
  'Electronics',
  'Art',
  'Fashion',
  'Vehicles',
  'Other',
];

function toLocalDatetimeValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

const wizardSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(140),
  category: z.string().min(2),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
  startPrice: z.coerce.number().positive('Start price must be positive'),
  minIncrement: z.coerce.number().positive('Increment must be positive'),
  reservePrice: z.string().optional(),
  startsAt: z.string().min(1, 'Start time required'),
  endsAt: z.string().min(1, 'End time required'),
});

export function CreateAuctionPage() {
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canPublish = can('listing:publish');
  const canDraft = can('listing:draft');
  const [step, setStep] = useState(0);
  const [images, setImages] = useState([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [template, setTemplate] = useState(null);
  const [attributes, setAttributes] = useState({});
  const [condition, setCondition] = useState('good');
  const [tagsInput, setTagsInput] = useState('');
  const [uploadedAssets, setUploadedAssets] = useState([]);
  const [cropCandidate, setCropCandidate] = useState(null);
  const [aiJob, setAiJob] = useState(null);
  const [aiTone, setAiTone] = useState('concise');
  const [regenBusy, setRegenBusy] = useState('');
  const [accuracyConfirmed, setAccuracyConfirmed] = useState(false);
  const [livePricing, setLivePricing] = useState(null);

  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const savedDraft = (() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(wizardSchema),
    defaultValues: savedDraft?.values || {
      title: '',
      category: 'Electronics',
      description: '',
      startPrice: 50,
      minIncrement: 5,
      reservePrice: '',
      startsAt: toLocalDatetimeValue(now),
      endsAt: toLocalDatetimeValue(tomorrow),
    },
  });

  useEffect(() => {
    if (savedDraft?.images) setImages(savedDraft.images);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const watched = watch();

  useEffect(() => {
    if (!watched.category) return undefined;
    let active = true;
    apiClient
      .get(`/categories/${encodeURIComponent(watched.category)}/template`)
      .then((res) => {
        if (active) setTemplate(res.data?.template || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [watched.category]);

  useEffect(() => {
    if (step !== 2 || !watched.category) return undefined;
    let active = true;
    aiApi
      .getPriceSuggestion({
        category: watched.category,
        brand: attributes?.brand || '',
        model: attributes?.model || '',
      })
      .then((res) => {
        if (active) setLivePricing(res.pricing || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [step, watched.category, attributes?.brand, attributes?.model]);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ values: watched, images }));
    } catch {
      // Ignore storage quota errors
    }
  }, [watched, images]);

  const uploadFiles = async (files) => {
    if (files.length === 0) return;

    setUploading(true);
    setUploadProgress(15);
    try {
      const sig = await auctionsApi.signUpload();
      const uploaded = [];
      for (let i = 0; i < files.length; i += 1) {
        const fd = new FormData();
        fd.append('file', files[i]);
        fd.append('api_key', sig.apiKey);
        fd.append('timestamp', String(sig.timestamp));
        fd.append('signature', sig.signature);
        fd.append('folder', sig.folder);

        const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
          method: 'POST',
          body: fd,
        });
        if (!res.ok) throw new Error('Cloudinary upload failed');
        const json = await res.json();
        uploaded.push(json.secure_url);
        setUploadProgress(Math.round(((i + 1) / files.length) * 100));
      }
      setImages((prev) => [...prev, ...uploaded]);
      toast.success(`Uploaded ${uploaded.length} image(s)`);
    } catch (err) {
      toast.error(
        err.response?.data?.error?.message ||
          'Cloudinary not configured — add an image URL below instead'
      );
    } finally {
      setUploading(false);
      setTimeout(() => setUploadProgress(0), 600);
    }
  };

  const onDrop = async (acceptedFiles) => {
    const files = acceptedFiles.slice(0, 8 - images.length);
    if (files.length === 0) return;

    if (files.length === 1) {
      const file = files[0];
      const objectUrl = URL.createObjectURL(file);
      setCropCandidate({ url: objectUrl, file });
      return;
    }

    await uploadFiles(files);
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': [] },
    maxFiles: 8,
    disabled: uploading,
  });

  const addImageUrl = () => {
    if (!imageUrlInput.trim()) return;
    try {
      new URL(imageUrlInput.trim());
      setImages((prev) => [...prev.slice(0, 7), imageUrlInput.trim()]);
      setImageUrlInput('');
    } catch {
      toast.error('Please enter a valid URL');
    }
  };

  const moveImage = (idx, dir) => {
    setImages((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const nextStep = async () => {
    if (step === 0) {
      const valid = await trigger(['title', 'category', 'description']);
      if (!valid) return;
    }
    if (step === 2) {
      const valid = await trigger(['startPrice', 'minIncrement', 'startsAt', 'endsAt']);
      if (!valid) return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submitListing = async (values, isDraft = false) => {
    setSubmitting(true);
    try {
      const payload = {
        title: values.title,
        description: values.description,
        category: values.category,
        attributes,
        condition,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 15),
        images,
        imageHashes: uploadedAssets.map((a) => a.phash).filter(Boolean),
        ...(aiJob?._id ? { aiAssist: { jobId: aiJob._id }, sellerAccuracyConfirmed: accuracyConfirmed } : {}),
        startPrice: Number(values.startPrice),
        minIncrement: Number(values.minIncrement),
        reservePrice: values.reservePrice ? Number(values.reservePrice) : null,
        startsAt: new Date(values.startsAt).toISOString(),
        endsAt: new Date(values.endsAt).toISOString(),
        isDraft,
      };
      const { auction } = await auctionsApi.create(payload);
      localStorage.removeItem(DRAFT_KEY);
      toast.success(isDraft ? 'Draft saved!' : 'Auction published!');
      navigate(isDraft ? '/dashboard' : `/auctions/${auction._id}`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to create auction');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = (values) => submitListing(values, false);

  const previewAuction = {
    _id: 'preview',
    title: watched.title || 'Your Auction Title',
    category: watched.category || 'Electronics',
    images,
    currentPrice: Number(watched.startPrice) || 50,
    bidCount: 0,
    status: new Date(watched.startsAt) <= new Date() ? 'live' : 'scheduled',
    startsAt: watched.startsAt,
    endsAt: watched.endsAt,
  };

  const handleAssetsUploaded = useCallback((nextAssets) => {
    setUploadedAssets(nextAssets);
    setImages(nextAssets.map((a) => a.url));
  }, []);

  const handleDraftReady = useCallback(
    (job) => {
      const d = job?.result?.draft;
      if (!d) return;
      if (d.title) setValue('title', d.title, { shouldValidate: true });
      if (d.category) setValue('category', d.category, { shouldValidate: true });
      if (d.description) setValue('description', d.description, { shouldValidate: true });
      if (d.condition) setCondition(d.condition);
      if (d.attributes) setAttributes(d.attributes);
      if (Array.isArray(d.tags)) setTagsInput(d.tags.join(', '));
      toast.success('AI draft ready — review and edit before publishing.');
    },
    [setValue]
  );

  const handleRegenerate = async (field) => {
    if (!aiJob?._id) return;
    setRegenBusy(field);
    try {
      const res = await aiApi.regenerateField(aiJob._id, {
        field,
        tone: aiTone,
        currentDraft: {
          title: watched.title,
          category: watched.category,
          condition,
          description: watched.description,
        },
      });
      if (field === 'title' && res.value) setValue('title', res.value, { shouldValidate: true });
      if (field === 'description' && res.value)
        setValue('description', res.value, { shouldValidate: true });
      if (field === 'tags' && Array.isArray(res.value)) setTagsInput(res.value.join(', '));
      toast.success(`Regenerated ${field}`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not regenerate field');
    } finally {
      setRegenBusy('');
    }
  };

  const renderAiMeta = (fieldKey, onRevert) => {
    if (!aiJob?.result) return null;
    const score = aiJob.result.confidence?.[fieldKey];
    const evidence = aiJob.result.evidence?.[fieldKey];
    const level = score >= 0.8 ? 'High' : score >= 0.5 ? 'Medium' : 'Low';
    return (
      <span className="inline-flex items-center gap-1.5 ml-2">
        <Badge variant="secondary" className="text-[10px]">
          AI suggested · {level}
        </Badge>
        {evidence && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Why?">
                <HelpCircle className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{evidence}</TooltipContent>
          </Tooltip>
        )}
        {onRevert && (
          <button
            type="button"
            onClick={onRevert}
            className="text-muted-foreground hover:text-foreground text-[11px] inline-flex items-center gap-0.5"
            title="Revert to AI suggestion"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </span>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div>
        <h1 className="fluid-h2 font-bold">Create New Auction</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Drafts autosave locally. Complete all 4 steps to publish.
        </p>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-4 gap-2">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => idx < step && setStep(idx)}
            className={`flex items-center gap-2 p-3 rounded-2xl border text-left transition ${
              idx === step
                ? 'border-primary bg-primary/10 text-primary'
                : idx < step
                ? 'border-success/40 bg-success/10 text-success'
                : 'border-border bg-card text-muted-foreground'
            }`}
          >
            <span className="h-6 w-6 rounded-full border border-current grid place-items-center text-xs font-bold shrink-0">
              {idx < step ? <Check className="h-3.5 w-3.5" /> : idx + 1}
            </span>
            <span className="text-xs font-semibold truncate">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form onSubmit={handleSubmit(onSubmit)} className="lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>{STEPS[step]}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {step === 0 && (
                <>
                  {canDraft && (
                    <AiAssistPanel
                      assets={uploadedAssets}
                      onAssetsUploaded={handleAssetsUploaded}
                      onDraftReady={handleDraftReady}
                      onManualSkip={() => document.getElementById('title')?.focus()}
                      aiJob={aiJob}
                      setAiJob={setAiJob}
                    />
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center flex-wrap">
                        <Label htmlFor="title">Title</Label>
                        {renderAiMeta('title', () => {
                          if (aiJob?.result?.draft?.title) {
                            setValue('title', aiJob.result.draft.title, { shouldValidate: true });
                          }
                        })}
                      </div>
                      {aiJob?._id && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={regenBusy === 'title'}
                          onClick={() => handleRegenerate('title')}
                        >
                          <RefreshCw className={`h-3 w-3 mr-1 ${regenBusy === 'title' ? 'animate-spin' : ''}`} />
                          Regenerate
                        </Button>
                      )}
                    </div>
                    <Input
                      id="title"
                      placeholder="Vintage Mechanical Watch"
                      className="mt-1.5"
                      {...register('title')}
                    />
                    {errors.title && (
                      <p className="text-xs text-destructive mt-1">{errors.title.message}</p>
                    )}
                  </div>

                  <div>
                    <Label htmlFor="category">Category</Label>
                    <select
                      id="category"
                      {...register('category')}
                      className="mt-1.5 flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label htmlFor="condition">Condition</Label>
                    <select
                      id="condition"
                      value={condition}
                      onChange={(e) => setCondition(e.target.value)}
                      className="mt-1.5 flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm capitalize"
                    >
                      {(template?.conditionScale || ['new', 'like_new', 'good', 'fair', 'for_parts']).map(
                        (c) => (
                          <option key={c} value={c}>
                            {c.replace('_', ' ')}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  {template?.attributes?.length > 0 && (
                    <div className="rounded-2xl border border-border/70 p-4 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {template.categoryName} Specifications
                      </p>
                      <div className="grid sm:grid-cols-2 gap-3">
                        {template.attributes.map((attr) => (
                          <div key={attr.key}>
                            <Label htmlFor={`attr-${attr.key}`} className="text-xs">
                              {attr.label}
                              {attr.unit ? ` (${attr.unit})` : ''}
                            </Label>
                            {attr.type === 'enum' ? (
                              <select
                                id={`attr-${attr.key}`}
                                value={attributes[attr.key] || ''}
                                onChange={(e) =>
                                  setAttributes((prev) => ({ ...prev, [attr.key]: e.target.value }))
                                }
                                className="mt-1 flex h-9 w-full rounded-xl border border-input bg-card px-3 text-sm"
                              >
                                <option value="">Select...</option>
                                {(attr.options || []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : attr.type === 'boolean' ? (
                              <label className="mt-2 flex items-center gap-2 text-sm cursor-pointer">
                                <input
                                  id={`attr-${attr.key}`}
                                  type="checkbox"
                                  checked={Boolean(attributes[attr.key])}
                                  onChange={(e) =>
                                    setAttributes((prev) => ({
                                      ...prev,
                                      [attr.key]: e.target.checked,
                                    }))
                                  }
                                  className="accent-primary"
                                />
                                <span>Yes</span>
                              </label>
                            ) : (
                              <Input
                                id={`attr-${attr.key}`}
                                type={attr.type === 'number' ? 'number' : 'text'}
                                value={attributes[attr.key] ?? ''}
                                onChange={(e) =>
                                  setAttributes((prev) => ({
                                    ...prev,
                                    [attr.key]:
                                      attr.type === 'number' && e.target.value !== ''
                                        ? Number(e.target.value)
                                        : e.target.value,
                                  }))
                                }
                                className="mt-1 h-9"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <Label htmlFor="tags">Tags (comma-separated)</Label>
                    <Input
                      id="tags"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="vintage, mechanical, collector"
                      className="mt-1.5"
                    />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center flex-wrap">
                        <Label htmlFor="description">Description</Label>
                        {renderAiMeta('description', () => {
                          if (aiJob?.result?.draft?.description) {
                            setValue('description', aiJob.result.draft.description, {
                              shouldValidate: true,
                            });
                          }
                        })}
                      </div>
                      {aiJob?._id && (
                        <div className="flex items-center gap-2">
                          <select
                            aria-label="Description tone"
                            value={aiTone}
                            onChange={(e) => setAiTone(e.target.value)}
                            className="h-7 rounded-lg border border-input bg-card px-2 text-xs"
                          >
                            <option value="concise">Concise</option>
                            <option value="detailed">Detailed</option>
                            <option value="friendly">Friendly</option>
                          </select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={regenBusy === 'description'}
                            onClick={() => handleRegenerate('description')}
                          >
                            <RefreshCw
                              className={`h-3 w-3 mr-1 ${regenBusy === 'description' ? 'animate-spin' : ''}`}
                            />
                            Regenerate
                          </Button>
                        </div>
                      )}
                    </div>
                    <MarkdownEditor
                      id="description"
                      rows={5}
                      value={watched.description || ''}
                      onChange={(val) => setValue('description', val, { shouldValidate: true })}
                      placeholder="Condition, provenance, included accessories..."
                    />
                    <p className="text-[11px] text-muted-foreground text-right mt-1">
                      {(watched.description || '').length}/5000
                    </p>
                    {errors.description && (
                      <p className="text-xs text-destructive mt-1">{errors.description.message}</p>
                    )}
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div
                    {...getRootProps()}
                    className={`flex flex-col items-center justify-center gap-2 p-8 rounded-2xl border-2 border-dashed cursor-pointer transition ${
                      isDragActive ? 'border-primary bg-primary/5' : 'border-border hover:border-primary'
                    }`}
                  >
                    <input {...getInputProps()} />
                    <UploadCloud className="h-8 w-8 text-primary" />
                    <p className="text-sm font-medium">
                      {uploading
                        ? `Uploading… ${uploadProgress}%`
                        : 'Drag & drop images here, or click to select'}
                    </p>
                    <p className="text-xs text-muted-foreground">Up to 8 images (Cloudinary signed)</p>
                  </div>

                  {uploadProgress > 0 && (
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Input
                      type="url"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      placeholder="Or paste an image URL (https://...)"
                    />
                    <Button type="button" variant="outline" onClick={addImageUrl}>
                      Add URL
                    </Button>
                  </div>

                  {images.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {images.map((url, idx) => (
                        <div
                          key={url + idx}
                          className="relative rounded-2xl overflow-hidden border border-border bg-muted aspect-square group"
                        >
                          <img src={url} alt="" className="w-full h-full object-cover" />
                          {idx === 0 && (
                            <span className="absolute top-1.5 left-1.5 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground shadow">
                              Cover
                            </span>
                          )}
                          <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => moveImage(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 rounded-full bg-black/70 text-white disabled:opacity-30"
                              aria-label="Move left"
                            >
                              <MoveLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 rounded-full bg-destructive text-white"
                              aria-label="Remove image"
                            >
                              <X className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveImage(idx, 1)}
                              disabled={idx === images.length - 1}
                              className="p-1 rounded-full bg-black/70 text-white disabled:opacity-30"
                              aria-label="Move right"
                            >
                              <MoveRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {step === 2 && (
                <>
                  <PriceAdvisorCard
                    pricing={livePricing || aiJob?.result?.pricing}
                    onApply={(s) => {
                      setValue('startPrice', s.startPrice, { shouldValidate: true });
                      setValue('minIncrement', s.minIncrement, { shouldValidate: true });
                      if (s.reservePrice) {
                        setValue('reservePrice', String(s.reservePrice), { shouldValidate: true });
                      }
                      if (s.durationDays) {
                        const start = watched.startsAt ? new Date(watched.startsAt) : new Date();
                        const end = new Date(start.getTime() + s.durationDays * 24 * 60 * 60 * 1000);
                        setValue('endsAt', toLocalDatetimeValue(end), { shouldValidate: true });
                      }
                      toast.success('Applied comparable sales pricing suggestion');
                    }}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <Label htmlFor="startPrice">Start Price ($)</Label>
                      <Input
                        id="startPrice"
                        type="number"
                        step="0.01"
                        className="mt-1.5"
                        {...register('startPrice')}
                      />
                      {errors.startPrice && (
                        <p className="text-xs text-destructive mt-1">{errors.startPrice.message}</p>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="minIncrement">Min Increment ($)</Label>
                      <Input
                        id="minIncrement"
                        type="number"
                        step="0.01"
                        className="mt-1.5"
                        {...register('minIncrement')}
                      />
                      {errors.minIncrement && (
                        <p className="text-xs text-destructive mt-1">{errors.minIncrement.message}</p>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="reservePrice">Reserve Price (optional)</Label>
                      <Input
                        id="reservePrice"
                        type="number"
                        step="0.01"
                        className="mt-1.5"
                        {...register('reservePrice')}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="startsAt">Starts At</Label>
                      <Input
                        id="startsAt"
                        type="datetime-local"
                        className="mt-1.5"
                        {...register('startsAt')}
                      />
                    </div>
                    <div>
                      <Label htmlFor="endsAt">Ends At</Label>
                      <Input
                        id="endsAt"
                        type="datetime-local"
                        className="mt-1.5"
                        {...register('endsAt')}
                      />
                    </div>
                  </div>
                </>
              )}

              {step === 3 && (
                <div className="space-y-4 text-sm">
                  <div className="rounded-2xl bg-muted/60 p-4 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Title</span>
                      <span className="font-semibold">{watched.title}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Category</span>
                      <Badge variant="secondary">{watched.category}</Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Start / Increment</span>
                      <span className="font-semibold tabular-nums">
                        ${watched.startPrice} (+${watched.minIncrement})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Images</span>
                      <span>{images.length} attached</span>
                    </div>
                  </div>

                  {aiJob && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-primary/40 bg-primary/5 p-3.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={accuracyConfirmed}
                        onChange={(e) => setAccuracyConfirmed(e.target.checked)}
                        className="mt-0.5 accent-primary"
                      />
                      <span className="text-xs">
                        I confirm the details are accurate and I have the right to sell this item.
                      </span>
                    </label>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  disabled={step === 0}
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>

                {step < STEPS.length - 1 ? (
                  <Button type="button" onClick={nextStep}>
                    Next <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {canDraft && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={submitting || uploading}
                        onClick={handleSubmit((vals) => submitListing(vals, true))}
                      >
                        Save as Draft
                      </Button>
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span>
                          <Button
                            type="submit"
                            disabled={
                              !canPublish ||
                              submitting ||
                              uploading ||
                              (Boolean(aiJob) && !accuracyConfirmed)
                            }
                          >
                            {submitting ? 'Publishing…' : 'Publish Auction'}
                          </Button>
                        </span>
                      </TooltipTrigger>
                      {!canPublish && (
                        <TooltipContent>
                          Complete seller verification to publish.{' '}
                          <Link to="/seller/onboarding" className="underline font-semibold">
                            Go to onboarding
                          </Link>
                        </TooltipContent>
                      )}
                    </Tooltip>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </form>

        {/* Live Card Preview */}
        <div className="lg:col-span-4 lg:sticky lg:top-20 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Live Card Preview
            </p>
            {condition && (
              <Badge variant="outline" className="text-[10px] capitalize">
                {condition.replace('_', ' ')}
              </Badge>
            )}
          </div>
          <AuctionCard auction={previewAuction} />
          <p className="text-[11px] text-muted-foreground">
            Updates live as you edit details, apply AI drafts, or reorder photos.
          </p>
        </div>
      </div>

      <ImageCropModal
        open={Boolean(cropCandidate)}
        imageSrc={cropCandidate?.url}
        fileName={cropCandidate?.file?.name || 'cropped.jpg'}
        onCancel={() => {
          if (cropCandidate?.url) URL.revokeObjectURL(cropCandidate.url);
          setCropCandidate(null);
        }}
        onConfirm={async (croppedFile) => {
          if (cropCandidate?.url) URL.revokeObjectURL(cropCandidate.url);
          setCropCandidate(null);
          await uploadFiles([croppedFile]);
        }}
      />
    </div>
  );
}
