import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Gavel, Heart, LayoutDashboard, LogOut, Moon, Plus, Search, Settings, Shield, Store, Sun, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';
import { useSoundStore } from '@/store/soundStore';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { NotificationsDropdown } from './NotificationsDropdown';
import { SocketStatusPill } from './SocketStatusPill';
import { CommandPalette } from './CommandPalette';

export function Navbar() {
  const { user, logout, becomeSeller } = useAuthStore();
  const { dark, toggle } = useThemeStore();
  const { enabled: soundEnabled, toggle: toggleSound } = useSoundStore();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'BF';

  return (
    <>
      <header
        className={`sticky top-0 z-40 transition-all duration-200 ${
          scrolled
            ? 'border-b border-border bg-card/85 backdrop-blur-lg shadow-soft'
            : 'bg-background/80 backdrop-blur-md border-b border-transparent'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2 font-display font-bold text-xl tracking-tight">
              <span className="p-1.5 rounded-lg bg-primary text-primary-foreground">
                <Gavel className="w-5 h-5" />
              </span>
              <span>BidFlow</span>
            </Link>
            <SocketStatusPill />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:inline-flex text-muted-foreground gap-2 px-3"
              aria-label="Open command palette"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="text-xs">Search…</span>
              <kbd className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                ⌘K
              </kbd>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCmdOpen(true)}
              className="sm:hidden rounded-full"
              aria-label="Search"
            >
              <Search className="h-5 w-5" />
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={toggleSound}
                  className="rounded-full"
                  aria-label={soundEnabled ? 'Mute sound alerts' : 'Enable sound alerts'}
                >
                  {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {soundEnabled ? 'Sound alerts on' : 'Sound alerts muted'}
              </TooltipContent>
            </Tooltip>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              className="rounded-full"
              aria-label="Toggle dark mode"
            >
              {dark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </Button>

            {user ? (
              <>
                <Button asChild size="sm" className="hidden sm:inline-flex">
                  <Link to="/auctions/new">
                    <Plus className="w-4 h-4" />
                    Sell Item
                  </Link>
                </Button>

                <NotificationsDropdown />

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="User menu"
                    >
                      <Avatar className="h-9 w-9">
                        <AvatarFallback>{initials}</AvatarFallback>
                      </Avatar>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel>
                      <p className="font-semibold text-foreground truncate">{user.name}</p>
                      <p className="text-xs font-normal text-muted-foreground truncate">
                        {user.email}
                      </p>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => navigate('/dashboard')}>
                      <LayoutDashboard className="h-4 w-4" /> Dashboard
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/settings')}>
                      <Settings className="h-4 w-4" /> Settings
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/watchlist')}>
                      <Heart className="h-4 w-4" /> Watchlist
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/auctions/new')}>
                      <Plus className="h-4 w-4" /> Sell an Item
                    </DropdownMenuItem>
                    {user.accountType === 'buyer' ? (
                      <DropdownMenuItem
                        onSelect={async () => {
                          await becomeSeller();
                          toast.success('Switched to Seller account! Complete onboarding to publish.');
                          navigate('/seller/onboarding');
                        }}
                      >
                        <Store className="h-4 w-4" /> Become a Seller
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onSelect={() => navigate('/seller/onboarding')}>
                        <Store className="h-4 w-4" /> Seller Onboarding
                      </DropdownMenuItem>
                    )}
                    {(user.role === 'moderator' || user.role === 'admin') && (
                      <DropdownMenuItem onSelect={() => navigate('/staff')}>
                        <Shield className="h-4 w-4" /> Staff Review Queue
                      </DropdownMenuItem>
                    )}
                    {user.role === 'admin' && (
                      <DropdownMenuItem onSelect={() => navigate('/admin')}>
                        <Shield className="h-4 w-4" /> Admin Panel
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={handleLogout} className="text-destructive">
                      <LogOut className="h-4 w-4" /> Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/login">Log in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/register">Sign up</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </>
  );
}
