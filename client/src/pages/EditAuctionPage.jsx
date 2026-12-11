import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { auctionsApi } from '@/api/auctions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const editSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(140),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
  startPrice: z.coerce.number().positive('Start price must be positive'),
});

export function EditAuctionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(editSchema),
  });

  useEffect(() => {
    auctionsApi
      .getById(id)
      .then(({ auction }) => {
        reset({
          title: auction.title,
          description: auction.description,
          startPrice: auction.startPrice,
        });
      })
      .catch(() => {
        toast.error('Failed to load auction');
        navigate('/');
      })
      .finally(() => setLoading(false));
  }, [id, navigate, reset]);

  const onSubmit = async (values) => {
    setSaving(true);
    try {
      await auctionsApi.update(id, values);
      toast.success('Auction updated');
      navigate(`/auctions/${id}`);
    } catch (err) {
      toast.error(err.response?.data?.error?.message || 'Could not update auction');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8">
      <Card>
        <CardHeader>
          <CardTitle>Edit Scheduled Auction</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <Label htmlFor="edit-title">Title</Label>
              <Input id="edit-title" className="mt-1.5" {...register('title')} />
              {errors.title && (
                <p className="text-xs text-destructive mt-1">{errors.title.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="edit-desc">Description</Label>
              <Textarea id="edit-desc" rows={4} className="mt-1.5" {...register('description')} />
              {errors.description && (
                <p className="text-xs text-destructive mt-1">{errors.description.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="edit-price">Start Price ($)</Label>
              <Input
                id="edit-price"
                type="number"
                step="0.01"
                className="mt-1.5"
                {...register('startPrice')}
              />
              {errors.startPrice && (
                <p className="text-xs text-destructive mt-1">{errors.startPrice.message}</p>
              )}
            </div>
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? 'Saving…' : 'Save Changes'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
