import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { settingsApi } from '@/api/settings';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function maskPreviewName(name = 'Bidder') {
  const t = name.trim();
  if (t.length <= 2) return `${t[0] || '*'}*`;
  return `${t.slice(0, 2)}${'*'.repeat(Math.min(4, Math.max(2, t.length - 3)))}${t.slice(-1)}`;
}

export default function ProfileSection({ privacy }) {
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const fileRef = useRef(null);

  const [name, setName] = useState(user?.name || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [location, setLocation] = useState(user?.location || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setBio(user.bio || '');
      setLocation(user.location || '');
      setAvatarUrl(user.avatarUrl || '');
    }
  }, [user]);

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Avatar must be 2 MB or smaller');
      return;
    }
    setUploading(true);
    try {
      const res = await settingsApi.uploadAvatar(file);
      setAvatarUrl(res.avatarUrl);
      await fetchMe();
      toast.success('Avatar updated');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to upload avatar');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setSaving(true);
    try {
      await settingsApi.updateProfile({ avatarUrl: '' });
      setAvatarUrl('');
      await fetchMe();
      toast.success('Avatar removed');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not remove avatar');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await settingsApi.updateProfile({
        name: name.trim(),
        bio: bio.trim(),
        location: location.trim(),
      });
      await fetchMe();
      toast.success('Profile saved');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const initials = (name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Public Profile</CardTitle>
        <CardDescription>
          Update your avatar, bio, and how your name is displayed across BidFlow.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name || 'Profile avatar'}
              className="h-16 w-16 rounded-full object-cover border border-border"
            />
          ) : (
            <div className="h-16 w-16 rounded-full bg-primary/10 text-primary font-display font-bold flex items-center justify-center text-lg">
              {initials}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
              className="hidden"
              id="avatar-upload-input"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Camera className="h-4 w-4 mr-1.5" />}
              Upload Avatar
            </Button>
            {avatarUrl && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={handleRemoveAvatar}
              >
                <Trash2 className="h-4 w-4 mr-1" />
                Remove
              </Button>
            )}
            <span className="text-xs text-muted-foreground">JPG, PNG, or WebP up to 2 MB</span>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-sm font-medium mb-1">
              Display Name
            </label>
            <Input
              id="profile-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={60}
              required
            />
            <p className="text-xs text-muted-foreground mt-1">
              Public bid history preview:{' '}
              <span className="font-medium text-foreground">
                {privacy?.showFullBidderName ? name || 'Bidder' : maskPreviewName(name || 'Bidder')}
              </span>
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="profile-bio" className="text-sm font-medium">
                Bio
              </label>
              <span className="text-xs text-muted-foreground">{bio.length}/280</span>
            </div>
            <textarea
              id="profile-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={280}
              rows={3}
              placeholder="Tell buyers or sellers a bit about your collecting interests..."
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label htmlFor="profile-location" className="block text-sm font-medium mb-1">
              Location
            </label>
            <Input
              id="profile-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              maxLength={80}
              placeholder="e.g. Austin, TX"
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Save Profile
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
