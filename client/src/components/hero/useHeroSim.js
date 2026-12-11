import { useCallback, useEffect, useRef, useState } from 'react';
import { LOTS, MASKED_BIDDERS } from './heroData';

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function normalizeLots(sourceLots) {
  return sourceLots.map((lot) => ({
    ...lot,
    currentBid: lot.currentBid ?? lot.startBid,
    bidCount: lot.bidCount ?? randomInt(4, 14),
    watchers: lot.watchers ?? randomInt(60, 220),
    endsInSec: lot.endsInSec ?? randomInt(180, 900),
    userStatus: 'none',
    lastBidChip: null,
    recentBids: lot.recentBids ?? [],
  }));
}

export function useHeroSim({ lots: externalLots, socket, activeIdx }) {
  const isLiveMode = Boolean(externalLots && externalLots.length > 0 && socket);
  const [lotStates, setLotStates] = useState(() =>
    normalizeLots(externalLots && externalLots.length > 0 ? externalLots : LOTS)
  );
  const [flashTick, setFlashTick] = useState(0);
  const [announcedPrice, setAnnouncedPrice] = useState('');

  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;

  const lastAnnounceRef = useRef(0);

  useEffect(() => {
    if (externalLots && externalLots.length > 0) {
      setLotStates(normalizeLots(externalLots));
    }
  }, [externalLots]);

  const activeLot = lotStates[activeIdx] || lotStates[0];

  // Throttled aria-live announcement (at most once per 5 seconds)
  useEffect(() => {
    if (!activeLot) return;
    const now = Date.now();
    if (now - lastAnnounceRef.current >= 5000) {
      lastAnnounceRef.current = now;
      setAnnouncedPrice(`${activeLot.name} current bid $${activeLot.currentBid}`);
    }
  }, [activeLot]);

  const applyBid = useCallback((targetIndex, amount, bidderName, isUser = false) => {
    const now = Date.now();
    setLotStates((prev) =>
      prev.map((lot, idx) => {
        if (idx !== targetIndex) return lot;
        const delta = Math.max(lot.increment, amount - lot.currentBid);
        const nextUserStatus = isUser
          ? 'winning'
          : lot.userStatus === 'winning'
          ? 'outbid'
          : lot.userStatus;

        return {
          ...lot,
          currentBid: amount,
          bidCount: lot.bidCount + 1,
          userStatus: nextUserStatus,
          lastBidChip: {
            delta,
            bidder: bidderName,
            key: `${now}-${Math.random()}`,
          },
          recentBids: [
            { id: `${now}-${Math.random()}`, bidder: bidderName, amount, ts: now },
            ...lot.recentBids.slice(0, 2),
          ],
        };
      })
    );

    if (targetIndex === activeIdxRef.current) {
      setFlashTick((t) => t + 1);
    }
  }, []);

  // Countdown tick (1s)
  useEffect(() => {
    const interval = setInterval(() => {
      setLotStates((prev) =>
        prev.map((lot) => ({
          ...lot,
          endsInSec: lot.endsInSec > 1 ? lot.endsInSec - 1 : randomInt(180, 900),
        }))
      );
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Live socket listener when socket + externalLots are provided
  useEffect(() => {
    if (!isLiveMode || !socket) return undefined;

    const onBidNew = (payload) => {
      const targetIndex = lotStates.findIndex((l) => l.id === payload.auctionId);
      if (targetIndex === -1) return;
      const bidder = payload.bid?.bidderName || 'Bi***r';
      applyBid(targetIndex, payload.currentPrice, bidder, false);
    };

    socket.on('bid:new', onBidNew);
    return () => socket.off('bid:new', onBidNew);
  }, [isLiveMode, socket, lotStates, applyBid]);

  // Simulated front-lot bids every 2 to 6 seconds
  useEffect(() => {
    if (isLiveMode) return undefined;
    let timer = null;

    const scheduleNext = () => {
      const delay = randomInt(2000, 6000);
      timer = setTimeout(() => {
        const idx = activeIdxRef.current;
        setLotStates((prev) => {
          const current = prev[idx];
          if (!current) return prev;
          const mult = randomInt(1, 3);
          const nextAmount = current.currentBid + current.increment * mult;
          const bidder = MASKED_BIDDERS[randomInt(0, MASKED_BIDDERS.length - 1)];
          const now = Date.now();
          return prev.map((lot, j) => {
            if (j !== idx) return lot;
            return {
              ...lot,
              currentBid: nextAmount,
              bidCount: lot.bidCount + 1,
              userStatus: lot.userStatus === 'winning' ? 'outbid' : lot.userStatus,
              lastBidChip: {
                delta: nextAmount - current.currentBid,
                bidder,
                key: `${now}-${Math.random()}`,
              },
              recentBids: [
                { id: `${now}-${Math.random()}`, bidder, amount: nextAmount, ts: now },
                ...lot.recentBids.slice(0, 2),
              ],
            };
          });
        });
        setFlashTick((t) => t + 1);
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [isLiveMode]);

  // Simulated background-lot bids every 8 to 14 seconds
  useEffect(() => {
    if (isLiveMode) return undefined;
    let timer = null;

    const scheduleBg = () => {
      const delay = randomInt(8000, 14000);
      timer = setTimeout(() => {
        setLotStates((prev) => {
          if (prev.length <= 1) return prev;
          let idx = randomInt(0, prev.length - 1);
          if (idx === activeIdxRef.current) {
            idx = (idx + 1) % prev.length;
          }
          const target = prev[idx];
          const nextAmount = target.currentBid + target.increment * randomInt(1, 2);
          const bidder = MASKED_BIDDERS[randomInt(0, MASKED_BIDDERS.length - 1)];
          const now = Date.now();
          return prev.map((lot, j) =>
            j === idx
              ? {
                  ...lot,
                  currentBid: nextAmount,
                  bidCount: lot.bidCount + 1,
                  recentBids: [
                    { id: `${now}-${Math.random()}`, bidder, amount: nextAmount, ts: now },
                    ...lot.recentBids.slice(0, 2),
                  ],
                }
              : lot
          );
        });
        scheduleBg();
      }, delay);
    };

    scheduleBg();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [isLiveMode]);

  const placeQuickBid = useCallback(
    (multiplier) => {
      const idx = activeIdxRef.current;
      const current = lotStates[idx];
      if (!current) return;
      const nextAmount = current.currentBid + current.increment * multiplier;

      if (isLiveMode && socket) {
        socket.emit('bid:place', {
          auctionId: current.id,
          amount: nextAmount,
          idempotencyKey: `hero-${current.id}-${Date.now()}`,
        });
      }

      applyBid(idx, nextAmount, 'You', true);
    },
    [lotStates, isLiveMode, socket, applyBid]
  );

  return {
    lotStates,
    activeLot,
    flashTick,
    announcedPrice,
    placeQuickBid,
  };
}
