import { useAuthStore } from '@/store/authStore';

export function usePermissions() {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);

  const can = (permission) => Boolean(permissions?.[permission]);

  return { user, permissions, can };
}
