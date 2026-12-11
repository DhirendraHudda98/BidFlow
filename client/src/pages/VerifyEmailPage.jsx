import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const verifyEmail = useAuthStore((s) => s.verifyEmail);

  const [status, setStatus] = useState(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(
    token ? 'Verifying your email address…' : 'Missing verification token.'
  );

  useEffect(() => {
    if (!token) return;
    verifyEmail(token)
      .then((user) => {
        setStatus('success');
        setMessage('Your email has been verified!');
        setTimeout(() => {
          navigate(user.accountType === 'seller' ? '/seller/onboarding' : '/', { replace: true });
        }, 1200);
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err.response?.data?.error?.message || 'Verification link is invalid or expired.');
      });
  }, [token, verifyEmail, navigate]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <Card className="max-w-md w-full text-center">
        <CardHeader>
          <div className="mx-auto mb-2">
            {status === 'success' ? (
              <CheckCircle2 className="h-12 w-12 text-success" />
            ) : status === 'error' ? (
              <XCircle className="h-12 w-12 text-destructive" />
            ) : (
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            )}
          </div>
          <CardTitle>Email Verification</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{message}</p>
          <Button asChild variant="outline">
            <Link to="/">Go to Home</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
