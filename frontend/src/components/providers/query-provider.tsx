/**
 * ================================================================
 * QUERY PROVIDER — TanStack React Query Configuration
 * ================================================================
 *
 * Optimized for Telegram WebApp:
 * - No refetch on window focus (TWA has no traditional focus events)
 * - Conservative retry (2 attempts)
 * - 5-minute default staleTime (reduce network on mobile)
 * - 30-minute gcTime (keep data in memory for back-nav)
 * - DevTools loaded only in development
 * ================================================================
 */

'use client';

import { useState, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { GC_TIME } from '@/lib/constants';

// ================================================================
// QUERY CLIENT FACTORY
// ================================================================

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // ---- TWA Optimized Defaults ----
        staleTime: 5 * 60 * 1000,   // 5 minutes default
        gcTime: GC_TIME,              // 30 minutes
        retry: 2,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),

        // TWA doesn't have traditional focus/visibility events
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        refetchOnMount: true,

        // Network mode — always fetch when online
        networkMode: 'online',
      },
      mutations: {
        retry: 1,
        networkMode: 'online',
      },
    },
  });
}

// ================================================================
// PROVIDER
// ================================================================

export function QueryProvider({ children }: PropsWithChildren) {
  // Create client once per app lifecycle (survives re-renders)
  const [queryClient] = useState(makeQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {process.env.NODE_ENV === 'development' && (
        <ReactQueryDevtools
          initialIsOpen={false}
          buttonPosition="bottom-left"
        />
      )}
    </QueryClientProvider>
  );
}
