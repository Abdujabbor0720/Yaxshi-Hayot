/**
 * ================================================================
 * useBookings — Booking List + Create Booking Mutation
 * ================================================================
 *
 * - List bookings by status (active, pending, history)
 * - Create booking mutation with optimistic cache update
 * - Haptic feedback on success/error
 * ================================================================
 */

'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type PaginatedResponse } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { STALE_TIME } from '@/lib/constants';
import { useHaptic } from '@/hooks/use-haptic';
import type {
  Booking,
  BookingStatus,
  CreateBookingRequest,
  CreateBookingResponse,
} from '@/lib/api-types';

/**
 * Fetch user's bookings, optionally filtered by status.
 */
export function useBookings(status?: BookingStatus) {
  return useQuery({
    queryKey: queryKeys.bookings.list(status),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const query = params.toString();
      return api.get<PaginatedResponse<Booking>>(
        `/api/v1/bookings${query ? `?${query}` : ''}`,
        signal,
      );
    },
    staleTime: STALE_TIME.bookings,
  });
}

/**
 * Create a new booking.
 * Triggers haptic success/error feedback.
 */
export function useCreateBooking() {
  const queryClient = useQueryClient();
  const { bookingSuccess, bookingError } = useHaptic();

  return useMutation({
    mutationFn: (data: CreateBookingRequest) =>
      api.post<CreateBookingResponse>('/api/v1/bookings', data),

    onSuccess: (data) => {
      // Haptic success feedback
      bookingSuccess();

      // Invalidate bookings list to refetch
      queryClient.invalidateQueries({
        queryKey: queryKeys.bookings.all,
      });

      // Invalidate the stadium's availability (slots changed)
      if (data.booking.stadiumId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.stadiums.detail(data.booking.stadiumId),
        });
      }

      // Invalidate user stats
      queryClient.invalidateQueries({
        queryKey: queryKeys.user.stats(),
      });
    },

    onError: () => {
      bookingError();
    },
  });
}

/**
 * Cancel a booking.
 */
export function useCancelBooking() {
  const queryClient = useQueryClient();
  const { bookingError: hapticCancel } = useHaptic();

  return useMutation({
    mutationFn: (bookingId: string) =>
      api.patch<Booking>(`/api/v1/bookings/${bookingId}/cancel`),

    onSuccess: () => {
      hapticCancel();
      queryClient.invalidateQueries({
        queryKey: queryKeys.bookings.all,
      });
    },
  });
}
