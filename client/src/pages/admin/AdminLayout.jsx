import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { Command } from 'cmdk';
import { Drawer } from 'vaul';
import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Gavel,
  LayoutDashboard,
  Layers,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { adminFoundationApi } from '@/api/adminFoundation';
import { adminManageApi } from '@/api/adminManage';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const StaffQueuePage = lazy(() =>
  import('@/pages/StaffQueuePage').then((m) => ({ default: m.StaffQueuePage }))
);
const PlatformSection = lazy(() => import('@/components/settings/PlatformSection'));
const AdminOverviewPage = lazy(() => import('@/pages/admin/AdminOverviewPage'));
const AdminAuctionsPage = lazy(() => import('@/pages/admin/AdminAuctionsPage'));
const AdminAuctionDetailPage = lazy(() => import('@/pages/admin/AdminAuctionDetailPage'));
const AdminUsersPage = lazy(() => import('@/pages/admin/AdminUsersPage'));
const AdminUserDetailPage = lazy(() => import('@/pages/admin/AdminUserDetailPage'));
const AdminReportsPage = lazy(() => import('@/pages/admin/AdminReportsPage'));
const AdminReportDetailPage = lazy(() => import('@/pages/admin/AdminReportDetailPage'));
const AdminRiskPage = lazy(() => import('@/pages/admin/AdminRiskPage'));
const AdminRiskDetailPage = lazy(() => import('@/pages/admin/AdminRiskDetailPage'));
const AdminStaffPage = lazy(() => import('@/pages/admin/AdminStaffPage'));
const AdminContentPage = lazy(() => import('@/pages/admin/AdminContentPage'));
const AdminAnnouncementsPage = lazy(() => import('@/pages/admin/AdminAnnouncementsPage'));
const AdminSystemPage = lazy(() => import('@/pages/admin/AdminSystemPage'));
const AdminAuditPage = lazy(() => import('@/pages/admin/AdminAuditPage'));
const AdminExportsPage = lazy(() => import('@/pages/admin/AdminExportsPage'));
const AdminAiPage = lazy(() => import('@/pages/admin/AdminAiPage'));
const AdminAutomationPage = lazy(() => import('@/pages/admin/AdminAutomationPage'));

const NAV_GROUPS = [
  {
    label: 'Work',
    items: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, perm: 'admin:overview', exact: true },
      { to: '/admin/sellers', label: 'Seller Applications', icon: UserCheck, perm: 'seller:review', queueKey: 'sellerApplications' },
      { to: '/admin/reports', label: 'Reports', icon: AlertTriangle, perm: 'report:review', queueKey: 'reports' },
      { to: '/admin/risk', label: 'Fraud & Risk', icon: ShieldAlert, perm: 'fraud:review', queueKey: 'riskFlags' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/admin/auctions', label: 'Auctions', icon: Gavel, perm: 'auction:hide' },
      { to: '/admin/users', label: 'Users', icon: Users, perm: 'user:view' },
    ],
  },
  {
    label: 'Content',
    items: [
      { to: '/admin/content', label: 'Categories & Featured', icon: Layers, perm: 'category:manage' },
      { to: '/admin/announcements', label: 'Announcements', icon: Megaphone, perm: 'announcement:send' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/admin/staff', label: 'Staff & Roles', icon: Shield, perm: 'staff:manage' },
      { to: '/admin/system', label: 'System Health', icon: Activity, perm: 'system:view', queueKey: 'failedJobs' },
      { to: '/admin/ai', label: 'AI Assistant', icon: Sparkles, perm: 'ai:viewUsage' },
      { to: '/admin/automation', label: 'Automation Queue', icon: Layers, perm: 'automation:review' },
      { to: '/admin/platform', label: 'Platform Settings', icon: Wrench, perm: 'settings:platform' },
      { to: '/admin/exports', label: 'Exports', icon: Download, perm: 'export:run' },
    ],
  },
  {
    label: 'Audit',
    items: [
      { to: '/admin/audit', label: 'Audit Log', icon: FileText, perm: 'audit:viewOwn' },
    ],
  },
];

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const logout = useAuthStore((s) => s.logout);
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [debouncedCmdQuery, setDebouncedCmdQuery] = useState('');
  const [queueUpdates, setQueueUpdates] = useState(0);
  const [staffSocketConnected, setStaffSocketConnected] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCmdQuery(cmdQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [cmdQuery]);

  const cmdSearchQuery = useQuery({
    queryKey: ['admin', 'cmd-search', debouncedCmdQuery],
    enabled: cmdOpen && debouncedCmdQuery.length >= 2,
    queryFn: async () => {
      const [usersRes, auctionsRes] = await Promise.all([
        can('user:view')
          ? adminManageApi.listUsers({ q: debouncedCmdQuery, limit: 4 }).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
        can('auction:hide')
          ? adminManageApi.listAuctions({ q: debouncedCmdQuery, limit: 4 }).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
      ]);
      return {
        users: usersRes?.items || [],
        auctions: auctionsRes?.items || [],
      };
    },
    staleTime: 10_000,
  });

  const adminMeQuery = useQuery({
    queryKey: ['admin', 'me'],
    queryFn: adminFoundationApi.getMe,
  });

  const sidebarOverviewQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => adminFoundationApi.getOverview(),
    staleTime: 30_000,
    enabled: can('admin:overview'),
  });

  const queueCounts = sidebarOverviewQuery.data?.needsAttention || {};

  // Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Connect to /staff Socket.IO namespace
  useEffect(() => {
    if (!accessToken) return undefined;
    const baseUrl = import.meta.env.VITE_SOCKET_URL || '';
    const socket = io(`${baseUrl}/staff`, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
    });
    socket.on('staff:ready', () => setStaffSocketConnected(true));
    socket.on('disconnect', () => setStaffSocketConnected(false));
    socket.on('staff:queue:update', () => {
      setQueueUpdates((n) => n + 1);
      queryClient.invalidateQueries({ queryKey: ['admin'] });
    });
    return () => {
      socket.disconnect();
    };
  }, [accessToken, queryClient]);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items.filter((item) => can(item.perm)),
      })).filter((g) => g.items.length > 0),
    [can]
  );

  const allVisibleItems = useMemo(
    () => visibleGroups.flatMap((g) => g.items),
    [visibleGroups]
  );

  const currentNav = useMemo(() => {
    return (
      allVisibleItems.find((item) =>
        item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to)
      ) || allVisibleItems[0]
    );
  }, [allVisibleItems, location.pathname]);

  const isActive = (item) =>
    item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to);

  const navContent = (onSelect) => (
    <nav className="space-y-5 p-3" aria-label="Admin navigation">
      {visibleGroups.map((group) => (
        <div key={group.label}>
          {!collapsed && (
            <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {group.label}
            </p>
          )}
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              const badgeCount = item.queueKey ? queueCounts[item.queueKey]?.count || 0 : 0;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onSelect}
                  title={collapsed ? item.label : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                    }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="truncate flex-1">{item.label}</span>
                      {badgeCount > 0 && (
                        <Badge
                          variant={active ? 'secondary' : 'destructive'}
                          className="h-5 min-w-5 px-1.5 justify-center text-[10px] tabular-nums"
                        >
                          {badgeCount}
                        </Badge>
                      )}
                    </>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col border-r border-border bg-card/40 transition-all duration-200 ${collapsed ? 'w-16' : 'w-64'
          }`}
      >
        <div className="flex items-center justify-between px-3 py-3 border-b border-border">
          {!collapsed && (
            <span className="font-display font-bold text-sm tracking-tight">BidFlow Admin</span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">{navContent()}</div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Admin Top Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 backdrop-blur px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3">
            <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen} direction="left">
              <Drawer.Trigger asChild>
                <Button variant="outline" size="icon" className="md:hidden" aria-label="Open admin menu">
                  <Menu className="h-4 w-4" />
                </Button>
              </Drawer.Trigger>
              <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 bg-black/40 z-40" />
                <Drawer.Content className="fixed inset-y-0 left-0 w-72 bg-background border-r border-border z-50 overflow-y-auto">
                  <div className="p-4 border-b border-border font-display font-bold">BidFlow Admin</div>
                  {navContent(() => setMobileOpen(false))}
                </Drawer.Content>
              </Drawer.Portal>
            </Drawer.Root>

            {/* Breadcrumbs */}
            <div className="flex items-center gap-1.5 text-sm">
              <Link to="/admin" className="text-muted-foreground hover:text-foreground">
                Admin
              </Link>
              {currentNav && currentNav.to !== '/admin' && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold">{currentNav.label}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCmdOpen(true)}
              className="gap-2 text-muted-foreground"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Quick jump</span>
              <kbd className="hidden sm:inline rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-foreground">
                Ctrl+K
              </kbd>
            </Button>

            <Badge variant="outline" className="uppercase text-[10px]">
              {adminMeQuery.data?.environment || 'dev'}
            </Badge>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setQueueUpdates(0)}
              title={staffSocketConnected ? 'Staff live channel connected' : 'Staff channel offline'}
              aria-label="Queue notifications"
              className="relative"
            >
              <Bell className="h-4 w-4" />
              {queueUpdates > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 rounded-full bg-primary px-1 text-[10px] text-primary-foreground flex items-center justify-center">
                  {queueUpdates}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <Badge variant="secondary" className="capitalize">
              {user?.role}
            </Badge>

            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex gap-1.5 text-xs">
              <Link to="/">
                Live Site <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
            <Routes>
              <Route index element={<AdminOverviewPage />} />
              <Route path="sellers" element={<StaffQueuePage />} />
              <Route path="reports" element={<AdminReportsPage />} />
              <Route path="reports/:id" element={<AdminReportDetailPage />} />
              <Route path="risk" element={<AdminRiskPage />} />
              <Route path="risk/:id" element={<AdminRiskDetailPage />} />
              <Route path="auctions" element={<AdminAuctionsPage />} />
              <Route path="auctions/:id" element={<AdminAuctionDetailPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="users/:id" element={<AdminUserDetailPage />} />
              <Route path="content" element={<AdminContentPage />} />
              <Route path="staff" element={<AdminStaffPage />} />
              <Route path="announcements" element={<AdminAnnouncementsPage />} />
              <Route path="system" element={<AdminSystemPage />} />
              <Route path="ai" element={<AdminAiPage />} />
              <Route path="automation" element={<AdminAutomationPage />} />
              <Route path="platform" element={<PlatformSection />} />
              <Route path="exports" element={<AdminExportsPage />} />
              <Route path="audit" element={<AdminAuditPage />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      {/* Command Palette (cmdk) */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-24 px-4"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-background shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <Command label="Admin command palette">
              <div className="flex items-center border-b border-border px-3">
                <Search className="h-4 w-4 text-muted-foreground mr-2" />
                <Command.Input
                  autoFocus
                  value={cmdQuery}
                  onValueChange={setCmdQuery}
                  placeholder="Jump to section, user, or auction…"
                  className="w-full py-3 text-sm bg-transparent outline-none"
                />
              </div>
              <Command.List className="max-h-80 overflow-y-auto p-2 space-y-2">
                <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                  {cmdSearchQuery.isFetching ? 'Searching…' : 'No matching section, user, or auction.'}
                </Command.Empty>
                <Command.Group heading="Navigation" className="text-[11px] font-semibold text-muted-foreground px-2">
                  {allVisibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Command.Item
                        key={item.to}
                        value={item.label}
                        onSelect={() => {
                          navigate(item.to);
                          setCmdOpen(false);
                          setCmdQuery('');
                        }}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                      >
                        <Icon className="h-4 w-4 text-muted-foreground" />
                        <span>{item.label}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>

                {(cmdSearchQuery.data?.users?.length || 0) > 0 && (
                  <Command.Group heading="Users" className="text-[11px] font-semibold text-muted-foreground px-2">
                    {cmdSearchQuery.data.users.map((u) => (
                      <Command.Item
                        key={`user-${u._id}`}
                        value={`${cmdQuery} ${u.name || ''} ${u.email || ''}`}
                        onSelect={() => {
                          navigate(`/admin/users/${u._id}`);
                          setCmdOpen(false);
                          setCmdQuery('');
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                      >
                        <span className="truncate font-medium">{u.name || 'Unnamed'}</span>
                        <span className="text-xs text-muted-foreground truncate">{u.email}</span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                {(cmdSearchQuery.data?.auctions?.length || 0) > 0 && (
                  <Command.Group heading="Auctions" className="text-[11px] font-semibold text-muted-foreground px-2">
                    {cmdSearchQuery.data.auctions.map((a) => (
                      <Command.Item
                        key={`auction-${a._id}`}
                        value={`${cmdQuery} ${a.title || ''}`}
                        onSelect={() => {
                          navigate(`/admin/auctions/${a._id}`);
                          setCmdOpen(false);
                          setCmdQuery('');
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                      >
                        <span className="truncate font-medium">{a.title}</span>
                        <Badge variant="outline" className="text-[10px] shrink-0">
                          {a.status}
                        </Badge>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
              </Command.List>
            </Command>
          </div>
        </div>
      )}
    </div>
  );
}
