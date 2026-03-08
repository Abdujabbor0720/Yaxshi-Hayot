/**
 * ================================================================
 * useFavorites — Favorite Stadiums Management
 * ================================================================
 *
 * - List user's favorites
 * - Toggle favorite with optimistic updates
 * - Check if specific stadium is favorited
 * ================================================================
 */

'use client';

import {
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api, type PaginatedResponse } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { STALE_TIME } from '@/lib/constants';
import { useHaptic } from '@/hooks/use-haptic';
import type { FavoriteStadium } from '@/lib/api-types';

/**
 * Fetch all user's favorite stadiums.
 */
export function useFavorites() {
  return useQuery({
    queryKey: queryKeys.favorites.list(),
    queryFn: ({ signal }) =>
      api.get<PaginatedResponse<FavoriteStadium>>(
        '/api/v1/favorites',
        signal,
      ),
    staleTime: STALE_TIME.favorites,
  });
}

/**
 * Check if a specific stadium is favorited.
 */
export function useIsFavorite(stadiumId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.favorites.check(stadiumId!),
    queryFn: ({ signal }) =>
      api.get<{ isFavorite: boolean }>(
        `/api/v1/favorites/check/${stadiumId}`,
        signal,
      ),
    enabled: !!stadiumId,
    staleTime: STALE_TIME.favorites,
  });
}

/**
 * Toggle favorite status on a stadium.
 * Optimistic update — instantly reflects in UI.
 */
export function useToggleFavorite() {
  const queryClient = useQueryClient();
  const { selection } = useHaptic();

  return useMutation({
    mutationFn: async (stadiumId: string) => {
      return api.post<{ isFavorite: boolean }>(
        `/api/v1/favorites/toggle/${stadiumId}`,
      );
    },

    // Optimistic update: toggle the check cache instantly
    onMutate: async (stadiumId) => {
      selection(); // Haptic on tap

      await queryClient.cancelQueries({
        queryKey: queryKeys.favorites.check(stadiumId),
      });

      const previous = queryClient.getQueryData<{ isFavorite: boolean }>(
        queryKeys.favorites.check(stadiumId),
      );

      queryClient.setQueryData(
        queryKeys.favorites.check(stadiumId),
        (old: { isFavorite: boolean } | undefined) => ({
          isFavorite: !old?.isFavorite,
        }),
      );

      return { previous, stadiumId };
    },

    onError: (_err, _stadiumId, context) => {
      // Rollback on error
      if (context?.previous) {
        queryClient.setQueryData(
          queryKeys.favorites.check(context.stadiumId),
          context.previous,
        );
      }
    },

    onSettled: () => {
      // Refetch favorites list
      queryClient.invalidateQueries({
        queryKey: queryKeys.favorites.all,
      });
    },
  });
}
