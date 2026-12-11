import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Layers, Plus, Trash2 } from 'lucide-react';
import { adminOpsApi } from '@/api/adminOps';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AdminContentPage() {
  const queryClient = useQueryClient();
  const [catName, setCatName] = useState('');
  const [bannerText, setBannerText] = useState('');
  const [bannerTheme, setBannerTheme] = useState('info');

  const catsQuery = useQuery({
    queryKey: ['admin', 'categories'],
    queryFn: adminOpsApi.listCategories,
  });
  const bannersQuery = useQuery({
    queryKey: ['admin', 'banners'],
    queryFn: adminOpsApi.listBanners,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'categories'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'banners'] });
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    try {
      await adminOpsApi.createCategory({ name: catName.trim() });
      setCatName('');
      refresh();
      toast.success('Category added');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to create category');
    }
  };

  const handleMove = async (idx, dir) => {
    const list = [...(catsQuery.data?.items || [])];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(target, 0, moved);
    await adminOpsApi.reorderCategories(list.map((c) => c._id));
    refresh();
  };

  const handleAddBanner = async (e) => {
    e.preventDefault();
    try {
      await adminOpsApi.createBanner({ text: bannerText.trim(), theme: bannerTheme });
      setBannerText('');
      refresh();
      toast.success('Site banner created');
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Failed to create banner');
    }
  };

  const categories = catsQuery.data?.items || [];
  const banners = bannersQuery.data?.items || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Layers className="h-5 w-5 text-primary" />
          Categories & Site Banners
        </h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Categories</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAddCategory} className="flex gap-2 max-w-md">
            <Input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="New category name..."
              required
            />
            <Button type="submit" size="sm">
              <Plus className="h-4 w-4 mr-1" />
              Add
            </Button>
          </form>

          <div className="divide-y divide-border/60 text-sm">
            {categories.map((c, idx) => (
              <div key={c._id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">/{c.slug}</span>
                  <Badge variant={c.active ? 'secondary' : 'outline'}>
                    {c.active ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="ghost" onClick={() => handleMove(idx, -1)} aria-label="Move up">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => handleMove(idx, 1)} aria-label="Move down">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={async () => {
                      await adminOpsApi.deleteCategory(c._id);
                      refresh();
                    }}
                    aria-label="Delete category"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Site Banners</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAddBanner} className="flex flex-wrap gap-2">
            <Input
              value={bannerText}
              onChange={(e) => setBannerText(e.target.value)}
              placeholder="Banner announcement text..."
              className="flex-1 min-w-[220px]"
              required
            />
            <select
              aria-label="Banner theme"
              value={bannerTheme}
              onChange={(e) => setBannerTheme(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="success">Success</option>
              <option value="danger">Danger</option>
            </select>
            <Button type="submit" size="sm">Create Banner</Button>
          </form>

          <div className="divide-y divide-border/60 text-sm">
            {banners.map((b) => (
              <div key={b._id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <span className="font-medium">{b.text}</span>
                  <Badge variant="outline" className="ml-2 capitalize">{b.theme}</Badge>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await adminOpsApi.deleteBanner(b._id);
                    refresh();
                  }}
                >
                  Delete
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
