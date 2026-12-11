import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { notificationsApi } from '@/api/notifications';
import { getSocket } from '@/socket/socket';
import { useAuthStore } from '@/store/authStore';
import { playOutbidSound, playWinSound } from '@/lib/sound';

function isToday(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function NotificationsDropdown({ triggerClassName = 'relative rounded-full' }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    if (!accessToken) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    try {
      const data = await notificationsApi.list({ limit: 20 });
      setItems(data.items || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore transient errors
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) {
      setItems([]);
      setUnreadCount(0);
      return undefined;
    }
    load();
    const socket = getSocket(accessToken);

    const onOutbid = (payload) => {
      load();
      playOutbidSound();
      toast.warning(`Outbid on "${payload.title}"`, {
        description: `New highest bid is $${Number(payload.newPrice).toLocaleString()}`,
      });
    };

    const onEnded = (payload) => {
      load();
      if (user && payload.winner?.id === user._id) {
        playWinSound();
        confetti({ particleCount: 50, spread: 70, disableForReducedMotion: true });
        toast.success('Congratulations! You won the auction!', {
          description: `Final price: $${Number(payload.finalPrice).toLocaleString()}`,
        });
      }
    };

    socket.on('user:outbid', onOutbid);
    socket.on('auction:ended', onEnded);
    return () => {
      socket.off('user:outbid', onOutbid);
      socket.off('auction:ended', onEnded);
    };
  }, [accessToken, user, load]);

  const handleMarkAllRead = async () => {
    await notificationsApi.markRead();
    setUnreadCount(0);
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })));
  };

  const todayItems = items.filter((n) => isToday(n.createdAt));
  const earlierItems = items.filter((n) => !isToday(n.createdAt));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) load();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={triggerClassName}
          aria-label={`Notifications, ${unreadCount} unread`}
        >
          <Bell className="h-5 w-5" />
          <AnimatePresence>
            {unreadCount > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </motion.span>
            )}
          </AnimatePresence>
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <span className="font-display font-semibold text-sm">Notifications</span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 text-xs text-primary font-medium hover:underline"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-border">
          {items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground text-center">No notifications yet</p>
          ) : (
            <>
              {todayItems.length > 0 && (
                <div>
                  <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/40">
                    Today
                  </p>
                  {todayItems.map((n) => (
                    <Link
                      key={n._id}
                      to={`/auctions/${n.auctionId}`}
                      onClick={() => setOpen(false)}
                      className={`block px-4 py-3 text-sm hover:bg-muted/60 transition-colors ${
                        !n.readAt ? 'bg-primary/5' : ''
                      }`}
                    >
                      <p className="text-foreground">{n.message}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {new Date(n.createdAt).toLocaleTimeString()}
                      </p>
                    </Link>
                  ))}
                </div>
              )}

              {earlierItems.length > 0 && (
                <div>
                  <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/40">
                    Earlier
                  </p>
                  {earlierItems.map((n) => (
                    <Link
                      key={n._id}
                      to={`/auctions/${n.auctionId}`}
                      onClick={() => setOpen(false)}
                      className={`block px-4 py-3 text-sm hover:bg-muted/60 transition-colors ${
                        !n.readAt ? 'bg-primary/5' : ''
                      }`}
                    >
                      <p className="text-foreground">{n.message}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {new Date(n.createdAt).toLocaleDateString()}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
