/**
 * ================================================================
 * useStadium — Single Stadium Detail + Availability
 * ================================================================
 */

'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { STALE_TIME } from '@/lib/constants';
import type { Stadium, StadiumAvailability } from '@/lib/api-types';

/**
 * Fetch a single stadium by ID.
 */
export function useStadium(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.stadiums.detail(id!),
    queryFn: ({ signal }) =>
      api.get<Stadium>(`/api/v1/stadiums/${id}`, signal),
    enabled: !!id,
    staleTime: STALE_TIME.stadium,
  });
}

/**
 * Fetch time slot availability for a stadium on a specific date.
 */
export function useStadiumAvailability(
  stadiumId: string | undefined,
  date: string | undefined,
) {
  return useQuery({
    queryKey: queryKeys.stadiums.availability(stadiumId!, date!),
    queryFn: ({ signal }) =>
      api.get<StadiumAvailability>(
        `/api/v1/stadiums/${stadiumId}/availability?date=${date}`,
        signal,
      ),
    enabled: !!stadiumId && !!date,
    staleTime: 30 * 1000, // 30 seconds — availability changes fast
    refetchInterval: 60 * 1000, // Auto-refresh every 60s
  });
}
