import { useEffect, useState, useSyncExternalStore } from 'react';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

// Single shared 1-second clock so all LotCards share one interval
let sharedNow = Date.now();
let sharedTimer = null;
const listeners = new Set();

function subscribeTick(listener) {
  listeners.add(listener);
  if (!sharedTimer && typeof window !== 'undefined') {
    sharedNow = Date.now();
    sharedTimer = window.setInterval(() => {
      sharedNow = Date.now();
      listeners.forEach((fn) => fn());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && sharedTimer !== null) {
      window.clearInterval(sharedTimer);
      sharedTimer = null;
    }
  };
}

function getTickSnapshot() {
  return sharedNow;
}

export function useNowTick() {
  return useSyncExternalStore(subscribeTick, getTickSnapshot, getTickSnapshot);
}

export function computeRemaining(endsAt, nowMs = Date.now(), offsetMs = 0) {
  if (!endsAt) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalSeconds: 0,
      isUrgent: false,
      isUnder24h: false,
      isEnded: true,
      label: 'Ended',
    };
  }

  const diffMs = Math.max(0, new Date(endsAt).getTime() - (nowMs + offsetMs));
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / SECONDS_PER_DAY);
  const hours = Math.floor((totalSeconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  let label = 'Ended';
  if (totalSeconds > 0) {
    if (days > 0) label = `${days}d ${hours}h`;
    else if (hours > 0) label = `${hours}h ${minutes}m ${seconds}s`;
    else label = `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }

  return {
    days,
    hours,
    minutes,
    seconds,
    totalSeconds,
    isUrgent: totalSeconds > 0 && totalSeconds < SECONDS_PER_HOUR,
    isUnder24h: totalSeconds > 0 && totalSeconds < SECONDS_PER_DAY,
    isEnded: totalSeconds <= 0,
    label,
  };
}

export function useSharedCountdown(endsAt, offsetMs = 0) {
  const nowMs = useNowTick();
  return computeRemaining(endsAt, nowMs, offsetMs);
}

export function useCountdown(endsAt, offsetMs = 0) {
  const [remaining, setRemaining] = useState(() => computeRemaining(endsAt, Date.now(), offsetMs));

  useEffect(() => {
    setRemaining(computeRemaining(endsAt, Date.now(), offsetMs));
    const timer = setInterval(() => {
      setRemaining(computeRemaining(endsAt, Date.now(), offsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [endsAt, offsetMs]);

  return remaining;
}
