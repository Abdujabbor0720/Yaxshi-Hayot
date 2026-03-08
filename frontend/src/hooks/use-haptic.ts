/**
 * ================================================================
 * useHaptic — Telegram Haptic Feedback Patterns
 * ================================================================
 *
 * Semantic haptic feedback for every interaction type:
 * - Navigation: light tap on route change
 * - Booking success: heavy impact + success notification
 * - Booking error: error notification
 * - Selection: selection changed (toggles, chips)
 * - Button press: medium impact
 *
 * Safe to call outside Telegram (no-ops gracefully).
 * ================================================================
 */

'use client';

import { useCallback } from 'react';

// ================================================================
// TG HAPTIC ACCESSORS
// ================================================================

function getHaptic(): TelegramHapticFeedback | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp?.HapticFeedback || null;
}

// ================================================================
// HOOK
// ================================================================

export function useHaptic() {
  /** Light tap — navigation between tabs */
  const navigation = useCallback(() => {
    getHaptic()?.impactOccurred('light');
  }, []);

  /** Medium press — button taps, card presses */
  const buttonPress = useCallback(() => {
    getHaptic()?.impactOccurred('medium');
  }, []);

  /** Heavy + success notification — booking confirmed */
  const bookingSuccess = useCallback(() => {
    const hf = getHaptic();
    if (!hf) return;
    hf.impactOccurred('heavy');
    // Slight delay for the notification to feel distinct
    setTimeout(() => {
      hf.notificationOccurred('success');
    }, 100);
  }, []);

  /** Error notification — booking failed, validation error */
  const bookingError = useCallback(() => {
    getHaptic()?.notificationOccurred('error');
  }, []);

  /** Warning notification — destructive action confirmation */
  const warning = useCallback(() => {
    getHaptic()?.notificationOccurred('warning');
  }, []);

  /** Selection changed — toggles, checkbox, filter chips */
  const selection = useCallback(() => {
    getHaptic()?.selectionChanged();
  }, []);

  /** Rigid — rigid impact for drag-end, snap points */
  const rigid = useCallback(() => {
    getHaptic()?.impactOccurred('rigid');
  }, []);

  /** Soft — soft impact for gentle interactions */
  const soft = useCallback(() => {
    getHaptic()?.impactOccurred('soft');
  }, []);

  return {
    navigation,
    buttonPress,
    bookingSuccess,
    bookingError,
    warning,
    selection,
    rigid,
    soft,
  };
}
