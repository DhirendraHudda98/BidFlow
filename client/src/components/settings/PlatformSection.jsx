import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Wrench } from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function PlatformSection() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'platform-settings'],
    queryFn: settingsApi.getPlatformSettings,
  });

  const ps = data?.platformSettings;
  const [saving, setSaving] = useState(false);

  const [antiSnipingWindowSec, setAntiSnipingWindowSec] = useState(60);
  const [antiSnipingExtensionSec, setAntiSnipingExtensionSec] = useState(60);
  const [maxExtensions, setMaxExtensions] = useState(20);
  const [minIncrementFloor, setMinIncrementFloor] = useState(1);
  const [maxAuctionDurationDays, setMaxAuctionDurationDays] = useState(30);
  const [sellerCooldownDays, setSellerCooldownDays] = useState(7);
  const [retentionApproved, setRetentionApproved] = useState(30);
  const [retentionRejected, setRetentionRejected] = useState(90);
  const [platformFeePercent, setPlatformFeePercent] = useState(5);
  const [staff2FA, setStaff2FA] = useState(false);
  const [dualControlBusiness, setDualControlBusiness] = useState(false);
  const [firstListingReview, setFirstListingReview] = useState(false);
  const [signupOpen, setSignupOpen] = useState(true);
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');

  useEffect(() => {
    if (!ps) return;
    setAntiSnipingWindowSec(ps.antiSnipingWindowSec ?? 60);
    setAntiSnipingExtensionSec(ps.antiSnipingExtensionSec ?? 60);
    setMaxExtensions(ps.maxExtensions ?? 20);
    setMinIncrementFloor(ps.minIncrementFloor ?? 1);
    setMaxAuctionDurationDays(ps.maxAuctionDurationDays ?? 30);
    setSellerCooldownDays(ps.sellerCooldownDays ?? 7);
    setRetentionApproved(ps.documentRetentionDays?.approved ?? 30);
    setRetentionRejected(ps.documentRetentionDays?.rejected ?? 90);
    setPlatformFeePercent(ps.platformFeePercent ?? 5);
    setStaff2FA(Boolean(ps.featureFlags?.staff2FA));
    setDualControlBusiness(Boolean(ps.featureFlags?.dualControlBusiness));
    setFirstListingReview(Boolean(ps.featureFlags?.firstListingReview));
    setSignupOpen(ps.featureFlags?.signupOpen ?? true);
    setMaintenanceEnabled(Boolean(ps.maintenanceMode?.enabled));
    setMaintenanceMessage(ps.maintenanceMode?.message || '');
  }, [ps]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await settingsApi.updatePlatformSettings({
        antiSnipingWindowSec: Number(antiSnipingWindowSec),
        antiSnipingExtensionSec: Number(antiSnipingExtensionSec),
        maxExtensions: Number(maxExtensions),
        minIncrementFloor: Number(minIncrementFloor),
        maxAuctionDurationDays: Number(maxAuctionDurationDays),
        sellerCooldownDays: Number(sellerCooldownDays),
        platformFeePercent: Number(platformFeePercent),
        documentRetentionDays: {
          approved: Number(retentionApproved),
          rejected: Number(retentionRejected),
        },
        featureFlags: {
          staff2FA,
          dualControlBusiness,
          firstListingReview,
          signupOpen,
        },
        maintenanceMode: {
          enabled: maintenanceEnabled,
          message: maintenanceMessage.trim(),
        },
        version: ps?.version,
      });
      queryClient.setQueryData(['admin', 'platform-settings'], updated);
      toast.success('Platform settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to save platform settings');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading platform settings...</p>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-primary" />
            Auction & Moderation Rules
          </CardTitle>
          <CardDescription>
            Global defaults and safety limits across BidFlow (Admin only).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-3 gap-4 text-sm">
          <div>
            <label htmlFor="ps-snipe-win" className="block font-medium mb-1">
              Anti-Sniping Window (sec)
            </label>
            <Input
              id="ps-snipe-win"
              type="number"
              min={10}
              max={600}
              value={antiSnipingWindowSec}
              onChange={(e) => setAntiSnipingWindowSec(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-snipe-ext" className="block font-medium mb-1">
              Extension Duration (sec)
            </label>
            <Input
              id="ps-snipe-ext"
              type="number"
              min={10}
              max={600}
              value={antiSnipingExtensionSec}
              onChange={(e) => setAntiSnipingExtensionSec(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-max-ext" className="block font-medium mb-1">
              Max Extensions
            </label>
            <Input
              id="ps-max-ext"
              type="number"
              min={0}
              max={100}
              value={maxExtensions}
              onChange={(e) => setMaxExtensions(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-inc-floor" className="block font-medium mb-1">
              Min Increment Floor ($)
            </label>
            <Input
              id="ps-inc-floor"
              type="number"
              min={0.01}
              step="0.01"
              value={minIncrementFloor}
              onChange={(e) => setMinIncrementFloor(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-max-days" className="block font-medium mb-1">
              Max Auction Duration (days)
            </label>
            <Input
              id="ps-max-days"
              type="number"
              min={1}
              max={90}
              value={maxAuctionDurationDays}
              onChange={(e) => setMaxAuctionDurationDays(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-cooldown" className="block font-medium mb-1">
              Seller Reapply Cooldown (days)
            </label>
            <Input
              id="ps-cooldown"
              type="number"
              min={1}
              max={90}
              value={sellerCooldownDays}
              onChange={(e) => setSellerCooldownDays(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-ret-app" className="block font-medium mb-1">
              Doc Retention Approved (days)
            </label>
            <Input
              id="ps-ret-app"
              type="number"
              min={1}
              value={retentionApproved}
              onChange={(e) => setRetentionApproved(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-ret-rej" className="block font-medium mb-1">
              Doc Retention Rejected (days)
            </label>
            <Input
              id="ps-ret-rej"
              type="number"
              min={1}
              value={retentionRejected}
              onChange={(e) => setRetentionRejected(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="ps-fee" className="block font-medium mb-1">
              Platform Fee (%)
            </label>
            <Input
              id="ps-fee"
              type="number"
              min={0}
              max={50}
              step="0.5"
              value={platformFeePercent}
              onChange={(e) => setPlatformFeePercent(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Feature Flags & Maintenance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {[
            {
              label: 'Require 2FA for Staff (Moderators & Admins)',
              checked: staff2FA,
              onChange: setStaff2FA,
            },
            {
              label: 'Dual-Control Approval for Business Seller Applications',
              checked: dualControlBusiness,
              onChange: setDualControlBusiness,
            },
            {
              label: 'First Listing Review Gate for New Sellers',
              checked: firstListingReview,
              onChange: setFirstListingReview,
            },
            {
              label: 'Public Signup Open',
              checked: signupOpen,
              onChange: setSignupOpen,
            },
            {
              label: 'Maintenance Mode',
              checked: maintenanceEnabled,
              onChange: setMaintenanceEnabled,
            },
          ].map((flag) => (
            <label key={flag.label} className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="font-medium">{flag.label}</span>
              <input
                type="checkbox"
                checked={flag.checked}
                onChange={(e) => flag.onChange(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
          ))}

          {maintenanceEnabled && (
            <div>
              <label htmlFor="ps-maint-msg" className="block font-medium mb-1">
                Maintenance Banner Message
              </label>
              <Input
                id="ps-maint-msg"
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                maxLength={300}
                placeholder="Scheduled maintenance in progress..."
              />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
          Save Platform Settings
        </Button>
      </div>
    </form>
  );
}
