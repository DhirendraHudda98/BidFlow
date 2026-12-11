import { create } from 'zustand';

function getInitialDark() {
  if (typeof window === 'undefined') return false;
  const saved = localStorage.getItem('bidflow-theme');
  if (saved) return saved === 'dark';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function applyTheme(dark) {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', dark);
  }
}

const initialDark = getInitialDark();
applyTheme(initialDark);

export const useThemeStore = create((set) => ({
  dark: initialDark,
  setTheme: (dark) => {
    localStorage.setItem('bidflow-theme', dark ? 'dark' : 'light');
    applyTheme(dark);
    set({ dark });
  },
  toggle: () =>
    set((state) => {
      const next = !state.dark;
      localStorage.setItem('bidflow-theme', next ? 'dark' : 'light');
      applyTheme(next);
      return { dark: next };
    }),
}));
