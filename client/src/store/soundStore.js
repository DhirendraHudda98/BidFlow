import { create } from 'zustand';

function getInitialSound() {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem('bidflow-sound') === 'true';
}

export const useSoundStore = create((set) => ({
  enabled: getInitialSound(),
  toggle: () =>
    set((state) => {
      const next = !state.enabled;
      localStorage.setItem('bidflow-sound', String(next));
      return { enabled: next };
    }),
}));
