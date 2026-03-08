/**
 * ================================================================
 * AUTH TYPES — Shared Authentication Type Definitions
 * ================================================================
 *
 * Matches the NestJS backend DTOs exactly:
 * - POST /api/v1/auth/telegram-sync → TelegramSyncResponse
 * - POST /api/v1/auth/refresh       → RefreshResponse
 * ================================================================
 */

// ================================================================
// REQUEST TYPES
// ================================================================

export interface TelegramSyncRequest {
  initData: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

// ================================================================
// RESPONSE TYPES
// ================================================================

export interface AuthUser {
  id: string;
  telegramId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  email?: string | null;
  phone?: string | null;
  role: 'user' | 'admin' | 'superadmin';
  avatarUrl?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface TelegramSyncResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: string;
  refreshTokenExpiresIn: string;
  isNewUser: boolean;
}

export interface RefreshResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: string;
  refreshTokenExpiresIn: string;
}

// ================================================================
// CLIENT-SIDE AUTH STATE (no tokens exposed)
// ================================================================

export interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isNewUser: boolean;
  isLoading: boolean;
  error: string | null;
}

// ================================================================
// NEXT.JS API ROUTE REQUEST / RESPONSE
// ================================================================

/** POST /api/auth/telegram — client sends initData, server proxies to backend */
export interface SetTokenRequest {
  initData: string;
}

/** POST /api/auth/refresh — server uses httpOnly cookie to refresh */
export interface SetTokenResponse {
  user: AuthUser;
  isNewUser?: boolean;
}

/** Error shape from our API routes */
export interface AuthErrorResponse {
  error: string;
  message?: string;
}
