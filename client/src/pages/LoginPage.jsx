import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Gavel } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      await login(values);
      toast.success('Welcome back!');

      const { user, permissions } = useAuthStore.getState();
      let target = from;
      if (!from || from === '/' || from === '/login') {
        if (permissions?.['admin:overview'] || user?.role === 'admin') {
          target = '/admin';
        } else if (
          permissions?.['seller:review'] ||
          permissions?.['report:review'] ||
          user?.role === 'moderator'
        ) {
          target = '/staff';
        }
      }
      navigate(target, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error?.message || 'Login failed';
      setServerError(msg);
      toast.error(msg);
    }
  };

  return (
    <div className="min-h-[82vh] grid grid-cols-1 lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between bg-primary text-primary-foreground p-12">
        <div className="flex items-center gap-2 font-display font-bold text-xl">
          <Gavel className="h-6 w-6" /> BidFlow
        </div>
        <div className="space-y-4 max-w-md">
          <h2 className="fluid-h1 font-bold">Bid live. Win in real time.</h2>
          <p className="text-sm opacity-85 leading-relaxed">
            Concurrency-safe bidding, instant outbid alerts, and fair 60-second anti-sniping
            extensions on every auction.
          </p>
        </div>
        <p className="text-xs opacity-95">Demo password: password123 (alice@bidflow.dev)</p>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h1 className="fluid-h2 font-bold">Log in to BidFlow</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Enter your credentials to place bids and manage listings.
            </p>
          </div>

          {serverError && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive font-medium"
            >
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                type="email"
                placeholder="you@example.com"
                className="mt-1.5"
                {...register('email')}
              />
              {errors.email && (
                <p className="text-xs text-destructive mt-1">{errors.email.message}</p>
              )}
            </div>

            <div>
              <Label htmlFor="login-pwd">Password</Label>
              <div className="relative mt-1.5">
                <Input
                  id="login-pwd"
                  type={showPwd ? 'text' : 'password'}
                  placeholder="••••••••"
                  className="pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-destructive mt-1">{errors.password.message}</p>
              )}
            </div>

            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? 'Signing in…' : 'Log in'}
            </Button>
          </form>

          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">OR</span>
            <Separator className="flex-1" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => toast.info('OAuth sign-in is disabled in local demo')}
            >
              Google
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => toast.info('OAuth sign-in is disabled in local demo')}
            >
              GitHub
            </Button>
          </div>

          <p className="text-center text-sm text-muted-foreground">
            Don&apos;t have an account?{' '}
            <Link to="/register" className="text-primary font-semibold hover:underline">
              Sign up
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
