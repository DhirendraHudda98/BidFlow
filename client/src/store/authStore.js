import { create } from 'zustand';
import { authApi } from '../api/auth';
import { configureAuthInterceptors } from '../api/client';

export const useAuthStore = create((set) => ({
  user: null,
  permissions: {},
  accessToken: null,
  initialized: false,

  setAuth: (user, accessToken, permissions = {}) => set({ user, accessToken, permissions }),

  init: async () => {
    try {
      const { accessToken } = await authApi.refresh();
      set({ accessToken });
      const { user, permissions = {} } = await authApi.me();
      set({ user, permissions, initialized: true });
    } catch {
      set({ user: null, permissions: {}, accessToken: null, initialized: true });
    }
  },

  register: async (payload) => {
    const data = await authApi.register(payload);
    set({
      user: data.user,
      permissions: data.permissions || {},
      accessToken: data.accessToken,
      initialized: true,
    });
    return data.user;
  },

  login: async (payload) => {
    const data = await authApi.login(payload);
    set({
      user: data.user,
      permissions: data.permissions || {},
      accessToken: data.accessToken,
      initialized: true,
    });
    return data.user;
  },

  verifyEmail: async (token) => {
    const data = await authApi.verifyEmail(token);
    set((state) => ({
      ...state,
      user: data.user,
      permissions: data.permissions || {},
    }));
    return data.user;
  },

  becomeSeller: async () => {
    const data = await authApi.becomeSeller();
    set((state) => ({
      ...state,
      user: data.user,
      permissions: data.permissions || {},
    }));
    return data.user;
  },

  refreshMe: async () => {
    const data = await authApi.me();
    set((state) => ({
      ...state,
      user: data.user,
      permissions: data.permissions || {},
    }));
    return data.user;
  },

  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      set({ user: null, permissions: {}, accessToken: null });
    }
  },
}));

configureAuthInterceptors({
  getToken: () => useAuthStore.getState().accessToken,
  onTokenRefreshed: (token) => useAuthStore.setState({ accessToken: token }),
  onAuthFailure: () => useAuthStore.setState({ user: null, permissions: {}, accessToken: null }),
});
