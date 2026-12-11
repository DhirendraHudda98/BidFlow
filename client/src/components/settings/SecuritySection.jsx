import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Download,
  KeyRound,
  Laptop,
  Loader2,
  Mail,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function getPasswordStrength(pw = '') {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['bg-destructive', 'bg-amber-500', 'bg-yellow-500', 'bg-emerald-500', 'bg-emerald-600'];
  return { score, label: labels[score], color: colors[score] };
}

export default function SecuritySection() {
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  // Email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailReauthPassword, setEmailReauthPassword] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailBanner, setEmailBanner] = useState(null);

  // 2FA state
  const [reauthPassword, setReauthPassword] = useState('');
  const [setupData, setSetupData] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [backupCodes, setBackupCodes] = useState([]);
  const [disableCode, setDisableCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  // Sessions query
  const sessionsQuery = useQuery({
    queryKey: ['me-sessions'],
    queryFn: settingsApi.listSessions,
  });

  // Handle email confirm / cancel links
  useEffect(() => {
    const confirmToken = searchParams.get('confirmEmail');
    const cancelToken = searchParams.get('cancelEmail');
    if (!confirmToken && !cancelToken) return;

    const run = async () => {
      try {
        if (confirmToken) {
          await settingsApi.confirmEmailChange(confirmToken);
          await fetchMe();
          setEmailBanner({ type: 'success', text: 'Your email address has been updated.' });
        } else if (cancelToken) {
          await settingsApi.cancelEmailChange(cancelToken);
          setEmailBanner({
            type: 'warning',
            text: 'Email change cancelled and all sessions revoked for your security.',
          });
        }
      } catch (err) {
        setEmailBanner({
          type: 'error',
          text: err.response?.data?.error?.message || 'Link is invalid or expired.',
        });
      } finally {
        searchParams.delete('confirmEmail');
        searchParams.delete('cancelEmail');
        setSearchParams(searchParams, { replace: true });
      }
    };
    run();
  }, [searchParams, setSearchParams, fetchMe]);

  const strength = getPasswordStrength(newPassword);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    setPwdSaving(true);
    try {
      await settingsApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      queryClient.invalidateQueries({ queryKey: ['me-sessions'] });
      toast.success('Password updated and other sessions signed out');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to update password');
    } finally {
      setPwdSaving(false);
    }
  };

  const handleEmailChangeSubmit = async (e) => {
    e.preventDefault();
    setEmailSaving(true);
    try {
      await settingsApi.requestEmailChange({
        newEmail: newEmail.trim(),
        ...(emailReauthPassword ? { currentPassword: emailReauthPassword } : {}),
      });
      setNewEmail('');
      setEmailReauthPassword('');
      await fetchMe();
      toast.success('Confirmation link sent to your new email');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not request email change');
    } finally {
      setEmailSaving(false);
    }
  };

  const handleStart2FASetup = async (e) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      const data = await settingsApi.setup2FA(
        reauthPassword ? { currentPassword: reauthPassword } : {}
      );
      const qr = await QRCode.toDataURL(data.otpauthUrl, { width: 180, margin: 1 });
      setSetupData(data);
      setQrDataUrl(qr);
      setReauthPassword('');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not start 2FA setup');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleEnable2FA = async (e) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      const res = await settingsApi.enable2FA(totpCode.trim());
      setBackupCodes(res.backupCodes || []);
      setSetupData(null);
      setQrDataUrl('');
      setTotpCode('');
      await fetchMe();
      toast.success('Two-factor authentication enabled');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Invalid verification code');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleDisable2FA = async (e) => {
    e.preventDefault();
    setTwoFaBusy(true);
    try {
      await settingsApi.disable2FA({
        totpCode: disableCode.trim(),
        ...(disablePassword ? { currentPassword: disablePassword } : {}),
      });
      setDisableCode('');
      setDisablePassword('');
      setBackupCodes([]);
      await fetchMe();
      toast.success('Two-factor authentication disabled');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not disable 2FA');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const downloadBackupCodes = () => {
    const blob = new Blob([`BidFlow 2FA Backup Codes\n\n${backupCodes.join('\n')}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bidflow-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRevokeSession = async (id) => {
    try {
      await settingsApi.revokeSession(id);
      queryClient.invalidateQueries({ queryKey: ['me-sessions'] });
      toast.success('Session signed out');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to revoke session');
    }
  };

  const handleRevokeOthers = async () => {
    const pwd = window.prompt('Enter your password to sign out all other devices:');
    if (!pwd) return;
    try {
      await settingsApi.revokeOtherSessions({ currentPassword: pwd });
      queryClient.invalidateQueries({ queryKey: ['me-sessions'] });
      toast.success('All other sessions signed out');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to revoke sessions');
    }
  };

  return (
    <div className="space-y-6">
      {emailBanner && (
        <div
          className={`rounded-2xl border p-4 text-sm ${
            emailBanner.type === 'error'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {emailBanner.text}
        </div>
      )}

      {/* Password */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" />
            Change Password
          </CardTitle>
          <CardDescription>
            You cannot reuse any of your last 3 passwords. Other active sessions will be signed out.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-md">
            <div>
              <label htmlFor="curr-pwd" className="block text-sm font-medium mb-1">
                Current Password
              </label>
              <Input
                id="curr-pwd"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="new-pwd" className="block text-sm font-medium mb-1">
                New Password
              </label>
              <Input
                id="new-pwd"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
              {newPassword && (
                <div className="mt-2 space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className={`h-full transition-all ${strength.color}`}
                      style={{ width: `${(strength.score / 4) * 100}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">Strength: {strength.label}</p>
                </div>
              )}
            </div>
            <div>
              <label htmlFor="confirm-pwd" className="block text-sm font-medium mb-1">
                Confirm New Password
              </label>
              <Input
                id="confirm-pwd"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <Button type="submit" disabled={pwdSaving}>
              {pwdSaving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Email Change */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Email Address
          </CardTitle>
          <CardDescription>
            Current email: <span className="font-medium text-foreground">{user?.email}</span>
            {user?.pendingEmail && (
              <Badge variant="secondary" className="ml-2">
                Pending: {user.pendingEmail}
              </Badge>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleEmailChangeSubmit} className="space-y-4 max-w-md">
            <div>
              <label htmlFor="new-email" className="block text-sm font-medium mb-1">
                New Email Address
              </label>
              <Input
                id="new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="new-email@example.com"
                required
              />
            </div>
            <div>
              <label htmlFor="email-reauth" className="block text-sm font-medium mb-1">
                Current Password (for verification)
              </label>
              <Input
                id="email-reauth"
                type="password"
                value={emailReauthPassword}
                onChange={(e) => setEmailReauthPassword(e.target.value)}
                placeholder="Required unless recently verified"
              />
            </div>
            <Button type="submit" variant="outline" disabled={emailSaving}>
              {emailSaving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Send Confirmation Link
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Two-Factor Authentication */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {user?.totpEnabled ? (
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
            ) : (
              <ShieldOff className="h-5 w-5 text-muted-foreground" />
            )}
            Two-Factor Authentication (2FA)
            {user?.totpEnabled && <Badge className="ml-1">Enabled</Badge>}
          </CardTitle>
          <CardDescription>
            Protect your account with an authenticator app (TOTP) and single-use backup codes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {backupCodes.length > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <p className="text-sm font-semibold">
                Save your backup codes now — they will not be shown again:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs">
                {backupCodes.map((c) => (
                  <div key={c} className="rounded bg-background px-2 py-1 text-center border">
                    {c}
                  </div>
                ))}
              </div>
              <Button type="button" size="sm" variant="outline" onClick={downloadBackupCodes}>
                <Download className="h-4 w-4 mr-1.5" />
                Download Backup Codes
              </Button>
            </div>
          )}

          {!user?.totpEnabled && !setupData && (
            <form onSubmit={handleStart2FASetup} className="space-y-3 max-w-md">
              <div>
                <label htmlFor="2fa-reauth" className="block text-sm font-medium mb-1">
                  Confirm Password to Set Up 2FA
                </label>
                <Input
                  id="2fa-reauth"
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Current password"
                />
              </div>
              <Button type="submit" disabled={twoFaBusy}>
                {twoFaBusy && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                Set Up Authenticator App
              </Button>
            </form>
          )}

          {!user?.totpEnabled && setupData && (
            <form onSubmit={handleEnable2FA} className="space-y-4 max-w-md">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="Scan QR code with authenticator app"
                    className="rounded-xl border bg-white p-2 h-40 w-40"
                  />
                )}
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground text-sm">Scan with your authenticator app</p>
                  <p>Or enter this key manually:</p>
                  <code className="block rounded bg-muted px-2 py-1 font-mono text-foreground break-all">
                    {setupData.manualKey}
                  </code>
                </div>
              </div>
              <div>
                <label htmlFor="2fa-code" className="block text-sm font-medium mb-1">
                  Enter 6-Digit Verification Code
                </label>
                <Input
                  id="2fa-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  maxLength={10}
                  required
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={twoFaBusy}>
                  Verify & Enable 2FA
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSetupData(null);
                    setQrDataUrl('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {user?.totpEnabled && (
            <form onSubmit={handleDisable2FA} className="space-y-3 max-w-md">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                2FA is active on your account.
              </p>
              <div>
                <label htmlFor="disable-pwd" className="block text-sm font-medium mb-1">
                  Current Password
                </label>
                <Input
                  id="disable-pwd"
                  type="password"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password"
                />
              </div>
              <div>
                <label htmlFor="disable-code" className="block text-sm font-medium mb-1">
                  6-Digit 2FA or Backup Code
                </label>
                <Input
                  id="disable-code"
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  placeholder="123456 or ABCD-EFGH"
                  required
                />
              </div>
              <Button type="submit" variant="destructive" size="sm" disabled={twoFaBusy}>
                Disable 2FA
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Active Sessions */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Laptop className="h-5 w-5 text-primary" />
              Active Sessions
            </CardTitle>
            <CardDescription>Devices currently signed in to your account.</CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleRevokeOthers}>
            Sign out other devices
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {sessionsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading sessions...</p>}
          {sessionsQuery.data?.sessions?.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-4 py-3 text-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{s.deviceLabel}</span>
                  {s.isCurrent && <Badge variant="secondary">This device</Badge>}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  IP: {s.ip || 'Unknown'} · Last active {new Date(s.lastUsedAt).toLocaleString()}
                </p>
              </div>
              {!s.isCurrent && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRevokeSession(s.id)}
                >
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
