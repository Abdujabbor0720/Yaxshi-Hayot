/**
 * ================================================================
 * useBackButton — Telegram Back Button Hook
 * ================================================================
 * 
 * Automatically shows/hides Telegram's native back button
 * and handles navigation on unmount.
 * ================================================================
 */

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTelegram } from './use-telegram';

/**
 * Show Telegram back button with automatic cleanup.
 * @param onBack - Custom back handler. Defaults to router.back()
 */
export function useBackButton(onBack?: () => void) {
  const router = useRouter();
  const { showBackButton, hideBackButton, haptic } = useTelegram();

  useEffect(() => {
    const handler = () => {
      haptic('light');
      if (onBack) {
        onBack();
      } else {
        router.back();
      }
    };

    showBackButton(handler);

    return () => {
      hideBackButton();
    };
  }, [onBack, router, showBackButton, hideBackButton, haptic]);
}
