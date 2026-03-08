/**
 * ================================================================
 * useTelegramAuth — Secure Authentication Hook
 * ================================================================
 *
 * Handles the full Telegram → JWT auth handshake:
 * 1. Extracts initData from Telegram WebApp SDK
 * 2. Sends to /api/auth/telegram (our Next.js proxy)
 * 3. Proxy forwards to NestJS, sets httpOnly cookies
 * 4. Returns sanitized user data (tokens never touch JS)
 *
 * Features:
 * - Auto-retry (3 attempts with exponential backoff)
 * - Dev mode bypass with mock user
 * - Zero console errors during handshake
 * - Integrates with Zustand store
 * ================================================================
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/app-store';
import type { AuthUser, SetTokenResponse, AuthErrorResponse } from '@/lib/auth-types';

// ================================================================
// TYPES
// ================================================================

interface UseTelegramAuthReturn {
  /** Authenticated user (null until handshake completes) */
  user: AuthUser | null;
  /** True during initial auth handshake */
  isAuthenticating: boolean;
  /** True once auth succeeds */
  isAuthenticated: boolean;
  /** Error message if auth fails */
  error: string | null;
  /** True if this is a first-time user */
  isNewUser: boolean;
  /** Manually retry auth */
  retry: () => void;
  /** Logout — clears cookies + state */
  logout: () => Promise<void>;
}

// ================================================================
// DEV MODE MOCK USER
// ================================================================

const DEV_MOCK_USER: AuthUser = {
  id: 'dev-user-001',
  telegramId: '123456789',
  firstName: 'Developer',
  lastName: 'Mode',
  username: 'dev_user',
  email: null,
  phone: null,
  role: 'user',
  avatarUrl: null,
  isActive: true,
  createdAt: new Date().toISOString(),
};

// ================================================================
// CONSTANTS
// ================================================================

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 500;

// ================================================================
// HOOK
// ================================================================

export function useTelegramAuth(): UseTelegramAuthReturn {
  const [isAuthenticating, setIsAuthenticating] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isNewUser, setIsNewUser] = useState(false);

  const storeUser = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const setAccessToken = useAppStore((s) => s.setAccessToken);
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const logout = useAppStore((s) => s.logout);

  const hasAttempted = useRef(false);

  // ---- Get initData from Telegram SDK ----
  const getInitData = useCallback((): string | null => {
    if (typeof window === 'undefined') return null;
    const tg = window.Telegram?.WebApp;
    return tg?.initData || null;
  }, []);

  // ---- Auth handshake ----
  const authenticate = useCallback(async () => {
    // Dev bypass
    const isDevBypass =
      process.env.NODE_ENV === 'development' &&
      process.env.NEXT_PUBLIC_TG_DEV_BYPASS === 'true';

    if (isDevBypass) {
      setUser({
        id: DEV_MOCK_USER.id,
        telegramId: parseInt(DEV_MOCK_USER.telegramId, 10),
        firstName: DEV_MOCK_USER.firstName,
        lastName: DEV_MOCK_USER.lastName,
        username: DEV_MOCK_USER.username,
        role: DEV_MOCK_USER.role as 'user' | 'admin' | 'superadmin',
      });
      setAccessToken('dev-mock-token');
      setIsAuthenticating(false);
      return;
    }

    const initData = getInitData();
    if (!initData) {
      setError('Telegram initData topilmadi');
      setIsAuthenticating(false);
      return;
    }

    // Retry loop with exponential backoff
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const response = await fetch('/api/auth/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData }),
          credentials: 'same-origin',
        });

        if (!response.ok) {
          const errorData: AuthErrorResponse = await response
            .json()
            .catch(() => ({ error: 'Authentication failed' }));
          throw new Error(errorData.error || 'Authentication failed');
        }

        const data: SetTokenResponse = await response.json();

        // Update Zustand store with user data
        setUser({
          id: data.user.id,
          telegramId: parseInt(data.user.telegramId, 10),
          firstName: data.user.firstName,
          lastName: data.user.lastName,
          username: data.user.username,
          role: data.user.role,
        });
        setAccessToken('cookie-managed'); // Token is in httpOnly cookie
        setIsNewUser(data.isNewUser ?? false);
        setError(null);
        setIsAuthenticating(false);

        // Signal Telegram WebApp that we're ready
        window.Telegram?.WebApp?.ready();

        return;
      } catch (err) {
        const isLastAttempt = attempt === MAX_RETRIES - 1;

        if (isLastAttempt) {
          setError(
            err instanceof Error ? err.message : 'Autentifikatsiya xatosi',
          );
          setIsAuthenticating(false);
          return;
        }

        // Exponential backoff: 500ms, 1000ms, 2000ms
        await new Promise((resolve) =>
          setTimeout(resolve, BASE_DELAY_MS * Math.pow(2, attempt)),
        );
      }
    }
  }, [getInitData, setUser, setAccessToken]);

  // ---- Run once on mount ----
  useEffect(() => {
    if (hasAttempted.current) return;
    hasAttempted.current = true;
    authenticate();
  }, [authenticate]);

  // ---- Retry ----
  const retry = useCallback(() => {
    setError(null);
    setIsAuthenticating(true);
    hasAttempted.current = false;
    authenticate();
  }, [authenticate]);

  // ---- Logout ----
  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      // Best-effort
    }
    logout();
  }, [logout]);

  return {
    user: storeUser
      ? ({
          id: storeUser.id,
          telegramId: String(storeUser.telegramId),
          firstName: storeUser.firstName,
          lastName: storeUser.lastName,
          username: storeUser.username,
          email: null,
          phone: storeUser.phone ?? null,
          role: storeUser.role,
          avatarUrl: null,
          isActive: true,
          createdAt: '',
        } satisfies AuthUser)
      : null,
    isAuthenticating,
    isAuthenticated,
    error,
    isNewUser,
    retry,
    logout: handleLogout,
  };
}
