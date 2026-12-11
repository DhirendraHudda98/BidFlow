import { useEffect, useState } from 'react';
import { MailWarning } from 'lucide-react';
import { toast } from 'sonner';
import { authApi } from '@/api/auth';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';

export function EmailVerificationBanner() {
  const user = useAuthStore((s) => s.user);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (!user || user.emailVerified) return null;

  const handleResend = async () => {
    setSending(true);
    try {
      const res = await authApi.resendVerification();
      if (res.alreadyVerified) {
        toast.success('Your email is already verified!');
      } else {
        toast.success('Verification email sent! Check your inbox.');
        setCooldown(60);
      }
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not resend verification email');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="status"
      className="bg-warning/15 border-b border-warning/30 px-4 py-2 text-xs font-medium text-foreground flex flex-wrap items-center justify-center gap-3"
    >
      <span className="inline-flex items-center gap-1.5">
        <MailWarning className="h-4 w-4 text-warning" />
        Please verify your email ({user.email}) before bidding or applying to sell.
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={sending || cooldown > 0}
        onClick={handleResend}
        className="h-7 px-3 text-xs"
      >
        {cooldown > 0 ? `Resend in ${cooldown}s` : sending ? 'Sending…' : 'Resend verification email'}
      </Button>
    </div>
  );
}
