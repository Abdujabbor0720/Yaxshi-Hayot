/**
 * ================================================================
 * useTelegram — Telegram WebApp Hook
 * ================================================================
 * 
 * Provides typed access to Telegram WebApp API:
 * - User data (id, first_name, last_name, username, language_code)
 * - Haptic feedback (light, medium, heavy, rigid, soft)
 * - Main button control
 * - Back button control
 * - Theme params
 * - Platform info
 * ================================================================
 */

'use client';

import { useCallback, useMemo } from 'react';

// ================================================================
// TYPES
// ================================================================

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
  header_bg_color?: string;
  accent_text_color?: string;
  section_bg_color?: string;
  section_header_text_color?: string;
  subtitle_text_color?: string;
  destructive_text_color?: string;
}

type HapticStyle = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft';
type HapticNotification = 'error' | 'success' | 'warning';

// ================================================================
// TELEGRAM WEBAPP ACCESSOR
// ================================================================

function getTg(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp || null;
}

// ================================================================
// HOOK
// ================================================================

export function useTelegram() {
  const tg = getTg();

  // ---- User Data ----
  const user = useMemo((): TelegramUser | null => {
    return tg?.initDataUnsafe?.user || null;
  }, [tg]);

  // ---- Init Data (raw string for backend auth) ----
  const initData = useMemo((): string | null => {
    return tg?.initData || null;
  }, [tg]);

  // ---- Theme ----
  const themeParams = useMemo((): TelegramThemeParams => {
    return tg?.themeParams || {};
  }, [tg]);

  // ---- Platform ----
  const platform = useMemo((): string => {
    return tg?.platform || 'unknown';
  }, [tg]);

  // ---- Color Scheme ----
  const colorScheme = useMemo((): 'dark' | 'light' => {
    return tg?.colorScheme || 'dark';
  }, [tg]);

  // ---- Haptic Feedback ----
  const haptic = useCallback(
    (style: HapticStyle = 'light') => {
      tg?.HapticFeedback?.impactOccurred(style);
    },
    [tg],
  );

  const hapticNotification = useCallback(
    (type: HapticNotification) => {
      tg?.HapticFeedback?.notificationOccurred(type);
    },
    [tg],
  );

  const hapticSelection = useCallback(() => {
    tg?.HapticFeedback?.selectionChanged();
  }, [tg]);

  // ---- Main Button ----
  const showMainButton = useCallback(
    (text: string, onClick: () => void) => {
      if (!tg?.MainButton) return;
      tg.MainButton.text = text;
      tg.MainButton.onClick(onClick);
      tg.MainButton.show();
    },
    [tg],
  );

  const hideMainButton = useCallback(() => {
    tg?.MainButton?.hide();
  }, [tg]);

  const setMainButtonLoading = useCallback(
    (loading: boolean) => {
      if (!tg?.MainButton) return;
      if (loading) {
        tg.MainButton.showProgress();
        tg.MainButton.disable();
      } else {
        tg.MainButton.hideProgress();
        tg.MainButton.enable();
      }
    },
    [tg],
  );

  // ---- Back Button ----
  const showBackButton = useCallback(
    (onClick: () => void) => {
      if (!tg?.BackButton) return;
      tg.BackButton.onClick(onClick);
      tg.BackButton.show();
    },
    [tg],
  );

  const hideBackButton = useCallback(() => {
    tg?.BackButton?.hide();
  }, [tg]);

  // ---- Close App ----
  const close = useCallback(() => {
    tg?.close();
  }, [tg]);

  // ---- Open Link ----
  const openLink = useCallback(
    (url: string, options?: { try_instant_view?: boolean }) => {
      tg?.openLink(url, options);
    },
    [tg],
  );

  // ---- Open Telegram Link ----
  const openTelegramLink = useCallback(
    (url: string) => {
      tg?.openTelegramLink(url);
    },
    [tg],
  );

  // ---- Ready Signal ----
  const ready = useCallback(() => {
    tg?.ready();
  }, [tg]);

  return {
    // Data
    user,
    initData,
    themeParams,
    platform,
    colorScheme,

    // Haptic
    haptic,
    hapticNotification,
    hapticSelection,

    // Main Button
    showMainButton,
    hideMainButton,
    setMainButtonLoading,

    // Back Button
    showBackButton,
    hideBackButton,

    // Navigation
    close,
    openLink,
    openTelegramLink,
    ready,

    // Raw access
    tg,
  };
}
