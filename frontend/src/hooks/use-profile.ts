/**
 * ================================================================
 * useProfile — User Profile & Stats
 * ================================================================
 */

'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { STALE_TIME } from '@/lib/constants';
import type { UserProfile, UserStats } from '@/lib/api-types';

/**
 * Fetch the authenticated user's profile.
 */
export function useProfile() {
  return useQuery({
    queryKey: queryKeys.user.profile(),
    queryFn: ({ signal }) =>
      api.get<UserProfile>('/api/v1/users/me', signal),
    staleTime: STALE_TIME.user,
  });
}

/**
 * Fetch the user's booking/review/spending stats.
 */
export function useUserStats() {
  return useQuery({
    queryKey: queryKeys.user.stats(),
    queryFn: ({ signal }) =>
      api.get<UserStats>('/api/v1/users/me/stats', signal),
    staleTime: STALE_TIME.user,
  });
}
