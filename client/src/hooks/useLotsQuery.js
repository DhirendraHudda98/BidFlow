import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import apiClient from '@/api/client';
import { auctionsApi } from '@/api/auctions';

export function dedupeLotsById(items = []) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item?._id || seen.has(item._id)) continue;
    seen.add(item._id);
    out.push(item);
  }
  return out;
}

export function useCategoriesQuery() {
  return useQuery({
    queryKey: ['content', 'active'],
    queryFn: () => apiClient.get('/content/active').then((r) => r.data),
    staleTime: 60_000,
  });
}

export function useEndingSoonQuery(limit = 10) {
  const query = useQuery({
    queryKey: ['auctions', 'endingSoon', limit],
    queryFn: () => auctionsApi.list({ status: 'live', sort: 'endingSoon', page: 1, limit }),
  });

  const items = useMemo(() => dedupeLotsById(query.data?.items || []), [query.data]);
  return { ...query, items };
}

export function useLotsQuery({ status, category, q, chip, maxPrice, sort, page, limit = 12 }) {
  const query = useQuery({
    queryKey: ['auctions', { status, category, q, chip, maxPrice, sort, page, limit }],
    queryFn: () =>
      auctionsApi.list({
        status: status === 'all' ? undefined : status,
        category: category || undefined,
        q: q || undefined,
        chip: chip && chip !== 'all' ? chip : undefined,
        maxPrice: maxPrice || undefined,
        sort,
        page,
        limit,
      }),
    placeholderData: keepPreviousData,
  });

  const items = useMemo(() => dedupeLotsById(query.data?.items || []), [query.data]);
  return {
    ...query,
    items,
    total: query.data?.total || 0,
  };
}
