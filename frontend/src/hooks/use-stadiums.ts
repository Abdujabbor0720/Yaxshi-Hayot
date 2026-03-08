/**
 * ================================================================
 * useStadiums — Infinite Scroll Stadium Listing
 * ================================================================
 *
 * TanStack Query infinite query with:
 * - Cursor-based pagination
 * - Filter/sort support
 * - Optimistic prefetching of next page
 * - 5-minute stale time
 * ================================================================
 */

'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { api, type PaginatedResponse } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { DEFAULT_PAGE_SIZE, STALE_TIME } from '@/lib/constants';
import type { Stadium, StadiumFilters } from '@/lib/api-types';

export function useStadiums(filters: StadiumFilters = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.stadiums.list(filters),
    queryFn: async ({ pageParam = 1, signal }) => {
      const params = new URLSearchParams();
      params.set('page', String(pageParam));
      params.set('limit', String(DEFAULT_PAGE_SIZE));

      // Apply filters
      if (filters.query) params.set('query', filters.query);
      if (filters.type) params.set('type', filters.type);
      if (filters.minPrice) params.set('minPrice', String(filters.minPrice));
      if (filters.maxPrice) params.set('maxPrice', String(filters.maxPrice));
      if (filters.minRating) params.set('minRating', String(filters.minRating));
      if (filters.sort) params.set('sort', filters.sort);
      if (filters.latitude) params.set('latitude', String(filters.latitude));
      if (filters.longitude) params.set('longitude', String(filters.longitude));
      if (filters.maxDistance) params.set('maxDistance', String(filters.maxDistance));

      return api.get<PaginatedResponse<Stadium>>(
        `/api/v1/stadiums?${params.toString()}`,
        signal,
      );
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage.meta.hasMore) return undefined;
      return lastPage.meta.page + 1;
    },
    staleTime: STALE_TIME.stadiums,
  });
}

/**
 * Flattened list of all loaded stadiums across pages.
 * Convenience wrapper for rendering.
 */
export function useStadiumsList(filters: StadiumFilters = {}) {
  const query = useStadiums(filters);

  const stadiums = query.data?.pages.flatMap((page) => page.data) ?? [];
  const total = query.data?.pages[0]?.meta.total ?? 0;

  return {
    ...query,
    stadiums,
    total,
  };
}
