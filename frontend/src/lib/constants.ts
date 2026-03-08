/**
 * ================================================================
 * CONSTANTS — App-Wide Configuration
 * ================================================================
 */

// ================================================================
// API
// ================================================================

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'https://api.yaxshihayot.uz';

// ================================================================
// CDN — Bunny.net Image Delivery
// ================================================================

export const BUNNY_CDN_URL =
  process.env.NEXT_PUBLIC_CDN_URL || 'https://cdn.yaxshihayot.uz';

// ================================================================
// TELEGRAM
// ================================================================

export const TELEGRAM_BOT_USERNAME =
  process.env.NEXT_PUBLIC_BOT_USERNAME || 'YaxshiHayotBot';

export const TELEGRAM_WEBAPP_URL =
  process.env.NEXT_PUBLIC_WEBAPP_URL || 'https://yaxshihayot.uz';

// ================================================================
// APP
// ================================================================

export const APP_NAME = 'Yaxshi Hayot';
export const APP_DESCRIPTION = "O'zbekistondagi eng yaxshi stadionlarni band qiling";

// ================================================================
// PAGINATION
// ================================================================

export const DEFAULT_PAGE_SIZE = 20;

// ================================================================
// CACHE / STALE TIMES (for TanStack Query)
// ================================================================

export const STALE_TIME = {
  /** Stadium list — fresh for 5 min */
  stadiums: 5 * 60 * 1000,
  /** Single stadium detail — fresh for 2 min */
  stadium: 2 * 60 * 1000,
  /** Bookings — fresh for 30s (frequent updates) */
  bookings: 30 * 1000,
  /** User profile — fresh for 10 min */
  user: 10 * 60 * 1000,
  /** Favorites — fresh for 1 min */
  favorites: 60 * 1000,
} as const;

/** Garbage collection time — remove unused data after this */
export const GC_TIME = 30 * 60 * 1000; // 30 minutes
