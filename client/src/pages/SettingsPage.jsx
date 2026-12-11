import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Drawer } from 'vaul';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  Bell,
  Check,
  Database,
  Eye,
  Gavel,
  Lock,
  Menu,
  Shield,
  Sliders,
  Store,
  User,
  Wrench,
} from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import { useSoundStore } from '@/store/soundStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import ProfileSection from '@/components/settings/ProfileSection';
import SecuritySection from '@/components/settings/SecuritySection';
import NotificationsSection from '@/components/settings/NotificationsSection';
import BiddingSection from '@/components/settings/BiddingSection';
import SellerSection from '@/components/settings/SellerSection';
import StaffSection from '@/components/settings/StaffSection';
import DataAccountSection from '@/components/settings/DataAccountSection';
import PlatformSection from '@/components/settings/PlatformSection';

const SECTION_META = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'security', label: 'Security', icon: Lock },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'privacy', label: 'Privacy', icon: Eye },
  { key: 'preferences', label: 'Preferences', icon: Sliders },
  { key: 'bidding', label: 'Bidding', icon: Gavel },
  { key: 'seller', label: 'Seller Store', icon: Store },
  { key: 'staff', label: 'Staff Queue', icon: Shield },
  { key: 'data', label: 'Data & Account', icon: Database },
  { key: 'platform', label: 'Platform', icon: Wrench },
];

function maskPreviewName(name = 'Bidder') {
  const t = name.trim();
  if (t.length <= 2) return `${t[0] || '*'}*`;
  return `${t.slice(0, 2)}${'*'.repeat(Math.min(4, Math.max(2, t.length - 3)))}${t.slice(-1)}`;
}

export function SettingsPage() {
  const { section: routeSection } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setTheme = useThemeStore((s) => s.setTheme);
  const soundEnabled = useSoundStore((s) => s.enabled);
  const toggleSound = useSoundStore((s) => s.toggle);

  const [savedIndicator, setSavedIndicator] = useState(false);
  const [conflictError, setConflictError] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['me', 'settings'],
    queryFn: settingsApi.getSettings,
  });

  const settings = data?.settings;
  const allowedSections = data?.sections || ['preferences', 'privacy'];
  const activeSection = allowedSections.includes(routeSection)
    ? routeSection
    : allowedSections.includes('preferences')
    ? 'preferences'
    : allowedSections[0];

  const visibleMeta = SECTION_META.filter((s) => allowedSections.includes(s.key));

  const autosaveSection = async (sectionName, patch) => {
    if (!settings) return;
    const prevData = queryClient.getQueryData(['me', 'settings']);
    setConflictError(false);

    // Optimistic update
    queryClient.setQueryData(['me', 'settings'], (old) => {
      if (!old) return old;
      return {
        ...old,
        settings: {
          ...old.settings,
          [sectionName]: { ...old.settings[sectionName], ...patch },
        },
      };
    });

    try {
      const res = await settingsApi.patchSection(sectionName, patch, settings.version);
      queryClient.setQueryData(['me', 'settings'], res);
      setSavedIndicator(true);
      setTimeout(() => setSavedIndicator(false), 1800);
    } catch (err) {
      queryClient.setQueryData(['me', 'settings'], prevData);
      if (err.response?.status === 409) {
        setConflictError(true);
      } else {
        toast.error(err.response?.data?.error?.message || 'Failed to save setting');
      }
    }
  };

  const renderSidebarList = (onPick) => (
    <nav aria-label="Settings sections" className="space-y-1">
      {visibleMeta.map((item) => {
        const Icon = item.icon;
        const active = item.key === activeSection;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              navigate(`/settings/${item.key}`);
              onPick?.();
            }}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
              active
                ? 'bg-primary text-primary-foreground shadow-soft'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </button>
        );
      })}

      {allowedSections.includes('platform') && (
        <Link
          to="/admin"
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Wrench className="h-4 w-4 shrink-0" />
          <span>Platform Settings</span>
        </Link>
      )}
    </nav>
  );

  if (isLoading || !settings) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 md:grid-cols-12 gap-8">
        <Skeleton className="md:col-span-3 h-72 rounded-2xl" />
        <Skeleton className="md:col-span-9 h-96 rounded-2xl" />
      </div>
    );
  }

  const prefs = settings.preferences;
  const privacy = settings.privacy;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="fluid-h2 font-bold">Settings</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage your account, privacy, and bidding experience.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {savedIndicator && (
            <Badge variant="success" className="gap-1">
              <Check className="h-3 w-3" /> Saved
            </Badge>
          )}

          <div className="md:hidden">
            <Drawer.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
              <Drawer.Trigger asChild>
                <Button variant="outline" size="sm">
                  <Menu className="h-4 w-4" /> Sections
                </Button>
              </Drawer.Trigger>
              <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 z-50 bg-black/50" />
                <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl bg-card border-t border-border p-6 space-y-4">
                  <div className="mx-auto w-12 h-1.5 rounded-full bg-muted" />
                  <Drawer.Title className="font-display text-lg font-semibold">
                    Settings Sections
                  </Drawer.Title>
                  {renderSidebarList(() => setDrawerOpen(false))}
                </Drawer.Content>
              </Drawer.Portal>
            </Drawer.Root>
          </div>
        </div>
      </div>

      {conflictError && (
        <div
          role="alert"
          className="rounded-2xl border border-warning/40 bg-warning/15 p-4 flex items-center justify-between gap-4 text-sm"
        >
          <span>Settings were updated in another tab or session.</span>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Reload
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        <aside className="hidden md:block md:col-span-3 sticky top-20">
          <Card>
            <CardContent className="p-3">{renderSidebarList()}</CardContent>
          </Card>
        </aside>

        <motion.div
          key={activeSection}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          className="md:col-span-9 space-y-6"
        >
          {activeSection === 'preferences' && (
            <Card>
              <CardHeader>
                <CardTitle>Preferences</CardTitle>
                <CardDescription>
                  Changes autosave and apply immediately across BidFlow.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pref-theme" className="block font-medium mb-1.5">
                      Theme
                    </label>
                    <select
                      id="pref-theme"
                      value={prefs.theme}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'dark') setTheme(true);
                        else if (val === 'light') setTheme(false);
                        else setTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);
                        autosaveSection('preferences', { theme: val });
                      }}
                      className="flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                    >
                      <option value="system">System</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pref-currency" className="block font-medium mb-1.5">
                      Currency Display
                    </label>
                    <select
                      id="pref-currency"
                      value={prefs.currencyDisplay}
                      onChange={(e) =>
                        autosaveSection('preferences', { currencyDisplay: e.target.value })
                      }
                      className="flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="INR">INR (₹)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pref-tz" className="block font-medium mb-1.5">
                      Timezone
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="pref-tz"
                        type="text"
                        value={prefs.timezone}
                        onChange={(e) =>
                          autosaveSection('preferences', { timezone: e.target.value })
                        }
                        className="flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          autosaveSection('preferences', {
                            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
                          })
                        }
                      >
                        Detect
                      </Button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="pref-density" className="block font-medium mb-1.5">
                      Layout Density
                    </label>
                    <select
                      id="pref-density"
                      value={prefs.density}
                      onChange={(e) => autosaveSection('preferences', { density: e.target.value })}
                      className="flex h-10 w-full rounded-xl border border-input bg-card px-3.5 text-sm"
                    >
                      <option value="comfortable">Comfortable</option>
                      <option value="compact">Compact</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-border">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <p className="font-medium">Sound Alerts</p>
                      <p className="text-xs text-muted-foreground">
                        Play subtle Web Audio chimes when outbid or winning an auction.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.soundEnabled}
                      onChange={(e) => {
                        if (e.target.checked !== soundEnabled) toggleSound();
                        autosaveSection('preferences', { soundEnabled: e.target.checked });
                      }}
                      className="h-4 w-4 accent-primary"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <p className="font-medium">Autoplay Hero Orbit</p>
                      <p className="text-xs text-muted-foreground">
                        Automatically rotate featured lots on the home hero stage.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.autoplayHero}
                      onChange={(e) =>
                        autosaveSection('preferences', { autoplayHero: e.target.checked })
                      }
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                </div>
              </CardContent>
            </Card>
          )}

          {activeSection === 'privacy' && (
            <Card>
              <CardHeader>
                <CardTitle>Privacy</CardTitle>
                <CardDescription>
                  Control how your name and activity appear on public auction pages.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 text-sm">
                <div className="rounded-2xl bg-muted/50 p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Public Bid History Preview
                    </p>
                    <p className="font-medium mt-1">
                      {privacy.showFullBidderName
                        ? user?.name || 'Alex Morgan'
                        : maskPreviewName(user?.name || 'Alex Morgan')}
                    </p>
                  </div>
                  <span className="font-display font-bold text-primary tabular-nums">$420</span>
                </div>

                {[
                  {
                    key: 'showFullBidderName',
                    label: 'Show full name in bid history',
                    desc: 'By default your name is masked (e.g. Al****n) on public bid rows.',
                  },
                  {
                    key: 'showWatchingCount',
                    label: 'Include me in live viewer count',
                    desc: 'Contributes anonymously to the live watching counter in auction rooms.',
                  },
                  {
                    key: 'publicProfile',
                    label: 'Public profile visibility',
                    desc: 'Allow other users to view your public profile or storefront.',
                  },
                  {
                    key: 'showWinHistory',
                    label: 'Show won items publicly',
                    desc: 'Display your past auction wins on your public profile.',
                  },
                  {
                    key: 'searchableByName',
                    label: 'Allow search by display name',
                    desc: 'Let buyers find your profile via search.',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-4 py-2 border-b border-border/60 last:border-0 cursor-pointer"
                  >
                    <div>
                      <p className="font-medium">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(privacy[item.key])}
                      onChange={(e) =>
                        autosaveSection('privacy', { [item.key]: e.target.checked })
                      }
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                ))}
              </CardContent>
            </Card>
          )}

          {activeSection === 'profile' && <ProfileSection privacy={privacy} />}

          {activeSection === 'security' && <SecuritySection />}

          {activeSection === 'notifications' && (
            <NotificationsSection
              notifications={settings?.notifications}
              autosaveSection={autosaveSection}
            />
          )}

          {activeSection === 'bidding' && (
            <BiddingSection bidding={settings?.bidding} autosaveSection={autosaveSection} />
          )}

          {activeSection === 'seller' && (
            <SellerSection seller={settings?.seller} version={settings?.version} />
          )}

          {activeSection === 'staff' && (
            <StaffSection staff={settings?.staff} autosaveSection={autosaveSection} />
          )}

          {activeSection === 'data' && <DataAccountSection />}

          {activeSection === 'platform' && <PlatformSection />}
        </motion.div>
      </div>
    </div>
  );
}
