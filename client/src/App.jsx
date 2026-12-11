import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { MobileTabBar } from '@/components/MobileTabBar';
import { OfflineBanner } from '@/components/OfflineBanner';
import { EmailVerificationBanner } from '@/components/EmailVerificationBanner';
import { ScrollToTop } from '@/components/ScrollToTop';
import { SmoothScrollProvider } from '@/components/SmoothScrollProvider';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { HomePage } from '@/pages/HomePage';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import { getSocket } from '@/socket/socket';

const AuctionDetailPage = lazy(() =>
  import('@/pages/AuctionDetailPage').then((m) => ({ default: m.AuctionDetailPage }))
);
const CreateAuctionPage = lazy(() =>
  import('@/pages/CreateAuctionPage').then((m) => ({ default: m.CreateAuctionPage }))
);
const EditAuctionPage = lazy(() =>
  import('@/pages/EditAuctionPage').then((m) => ({ default: m.EditAuctionPage }))
);
const WatchlistPage = lazy(() =>
  import('@/pages/WatchlistPage').then((m) => ({ default: m.WatchlistPage }))
);
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const AdminLayout = lazy(() =>
  import('@/pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const StaffQueuePage = lazy(() =>
  import('@/pages/StaffQueuePage').then((m) => ({ default: m.StaffQueuePage }))
);
const SellerAutomationPage = lazy(() =>
  import('@/pages/SellerAutomationPage').then((m) => ({ default: m.SellerAutomationPage }))
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const DesignSystemPage = lazy(() =>
  import('@/pages/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage }))
);
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('@/pages/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const VerifyEmailPage = lazy(() =>
  import('@/pages/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage }))
);
const SellerOnboardingPage = lazy(() =>
  import('@/pages/SellerOnboardingPage').then((m) => ({ default: m.SellerOnboardingPage }))
);
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
    },
  },
});

function RouteFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-4">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-72 w-full rounded-3xl" />
    </div>
  );
}

function AnimatedPage({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function AppShell() {
  const location = useLocation();
  const isHome = location.pathname === '/';
  const isOpsWorkspace =
    location.pathname.startsWith('/admin') || location.pathname.startsWith('/staff');

  return (
    <div className="min-h-screen flex flex-col">
      <OfflineBanner />
      <EmailVerificationBanner />
      <ScrollToTop />
      {!isHome && !isOpsWorkspace && <Navbar />}

      <main className="flex-1">
        <Suspense fallback={<RouteFallback />}>
          <AnimatePresence mode="wait">
            <Routes location={location} key={location.pathname}>
              <Route
                path="/"
                element={
                  <AnimatedPage>
                    <HomePage />
                  </AnimatedPage>
                }
              />
              <Route
                path="/login"
                element={
                  <AnimatedPage>
                    <LoginPage />
                  </AnimatedPage>
                }
              />
              <Route
                path="/register"
                element={
                  <AnimatedPage>
                    <RegisterPage />
                  </AnimatedPage>
                }
              />
              <Route
                path="/verify-email"
                element={
                  <AnimatedPage>
                    <VerifyEmailPage />
                  </AnimatedPage>
                }
              />
              <Route
                path="/seller/onboarding"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <SellerOnboardingPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/auctions/:id"
                element={
                  <AnimatedPage>
                    <AuctionDetailPage />
                  </AnimatedPage>
                }
              />
              <Route
                path="/auctions/new"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <CreateAuctionPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/auctions/:id/edit"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <EditAuctionPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/watchlist"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <WatchlistPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <DashboardPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <SettingsPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/:section"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <SettingsPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/staff"
                element={
                  <ProtectedRoute permission="seller:review">
                    <AnimatedPage>
                      <StaffQueuePage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/seller/automation"
                element={
                  <ProtectedRoute>
                    <AnimatedPage>
                      <SellerAutomationPage />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/*"
                element={
                  <ProtectedRoute permission="admin:overview">
                    <AnimatedPage>
                      <AdminLayout />
                    </AnimatedPage>
                  </ProtectedRoute>
                }
              />
              {import.meta.env.DEV && (
                <Route
                  path="/design"
                  element={
                    <AnimatedPage>
                      <DesignSystemPage />
                    </AnimatedPage>
                  }
                />
              )}
              <Route
                path="*"
                element={
                  <AnimatedPage>
                    <NotFoundPage />
                  </AnimatedPage>
                }
              />
            </Routes>
          </AnimatePresence>
        </Suspense>
      </main>

      {!isOpsWorkspace && <Footer />}
      {!isOpsWorkspace && <MobileTabBar />}
    </div>
  );
}

export default function App() {
  const initAuth = useAuthStore((s) => s.init);
  const accessToken = useAuthStore((s) => s.accessToken);
  const logout = useAuthStore((s) => s.logout);
  const dark = useThemeStore((s) => s.dark);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!accessToken) return undefined;
    const socket = getSocket(accessToken);
    const onInvalidate = () => {
      logout();
    };
    socket.on('session:invalidate', onInvalidate);
    return () => socket.off('session:invalidate', onInvalidate);
  }, [accessToken, logout]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="user">
          <SmoothScrollProvider>
            <TooltipProvider>
              <BrowserRouter>
                <AppShell />
              </BrowserRouter>
              <Toaster richColors position="top-right" theme={dark ? 'dark' : 'light'} />
            </TooltipProvider>
          </SmoothScrollProvider>
        </MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
