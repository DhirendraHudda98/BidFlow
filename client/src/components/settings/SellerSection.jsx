import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CreditCard, Loader2, Palmtree, Store } from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function SellerSection({ seller, version }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  const [storeName, setStoreName] = useState(seller?.storeName || '');
  const [storeSlug, setStoreSlug] = useState(seller?.storeSlug || '');
  const [storeBio, setStoreBio] = useState(seller?.storeBio || '');
  const [shipsFrom, setShipsFrom] = useState(seller?.shipsFrom || '');
  const [shippingNotes, setShippingNotes] = useState(seller?.shippingNotes || '');
  const [returnPolicy, setReturnPolicy] = useState(seller?.returnPolicy || '7days');
  const [returnPolicyText, setReturnPolicyText] = useState(seller?.returnPolicyText || '');
  const [defaultDuration, setDefaultDuration] = useState(seller?.defaultDuration || 24);
  const [defaultMinIncrement, setDefaultMinIncrement] = useState(seller?.defaultMinIncrement || 5);
  const [defaultReserveEnabled, setDefaultReserveEnabled] = useState(
    Boolean(seller?.defaultReserveEnabled)
  );
  const [autoRelistUnsold, setAutoRelistUnsold] = useState(Boolean(seller?.autoRelistUnsold));
  const [maxRelists, setMaxRelists] = useState(seller?.maxRelists || 1);
  const [contactPreference, setContactPreference] = useState(seller?.contactPreference || 'in_app');
  const [vacationEnabled, setVacationEnabled] = useState(Boolean(seller?.vacationMode?.enabled));
  const [vacationUntil, setVacationUntil] = useState(seller?.vacationMode?.until || '');
  const [vacationMessage, setVacationMessage] = useState(seller?.vacationMode?.message || '');
  const [aiAssistDefault, setAiAssistDefault] = useState(seller?.aiAssistDefault ?? true);
  const [aiDefaultTone, setAiDefaultTone] = useState(seller?.aiDefaultTone || 'concise');
  const [aiDefaultLanguage, setAiDefaultLanguage] = useState(seller?.aiDefaultLanguage || 'en');

  useEffect(() => {
    if (!seller) return;
    setStoreName(seller.storeName || '');
    setStoreSlug(seller.storeSlug || '');
    setStoreBio(seller.storeBio || '');
    setShipsFrom(seller.shipsFrom || '');
    setShippingNotes(seller.shippingNotes || '');
    setReturnPolicy(seller.returnPolicy || '7days');
    setReturnPolicyText(seller.returnPolicyText || '');
    setDefaultDuration(seller.defaultDuration || 24);
    setDefaultMinIncrement(seller.defaultMinIncrement || 5);
    setDefaultReserveEnabled(Boolean(seller.defaultReserveEnabled));
    setAutoRelistUnsold(Boolean(seller.autoRelistUnsold));
    setMaxRelists(seller.maxRelists || 1);
    setContactPreference(seller.contactPreference || 'in_app');
    setVacationEnabled(Boolean(seller.vacationMode?.enabled));
    setVacationUntil(seller.vacationMode?.until || '');
    setVacationMessage(seller.vacationMode?.message || '');
    setAiAssistDefault(seller.aiAssistDefault ?? true);
    setAiDefaultTone(seller.aiDefaultTone || 'concise');
    setAiDefaultLanguage(seller.aiDefaultLanguage || 'en');
  }, [seller]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        storeName: storeName.trim(),
        storeSlug: storeSlug.trim() ? storeSlug.trim().toLowerCase() : null,
        storeBio: storeBio.trim(),
        shipsFrom: shipsFrom.trim(),
        shippingNotes: shippingNotes.trim(),
        returnPolicy,
        returnPolicyText: returnPolicy === 'custom' ? returnPolicyText.trim() : '',
        defaultDuration: Number(defaultDuration),
        defaultMinIncrement: Number(defaultMinIncrement),
        defaultReserveEnabled,
        autoRelistUnsold,
        maxRelists: Number(maxRelists),
        contactPreference,
        aiAssistDefault,
        aiDefaultTone,
        aiDefaultLanguage: aiDefaultLanguage.trim() || 'en',
        vacationMode: {
          enabled: vacationEnabled,
          until: vacationUntil || null,
          message: vacationMessage.trim(),
        },
      };
      const updated = await settingsApi.patchSection('seller', payload, version);
      queryClient.setQueryData(['me', 'settings'], updated);
      toast.success('Seller store settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to save seller settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            Seller Storefront
          </CardTitle>
          <CardDescription>
            Customize your public store identity, shipping origin, and return policy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="store-name" className="block font-medium mb-1">
                Store Name
              </label>
              <Input
                id="store-name"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                maxLength={80}
                placeholder="e.g. Heritage Timepieces"
              />
            </div>
            <div>
              <label htmlFor="store-slug" className="block font-medium mb-1">
                Store URL Slug
              </label>
              <Input
                id="store-slug"
                value={storeSlug}
                onChange={(e) => setStoreSlug(e.target.value.toLowerCase())}
                maxLength={40}
                placeholder="heritage-timepieces"
              />
              {storeSlug && (
                <p className="text-xs text-muted-foreground mt-1">
                  Preview: <span className="font-mono">/store/{storeSlug}</span>
                </p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="store-bio" className="block font-medium mb-1">
              Store Bio
            </label>
            <textarea
              id="store-bio"
              value={storeBio}
              onChange={(e) => setStoreBio(e.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              placeholder="Describe your specialty, authentication standards, or packaging care..."
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ships-from" className="block font-medium mb-1">
                Ships From
              </label>
              <Input
                id="ships-from"
                value={shipsFrom}
                onChange={(e) => setShipsFrom(e.target.value)}
                maxLength={80}
                placeholder="e.g. Chicago, IL"
              />
            </div>
            <div>
              <label htmlFor="contact-pref" className="block font-medium mb-1">
                Buyer Contact Preference
              </label>
              <select
                id="contact-pref"
                value={contactPreference}
                onChange={(e) => setContactPreference(e.target.value)}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="in_app">In-app messages</option>
                <option value="email">Email</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="shipping-notes" className="block font-medium mb-1">
              Shipping Notes
            </label>
            <Input
              id="shipping-notes"
              value={shippingNotes}
              onChange={(e) => setShippingNotes(e.target.value)}
              maxLength={500}
              placeholder="e.g. Insured shipping within 2 business days"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="return-policy" className="block font-medium mb-1">
                Return Policy
              </label>
              <select
                id="return-policy"
                value={returnPolicy}
                onChange={(e) => setReturnPolicy(e.target.value)}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="none">No returns (final sale)</option>
                <option value="7days">7-day returns</option>
                <option value="14days">14-day returns</option>
                <option value="custom">Custom policy</option>
              </select>
            </div>
            {returnPolicy === 'custom' && (
              <div>
                <label htmlFor="return-text" className="block font-medium mb-1">
                  Custom Return Terms
                </label>
                <Input
                  id="return-text"
                  value={returnPolicyText}
                  onChange={(e) => setReturnPolicyText(e.target.value)}
                  maxLength={500}
                  placeholder="Describe your return conditions"
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Listing Defaults</CardTitle>
          <CardDescription>Pre-fill values when creating new auction listings.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="default-duration" className="block font-medium mb-1">
                Default Duration (hours)
              </label>
              <select
                id="default-duration"
                value={defaultDuration}
                onChange={(e) => setDefaultDuration(Number(e.target.value))}
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              >
                <option value={12}>12 hours</option>
                <option value={24}>24 hours</option>
                <option value={48}>48 hours</option>
                <option value={72}>3 days (72h)</option>
                <option value={168}>7 days (168h)</option>
              </select>
            </div>
            <div>
              <label htmlFor="default-inc" className="block font-medium mb-1">
                Default Min Increment ($)
              </label>
              <Input
                id="default-inc"
                type="number"
                min={1}
                step={1}
                value={defaultMinIncrement}
                onChange={(e) => setDefaultMinIncrement(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span>Enable reserve price by default on new listings</span>
            <input
              type="checkbox"
              checked={defaultReserveEnabled}
              onChange={(e) => setDefaultReserveEnabled(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>

          <div className="space-y-3 border-t border-border/60 pt-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span>Use AI-assisted listing draft by default</span>
              <input
                type="checkbox"
                checked={aiAssistDefault}
                onChange={(e) => setAiAssistDefault(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ai-default-tone" className="block text-xs font-medium mb-1">
                  Default AI Tone
                </label>
                <select
                  id="ai-default-tone"
                  value={aiDefaultTone}
                  onChange={(e) => setAiDefaultTone(e.target.value)}
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="concise">Concise</option>
                  <option value="detailed">Detailed</option>
                  <option value="friendly">Friendly</option>
                </select>
              </div>
              <div>
                <label htmlFor="ai-default-lang" className="block text-xs font-medium mb-1">
                  Default AI Language
                </label>
                <Input
                  id="ai-default-lang"
                  value={aiDefaultLanguage}
                  onChange={(e) => setAiDefaultLanguage(e.target.value)}
                  placeholder="en"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-border/60 pt-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span>Auto-relist unsold auctions</span>
              <input
                type="checkbox"
                checked={autoRelistUnsold}
                onChange={(e) => setAutoRelistUnsold(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
            </label>
            {autoRelistUnsold && (
              <div className="max-w-xs">
                <label htmlFor="max-relists" className="block text-xs font-medium mb-1">
                  Maximum Auto-Relists (1–5)
                </label>
                <Input
                  id="max-relists"
                  type="number"
                  min={1}
                  max={5}
                  value={maxRelists}
                  onChange={(e) => setMaxRelists(e.target.value)}
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Palmtree className="h-5 w-5 text-primary" />
            Vacation Mode
          </CardTitle>
          <CardDescription>
            Display a notice on your store and pause new listing activity while you are away.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="font-medium">Enable Vacation Mode</span>
            <input
              type="checkbox"
              checked={vacationEnabled}
              onChange={(e) => setVacationEnabled(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>
          {vacationEnabled && (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="vac-until" className="block text-xs font-medium mb-1">
                  Away Until
                </label>
                <Input
                  id="vac-until"
                  type="date"
                  value={vacationUntil ? String(vacationUntil).slice(0, 10) : ''}
                  onChange={(e) => setVacationUntil(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="vac-msg" className="block text-xs font-medium mb-1">
                  Away Message
                </label>
                <Input
                  id="vac-msg"
                  value={vacationMessage}
                  onChange={(e) => setVacationMessage(e.target.value)}
                  maxLength={300}
                  placeholder="Orders ship when I return..."
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-dashed">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4 w-4 text-muted-foreground" />
            Payout Account
            <Badge variant="secondary">Placeholder</Badge>
          </CardTitle>
          <CardDescription>
            Bank and payout onboarding will be connected via a verified payment provider in a future release. No bank details are stored here.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
          Save Seller Settings
        </Button>
      </div>
    </form>
  );
}
