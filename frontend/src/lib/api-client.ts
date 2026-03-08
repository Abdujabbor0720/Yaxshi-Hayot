/**
 * ================================================================
 * API CLIENT — Secure Backend Communication
 * ================================================================
 *
 * Production-grade API layer:
 * - Auth via httpOnly cookies (auto-attached by browser)
 * - Automatic 401 → refresh → retry (once)
 * - Type-safe request/response
 * - AbortController support for React Query
 * - Bunny.net CDN image URL builder
 * ================================================================
 */

import { API_BASE_URL, BUNNY_CDN_URL } from '@/lib/constants';

// ================================================================
// TYPES
// ================================================================

export interface ApiError {
  statusCode: number;
  message: string;
  error?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
    hasMore?: boolean;
  };
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
  };
}

// ================================================================
// REFRESH LOCK — Prevent concurrent refresh requests
// ================================================================

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  // Deduplicate: if already refreshing, wait for existing attempt
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

// ================================================================
// CORE FETCH WRAPPER
// ================================================================

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Skip auto-refresh on 401 (used internally) */
  _skipRefresh?: boolean;
}

async function request<T>(
  endpoint: string,
  options: RequestOptions = {},
): Promise<T> {
  const { body, _skipRefresh, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string>),
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
    credentials: 'include', // Send httpOnly cookies
    body: body ? JSON.stringify(body) : undefined,
  });

  // ---- Handle 401 → auto-refresh → retry once ----
  if (response.status === 401 && !_skipRefresh) {
    const refreshed = await refreshTokens();
    if (refreshed) {
      return request<T>(endpoint, { ...options, _skipRefresh: true });
    }
    // Refresh failed — throw to trigger logout
    const error: ApiError = {
      statusCode: 401,
      message: 'Session expired',
    };
    throw error;
  }

  if (!response.ok) {
    const error: ApiError = await response.json().catch(() => ({
      statusCode: response.status,
      message: response.statusText,
    }));
    throw error;
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

// ================================================================
// HTTP METHODS
// ================================================================

export const api = {
  get: <T>(endpoint: string, signal?: AbortSignal) =>
    request<T>(endpoint, { method: 'GET', signal }),

  post: <T>(endpoint: string, body?: unknown, signal?: AbortSignal) =>
    request<T>(endpoint, { method: 'POST', body, signal }),

  patch: <T>(endpoint: string, body?: unknown, signal?: AbortSignal) =>
    request<T>(endpoint, { method: 'PATCH', body, signal }),

  put: <T>(endpoint: string, body?: unknown, signal?: AbortSignal) =>
    request<T>(endpoint, { method: 'PUT', body, signal }),

  delete: <T>(endpoint: string, signal?: AbortSignal) =>
    request<T>(endpoint, { method: 'DELETE', signal }),
} as const;

// ================================================================
// BUNNY CDN IMAGE URL BUILDER
// ================================================================

export interface CdnImageOptions {
  /** Width in pixels */
  width?: number;
  /** Height in pixels */
  height?: number;
  /** Quality 1-100 (default: 80) */
  quality?: number;
  /** Always request WebP */
  format?: 'webp' | 'avif';
}

/**
 * Build optimized image URL from Bunny.net CDN.
 * Always requests WebP format by default for TWA.
 *
 * @example
 * cdnImageUrl('stadiums/abc123.jpg', { width: 400, quality: 75 })
 * // → "https://cdn.yaxshihayot.uz/stadiums/abc123.jpg?width=400&quality=75&format=webp"
 */
export function cdnImageUrl(
  path: string,
  options: CdnImageOptions = {},
): string {
  const { width, height, quality = 80, format = 'webp' } = options;

  const params = new URLSearchParams();
  if (width) params.set('width', String(width));
  if (height) params.set('height', String(height));
  params.set('quality', String(quality));
  params.set('format', format);

  const cleanPath = path.startsWith('/') ? path.slice(1) : path;
  const query = params.toString();

  return `${BUNNY_CDN_URL}/${cleanPath}${query ? `?${query}` : ''}`;
}

/**
 * Generate a blur data URL placeholder for next/image.
 * Lightweight 4x4 gradient in base64.
 */
export const BLUR_PLACEHOLDER =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNCIgaGVpZ2h0PSI0IiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9IiMxMjEyMWIiLz48L3N2Zz4=' as const;
