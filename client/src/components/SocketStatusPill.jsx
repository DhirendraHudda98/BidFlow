import { useEffect, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { getSocket } from '@/socket/socket';
import { useAuthStore } from '@/store/authStore';

export function SocketStatusPill() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket(accessToken);
    setConnected(socket.connected);

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [accessToken]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1 text-xs font-medium text-foreground shadow-soft"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connected ? 'bg-success animate-pulse' : 'bg-warning animate-pulse'
            }`}
          />
          <span className="hidden sm:inline">{connected ? 'Live' : 'Reconnecting…'}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {connected
          ? 'Real-time Socket.IO connection active'
          : 'Reconnecting to live bidding server…'}
      </TooltipContent>
    </Tooltip>
  );
}
