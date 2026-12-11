import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Clock, FileText, ShieldCheck, Trash2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { sellerApi } from '@/api/seller';
import { useAuthStore } from '@/store/authStore';
import { SellerStatusBadge } from '@/components/SellerStatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const profileSchema = z.object({
  displayName: z.string().trim().min(2, 'Display name required').max(80),
  bio: z.string().trim().max(600).optional().default(''),
  phone: z.string().trim().min(5, 'Phone required').max(30),
  country: z.string().trim().min(2, 'Country required').max(60),
  businessType: z.enum(['individual', 'business']).default('individual'),
  businessName: z.string().trim().max(120).optional().default(''),
  taxId: z.string().trim().max(60).optional().default(''),
  payoutPlaceholder: z.string().trim().max(120).optional().default(''),
});

const DOC_TYPES = [
  { value: 'id_front', label: 'Government ID (Front)' },
  { value: 'id_back', label: 'Government ID (Back)' },
  { value: 'selfie', label: 'Selfie with ID' },
  { value: 'address_proof', label: 'Proof of Address' },
  { value: 'business_doc', label: 'Business Registration' },
];

export function SellerOnboardingPage() {
  const user = useAuthStore((s) => s.user);
  const refreshMe = useAuthStore((s) => s.refreshMe);

  const [application, setApplication] = useState(null);
  const [docType, setDocType] = useState('id_front');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      displayName: '',
      bio: '',
      phone: '',
      country: '',
      businessType: 'individual',
      businessName: '',
      taxId: '',
      payoutPlaceholder: '',
    },
  });

  const loadData = useCallback(async () => {
    try {
      const [profRes, appRes] = await Promise.all([
        sellerApi.getProfile(),
        sellerApi.getApplication(),
      ]);
      if (profRes.sellerProfile) {
        reset({
          displayName: profRes.sellerProfile.displayName || '',
          bio: profRes.sellerProfile.bio || '',
          phone: profRes.sellerProfile.phone || '',
          country: profRes.sellerProfile.country || '',
          businessType: profRes.sellerProfile.businessType || 'individual',
          businessName: profRes.sellerProfile.businessName || '',
          taxId: profRes.sellerProfile.taxId || '',
          payoutPlaceholder: profRes.sellerProfile.payoutPlaceholder || '',
        });
      }
      setApplication(appRes.application);
    } catch {
      // Ignore if buyer hasn't switched yet
    }
  }, [reset]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (user?.sellerStatus === 'approved') {
      import('canvas-confetti').then((m) =>
        m.default({ particleCount: 45, spread: 60, disableForReducedMotion: true })
      );
    }
  }, [user?.sellerStatus]);

  const onSaveProfile = async (values) => {
    try {
      await sellerApi.updateProfile(values);
      await refreshMe();
      await loadData();
      toast.success('Seller profile saved');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to save profile');
    }
  };

  const onDrop = async (files) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const res = await sellerApi.uploadDocument(files[0], docType);
      setApplication(res.application);
      toast.success('Document uploaded securely');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    maxFiles: 1,
    disabled: uploading || !user?.emailVerified,
  });

  const handleDeleteDoc = async (docId) => {
    try {
      const res = await sellerApi.deleteDocument(docId);
      setApplication(res.application);
      toast.success('Document removed');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not remove document');
    }
  };

  const handleSubmitApp = async () => {
    setSubmitting(true);
    try {
      const res = await sellerApi.submitApplication();
      setApplication(res.application);
      await refreshMe();
      toast.success('Application submitted for review!');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    try {
      const res = await sellerApi.withdrawApplication();
      setApplication(res.application);
      await refreshMe();
      toast.success('Application withdrawn');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not withdraw');
    }
  };

  const status = user?.sellerStatus || 'unverified';
  const docs = application?.documents || [];
  const businessType = watch('businessType');

  const checklist = [
    { label: 'Verify email address', done: Boolean(user?.emailVerified) },
    { label: 'Complete seller profile', done: Boolean(user?.sellerProfile?.displayName) },
    { label: 'Upload verification documents', done: docs.length > 0 },
    { label: 'Submit for review', done: status === 'pending' || status === 'approved' },
    { label: 'Seller approved', done: status === 'approved' },
  ];

  const canEditDocs = status === 'unverified' || status === 'pending' || status === 'needs_info';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="fluid-h2 font-bold">Seller Onboarding</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Verify your identity to unlock publishing live auctions on BidFlow.
          </p>
        </div>
        <SellerStatusBadge status={status} />
      </div>

      {/* Status Explanation Banner */}
      {status === 'needs_info' && (
        <div className="rounded-2xl border border-warning/40 bg-warning/15 p-4 text-sm">
          <p className="font-semibold">Additional information requested</p>
          <p className="text-muted-foreground mt-1">
            {application?.decisionReason || 'Please update your profile or documents and resubmit.'}
          </p>
        </div>
      )}
      {status === 'rejected' && (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">Application rejected</p>
          <p className="text-muted-foreground mt-1">
            Reason: {application?.decisionReason || 'Verification requirements not met.'}
            {user?.sellerCooldownUntil &&
              ` You may reapply after ${new Date(user.sellerCooldownUntil).toLocaleDateString()}.`}
          </p>
        </div>
      )}
      {status === 'approved' && (
        <div className="rounded-2xl border border-success/40 bg-success/10 p-4 flex items-center justify-between gap-4 text-sm">
          <div>
            <p className="font-semibold text-success">You are a Verified Seller!</p>
            <p className="text-muted-foreground mt-0.5">
              You can now publish live and scheduled auctions immediately.
            </p>
          </div>
          <Button asChild>
            <Link to="/auctions/new">Publish an Auction</Link>
          </Button>
        </div>
      )}

      {/* Checklist */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-primary" /> Progress Checklist
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          {checklist.map((step, i) => (
            <div
              key={step.label}
              className={`p-3 rounded-2xl border text-xs flex items-center gap-2 ${
                step.done ? 'border-success/40 bg-success/10' : 'border-border bg-muted/30'
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full grid place-items-center font-bold shrink-0 ${
                  step.done ? 'bg-success text-success-foreground' : 'bg-muted text-muted-foreground'
                }`}
              >
                {step.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <span className="font-medium">{step.label}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Seller Profile Form */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Seller Profile</CardTitle>
            <CardDescription>
              Displayed on your listings. Editing while under review will require resubmission.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSaveProfile)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="sp-name">Display Name</Label>
                  <Input id="sp-name" className="mt-1.5" {...register('displayName')} />
                  {errors.displayName && (
                    <p className="text-xs text-destructive mt-1">{errors.displayName.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="sp-country">Country</Label>
                  <Input id="sp-country" placeholder="US / IN / UK" className="mt-1.5" {...register('country')} />
                  {errors.country && (
                    <p className="text-xs text-destructive mt-1">{errors.country.message}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="sp-phone">Phone</Label>
                  <Input id="sp-phone" className="mt-1.5" {...register('phone')} />
                  {errors.phone && (
                    <p className="text-xs text-destructive mt-1">{errors.phone.message}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="sp-btype">Business Type</Label>
                  <select
                    id="sp-btype"
                    {...register('businessType')}
                    className="mt-1.5 flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                  >
                    <option value="individual">Individual</option>
                    <option value="business">Business</option>
                  </select>
                </div>
              </div>

              {businessType === 'business' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="sp-bname">Business Name</Label>
                    <Input id="sp-bname" className="mt-1.5" {...register('businessName')} />
                  </div>
                  <div>
                    <Label htmlFor="sp-tax">Tax ID (PAN / GSTIN / VAT)</Label>
                    <Input id="sp-tax" className="mt-1.5" {...register('taxId')} />
                  </div>
                </div>
              )}

              <div>
                <Label htmlFor="sp-bio">Bio</Label>
                <Textarea id="sp-bio" rows={3} className="mt-1.5" {...register('bio')} />
              </div>

              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving…' : 'Save Seller Profile'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Document Upload & Submit */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Verification Documents</CardTitle>
            <CardDescription>
              JPG, PNG, WebP, or PDF (max 5 MB each). Stored privately; EXIF stripped automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canEditDocs && (
              <>
                <div>
                  <Label htmlFor="doc-type">Document Type</Label>
                  <select
                    id="doc-type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="mt-1.5 flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                  >
                    {DOC_TYPES.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  {...getRootProps()}
                  className={`flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed cursor-pointer transition ${
                    isDragActive ? 'border-primary bg-primary/5' : 'border-border hover:border-primary'
                  } ${!user?.emailVerified ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <input {...getInputProps()} />
                  <UploadCloud className="h-7 w-7 text-primary" />
                  <p className="text-xs font-medium text-center">
                    {uploading
                      ? 'Uploading securely…'
                      : user?.emailVerified
                      ? 'Drop file here or click to upload'
                      : 'Verify your email first to upload documents'}
                  </p>
                </div>
              </>
            )}

            {docs.length > 0 && (
              <ul className="space-y-2">
                {docs.map((doc) => (
                  <li
                    key={doc._id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border text-xs"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <FileText className="h-4 w-4 text-primary shrink-0" />
                      <div className="truncate">
                        <p className="font-semibold truncate">{doc.originalName}</p>
                        <p className="text-muted-foreground uppercase">{doc.type}</p>
                      </div>
                    </div>
                    {canEditDocs && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        onClick={() => handleDeleteDoc(doc._id)}
                        aria-label="Delete document"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="pt-2 flex flex-col gap-2">
              {(status === 'unverified' || status === 'needs_info' || status === 'rejected') && (
                <Button
                  type="button"
                  disabled={submitting || !user?.emailVerified}
                  onClick={handleSubmitApp}
                  className="w-full"
                >
                  {submitting ? 'Submitting…' : 'Submit for Review'}
                </Button>
              )}

              {(status === 'pending' || status === 'needs_info') && (
                <Button type="button" variant="outline" onClick={handleWithdraw} className="w-full">
                  <Clock className="h-4 w-4" /> Withdraw Application
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
