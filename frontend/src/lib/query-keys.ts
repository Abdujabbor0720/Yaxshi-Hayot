/**
 * ================================================================
 * QUERY KEYS — Centralized Cache Key Management
 * ================================================================
 *
 * All TanStack Query keys in one place.
 * Hierarchical structure enables precise invalidation:
 *   queryClient.invalidateQueries({ queryKey: queryKeys.stadiums.all })
 *   queryClient.invalidateQueries({ queryKey: queryKeys.stadiums.detail('id') })
 * ================================================================
 */

export const queryKeys = {
  // ---- Stadiums ----
  stadiums: {
    all: ['stadiums'] as const,
    lists: () => [...queryKeys.stadiums.all, 'list'] as const,
    list: (filters: object) =>
      [...queryKeys.stadiums.lists(), filters] as const,
    details: () => [...queryKeys.stadiums.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.stadiums.details(), id] as const,
    availability: (id: string, date: string) =>
      [...queryKeys.stadiums.detail(id), 'availability', date] as const,
  },

  // ---- Bookings ----
  bookings: {
    all: ['bookings'] as const,
    lists: () => [...queryKeys.bookings.all, 'list'] as const,
    list: (status?: string) =>
      [...queryKeys.bookings.lists(), { status }] as const,
    detail: (id: string) =>
      [...queryKeys.bookings.all, 'detail', id] as const,
  },

  // ---- User / Profile ----
  user: {
    all: ['user'] as const,
    profile: () => [...queryKeys.user.all, 'profile'] as const,
    stats: () => [...queryKeys.user.all, 'stats'] as const,
  },

  // ---- Favorites ----
  favorites: {
    all: ['favorites'] as const,
    list: () => [...queryKeys.favorites.all, 'list'] as const,
    check: (stadiumId: string) =>
      [...queryKeys.favorites.all, 'check', stadiumId] as const,
  },
} as const;
