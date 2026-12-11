import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Gavel, ShoppingBag, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  accountType: z.enum(['buyer', 'seller']).default('buyer'),
});

function getStrength(pwd = '') {
  let score = 0;
  if (pwd.length >= 8) score += 1;
  if (/[A-Z]/.test(pwd)) score += 1;
  if (/[0-9]/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1;
  return score;
}

export function RegisterPage() {
  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');
  const registerUser = useAuthStore((s) => s.register);
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { accountType: 'buyer' },
  });

  const accountType = watch('accountType');

  const strength = getStrength(watch('password'));
  const strengthLabels = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
  const strengthColors = ['bg-muted', 'bg-destructive', 'bg-warning', 'bg-primary', 'bg-success'];

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const created = await registerUser(values);
      toast.success('Account created! Please check your email to verify.');
      navigate(created.accountType === 'seller' ? '/seller/onboarding' : '/');
    } catch (err) {
      const msg = err.response?.data?.error?.message || 'Registration failed';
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
          <h2 className="fluid-h1 font-bold">Start buying &amp; selling live.</h2>
          <p className="text-sm opacity-85 leading-relaxed">
            Create an account to list items in 4 easy steps, track your watchlist, and compete in
            real-time rooms.
          </p>
        </div>
        <p className="text-xs opacity-70">Protected with bcrypt &amp; HTTP-only refresh tokens.</p>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h1 className="fluid-h2 font-bold">Create your account</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Join BidFlow to bid and list in real time.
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
              <Label>Account Type</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1.5" role="radiogroup" aria-label="Account type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'buyer'}
                  onClick={() => setValue('accountType', 'buyer')}
                  className={`p-3.5 rounded-2xl border text-left transition ${
                    accountType === 'buyer'
                      ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <ShoppingBag className="h-5 w-5 text-primary mb-2" />
                  <p className="font-display font-semibold text-sm">Buyer</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    I want to bid and win items.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'seller'}
                  onClick={() => setValue('accountType', 'seller')}
                  className={`p-3.5 rounded-2xl border text-left transition ${
                    accountType === 'seller'
                      ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                      : 'border-border bg-card hover:bg-muted/50'
                  }`}
                >
                  <Store className="h-5 w-5 text-primary mb-2" />
                  <p className="font-display font-semibold text-sm">Seller</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    I want to list items. Requires a quick verification (~24h review) before publishing.
                  </p>
                </button>
              </div>
            </div>

            <div>
              <Label htmlFor="reg-name">Full Name</Label>
              <Input
                id="reg-name"
                placeholder="Alex Morgan"
                className="mt-1.5"
                {...register('name')}
              />
              {errors.name && (
                <p className="text-xs text-destructive mt-1">{errors.name.message}</p>
              )}
            </div>

            <div>
              <Label htmlFor="reg-email">Email</Label>
              <Input
                id="reg-email"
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
              <Label htmlFor="reg-pwd">Password</Label>
              <div className="relative mt-1.5">
                <Input
                  id="reg-pwd"
                  type={showPwd ? 'text' : 'password'}
                  placeholder="At least 8 characters"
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
              <div className="mt-2 space-y-1">
                <div className="grid grid-cols-4 gap-1.5 h-1.5">
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      className={`rounded-full transition-colors ${
                        strength >= lvl ? strengthColors[strength] : 'bg-muted'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Strength: {strengthLabels[strength]}
                </p>
              </div>
              {errors.password && (
                <p className="text-xs text-destructive mt-1">{errors.password.message}</p>
              )}
            </div>

            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting ? 'Creating account…' : 'Sign up'}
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
              onClick={() => toast.info('OAuth sign-up is disabled in local demo')}
            >
              Google
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => toast.info('OAuth sign-up is disabled in local demo')}
            >
              GitHub
            </Button>
          </div>

          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link to="/login" className="text-primary font-semibold hover:underline">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
