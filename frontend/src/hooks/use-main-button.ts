/**
 * ================================================================
 * useMainButton — Telegram Main Button Hook
 * ================================================================
 * 
 * Controls Telegram's native main (bottom) button.
 * Auto-hides on unmount.
 * ================================================================
 */

'use client';

import { useEffect, useCallback } from 'react';
import { useTelegram } from './use-telegram';

interface UseMainButtonOptions {
  text: string;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  loading?: boolean;
}

export function useMainButton({
  text,
  onClick,
  disabled = false,
  loading = false,
}: UseMainButtonOptions) {
  const { showMainButton, hideMainButton, setMainButtonLoading, haptic } =
    useTelegram();

  const handleClick = useCallback(() => {
    haptic('medium');
    onClick();
  }, [onClick, haptic]);

  useEffect(() => {
    if (disabled) {
      hideMainButton();
      return;
    }

    showMainButton(text, handleClick);
    setMainButtonLoading(loading);

    return () => {
      hideMainButton();
    };
  }, [
    text,
    handleClick,
    disabled,
    loading,
    showMainButton,
    hideMainButton,
    setMainButtonLoading,
  ]);
}
