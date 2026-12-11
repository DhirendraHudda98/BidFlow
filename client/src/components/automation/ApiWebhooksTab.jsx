import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, KeyRound, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { automationApi } from '@/api/automation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const ALL_SCOPES = ['listings:read', 'listings:write', 'listings:publish', 'imports:write', 'webhooks:manage'];

export function ApiWebhooksTab({ statusData }) {
  const queryClient = useQueryClient();
  const allowApi = Boolean(statusData?.tierConfig?.allowApi);

  const [keyName, setKeyName] = useState('Production Integration');
  const [scopes, setScopes] = useState(['listings:read', 'listings:write']);
  const [newSecretKey, setNewSecretKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [newWebhookSecret, setNewWebhookSecret] = useState('');
  const [busy, setBusy] = useState(false);

  const keysQuery = useQuery({
    queryKey: ['automation', 'keys'],
    enabled: allowApi,
    queryFn: automationApi.listApiKeys,
  });

  const webhooksQuery = useQuery({
    queryKey: ['automation', 'webhooks'],
    enabled: allowApi,
    queryFn: automationApi.listWebhooks,
  });

  if (!allowApi) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-muted-foreground" />
            Seller API Requires Tier 2
          </CardTitle>
          <CardDescription>
            Upgrade to Tier 2 (or House Account) to generate API keys and receive HMAC-signed webhooks.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const toggleScope = (s) => {
    setScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    if (scopes.length === 0) {
      toast.error('Select at least one scope');
      return;
    }
    setBusy(true);
    try {
      const res = await automationApi.createApiKey({ name: keyName.trim(), scopes });
      setNewSecretKey(res.plainTextKey);
      await queryClient.invalidateQueries({ queryKey: ['automation', 'keys'] });
      toast.success('API key created — copy the secret now!');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to create API key');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeKey = async (id) => {
    setBusy(true);
    try {
      await automationApi.revokeApiKey(id);
      await queryClient.invalidateQueries({ queryKey: ['automation', 'keys'] });
      toast.success('API key revoked');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Revoke failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWebhook = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await automationApi.createWebhook({
        url: webhookUrl.trim(),
        events: ['listing.published', 'import.completed'],
      });
      setNewWebhookSecret(res.secret);
      setWebhookUrl('');
      await queryClient.invalidateQueries({ queryKey: ['automation', 'webhooks'] });
      toast.success('Webhook endpoint registered');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to register webhook');
    } finally {
      setBusy(false);
    }
  };

  const keys = keysQuery.data?.keys || [];
  const endpoints = webhooksQuery.data?.endpoints || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          Base URL: <code className="font-mono">/api/v1</code>
        </p>
        <a
          href="/api/docs"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          OpenAPI Docs &amp; Integration Guide <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* API Keys */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            API Keys (max 5 active)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {newSecretKey && (
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs space-y-1.5">
              <p className="font-semibold">Copy your new API key (shown only once):</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-background px-2 py-1 font-mono break-all">
                  {newSecretKey}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(newSecretKey);
                    toast.success('Copied API key');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={handleCreateKey} className="space-y-3 text-xs">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="key-name" className="text-xs">Key Name</Label>
                <Input id="key-name" value={keyName} onChange={(e) => setKeyName(e.target.value)} required />
              </div>
              <div>
                <Label className="text-xs">Scopes</Label>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {ALL_SCOPES.map((s) => (
                    <label key={s} className="inline-flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggleScope(s)} />
                      <span className="font-mono">{s}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <Button type="submit" size="sm" disabled={busy}>
              <Plus className="h-3.5 w-3.5 mr-1" /> Create API Key
            </Button>
          </form>

          <div className="space-y-2 text-xs">
            {keys.map((k) => (
              <div key={k._id} className="flex items-center justify-between rounded-xl border p-2.5">
                <div>
                  <span className="font-semibold">{k.name}</span>{' '}
                  <code className="text-muted-foreground">bf_live_{k.prefix}_...</code>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {(k.scopes || []).map((s) => (
                      <Badge key={s} variant="outline" className="text-[10px]">{s}</Badge>
                    ))}
                    {k.revokedAt && <Badge variant="destructive" className="text-[10px]">Revoked</Badge>}
                  </div>
                </div>
                {!k.revokedAt && (
                  <Button type="button" size="sm" variant="destructive" onClick={() => handleRevokeKey(k._id)}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Webhooks */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Webhook className="h-4 w-4 text-primary" />
            Webhook Endpoints
          </CardTitle>
          <CardDescription>
            Signed with HMAC-SHA256 via <code>X-BidFlow-Signature</code>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {newWebhookSecret && (
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
              <p className="font-semibold">Webhook Signing Secret (copy now):</p>
              <code className="font-mono break-all">{newWebhookSecret}</code>
            </div>
          )}

          <form onSubmit={handleCreateWebhook} className="flex flex-wrap gap-2">
            <Input
              placeholder="https://your-server.example.com/webhooks/bidflow"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              className="flex-1 min-w-[240px]"
              required
            />
            <Button type="submit" size="sm" disabled={busy}>
              Add Webhook
            </Button>
          </form>

          <div className="space-y-2">
            {endpoints.map((ep) => (
              <div key={ep._id} className="flex items-center justify-between rounded-xl border p-2.5">
                <div>
                  <span className="font-mono font-medium">{ep.url}</span>
                  <div className="flex gap-1.5 mt-1">
                    <Badge variant={ep.active ? 'default' : 'destructive'}>
                      {ep.active ? 'Active' : 'Disabled'}
                    </Badge>
                    <span className="text-muted-foreground">Failures: {ep.failureCount || 0}</span>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await automationApi.testWebhook(ep._id);
                      toast.success('Test webhook dispatched');
                    }}
                  >
                    <Send className="h-3 w-3 mr-1" /> Test
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await automationApi.deleteWebhook(ep._id);
                      await queryClient.invalidateQueries({ queryKey: ['automation', 'webhooks'] });
                      toast.success('Webhook deleted');
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
