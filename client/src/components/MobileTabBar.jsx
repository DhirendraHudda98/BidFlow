import { Link, useLocation } from 'react-router-dom';
import { Bell, Compass, Heart, Home, User } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';

export function MobileTabBar() {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);

  const tabs = [
    { to: '/', label: 'Home', icon: Home, match: (p) => p === '/' },
    { to: '/auctions/new', label: 'Sell', icon: Compass, match: (p) => p === '/auctions/new' },
    { to: '/watchlist', label: 'Watchlist', icon: Heart, match: (p) => p === '/watchlist' },
    { to: '/dashboard', label: 'Alerts', icon: Bell, match: (p) => p === '/dashboard' },
    {
      to: user ? '/dashboard' : '/login',
      label: user ? 'Profile' : 'Sign in',
      icon: User,
      match: (p) => p === '/login' || p === '/register',
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/90 backdrop-blur-lg pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="grid grid-cols-5 h-16">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
          return (
            <Link
              key={tab.label}
              to={tab.to}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
