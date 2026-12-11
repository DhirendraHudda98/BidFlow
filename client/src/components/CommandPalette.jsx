import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import { Gavel, Heart, Home, LayoutDashboard, LogOut, Moon, Plus, Search, Shield, Sun } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { auctionsApi } from '@/api/auctions';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';

export function CommandPalette({ open, onOpenChange }) {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { dark, toggle } = useThemeStore();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(() => {
      auctionsApi
        .list({ q: query.trim() || undefined, status: 'live', limit: 6 })
        .then((res) => {
          if (active) setResults(res.items || []);
        })
        .catch(() => {});
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open]);

  const run = (fn) => {
    onOpenChange(false);
    fn();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 overflow-hidden max-w-lg">
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <Command label="Command Menu" className="w-full">
          <div className="flex items-center border-b border-border px-4">
            <Search className="h-4 w-4 text-muted-foreground mr-2.5 shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search live auctions or jump to a page..."
              className="flex h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
              No matching auctions or commands.
            </Command.Empty>

            {results.length > 0 && (
              <Command.Group heading="Live Auctions" className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                {results.map((auction) => (
                  <Command.Item
                    key={auction._id}
                    value={`${auction.title} ${auction.category}`}
                    onSelect={() => run(() => navigate(`/auctions/${auction._id}`))}
                    className="flex items-center justify-between rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Gavel className="h-4 w-4 text-primary shrink-0" />
                      <span className="truncate">{auction.title}</span>
                    </span>
                    <span className="tabular-nums font-semibold text-xs ml-2">
                      ${Number(auction.currentPrice).toLocaleString()}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group heading="Navigation" className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
              <Command.Item
                onSelect={() => run(() => navigate('/'))}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
              >
                <Home className="h-4 w-4" /> Home
              </Command.Item>
              <Command.Item
                onSelect={() => run(() => navigate('/auctions/new'))}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
              >
                <Plus className="h-4 w-4" /> Sell an Item
              </Command.Item>
              <Command.Item
                onSelect={() => run(() => navigate('/watchlist'))}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
              >
                <Heart className="h-4 w-4" /> Watchlist
              </Command.Item>
              {user && (
                <Command.Item
                  onSelect={() => run(() => navigate('/dashboard'))}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
                >
                  <LayoutDashboard className="h-4 w-4" /> Dashboard
                </Command.Item>
              )}
              {user?.role === 'admin' && (
                <Command.Item
                  onSelect={() => run(() => navigate('/admin'))}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
                >
                  <Shield className="h-4 w-4" /> Admin Panel
                </Command.Item>
              )}
            </Command.Group>

            <Command.Group heading="Preferences" className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
              <Command.Item
                onSelect={() => run(toggle)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-foreground cursor-pointer aria-selected:bg-muted"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                Switch to {dark ? 'Light' : 'Dark'} Mode
              </Command.Item>
              {user && (
                <Command.Item
                  onSelect={() => run(logout)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-destructive cursor-pointer aria-selected:bg-muted"
                >
                  <LogOut className="h-4 w-4" /> Sign out
                </Command.Item>
              )}
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
