/**
 * ================================================================
 * TELEGRAM PROVIDER — TMA SDK Initialization
 * ================================================================
 * 
 * Initializes @tma.js/sdk-react and ensures app only works
 * inside Telegram WebApp environment.
 * 
 * Features:
 * - Auto-detects Telegram environment
 * - Shows error screen if opened outside Telegram
 * - Initializes viewport, theme, haptic feedback
 * - Applies Telegram theme colors to CSS variables
 * ================================================================
 */

'use client';

import {
  type PropsWithChildren,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { Icons } from '@/components/icons';

// ================================================================
// TELEGRAM ENVIRONMENT DETECTION
// ================================================================

function isTelegramEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  // Check for Telegram WebApp object
  const tg = window.Telegram?.WebApp;
  if (tg && tg.initData) return true;

  // Check URL params for tgWebAppData
  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.has('tgWebAppData')) return true;

  // Check hash for tgWebAppData
  if (window.location.hash.includes('tgWebAppData')) return true;

  return false;
}

// ================================================================
// TELEGRAM THEME SYNC
// ================================================================

function syncTelegramTheme(): void {
  const tg = window.Telegram?.WebApp;
  if (!tg?.themeParams) return;

  const root = document.documentElement;
  const theme = tg.themeParams;

  // Telegram header height
  if (tg.headerColor) {
    root.style.setProperty('--tg-header-height', `${tg.viewportStableHeight ? 0 : 56}px`);
  }

  // Sync Telegram palette to CSS vars (optional overrides)
  if (theme.bg_color) {
    root.style.setProperty('--tg-bg-color', theme.bg_color);
  }
  if (theme.text_color) {
    root.style.setProperty('--tg-text-color', theme.text_color);
  }
  if (theme.hint_color) {
    root.style.setProperty('--tg-hint-color', theme.hint_color);
  }
  if (theme.button_color) {
    root.style.setProperty('--tg-button-color', theme.button_color);
  }
}

// ================================================================
// VIEWPORT SETUP — Native App Feel
// ================================================================

function setupViewport(): void {
  const tg = window.Telegram?.WebApp;
  if (!tg) return;

  // Expand to full height
  tg.expand();

  // Disable closing confirmation
  tg.enableClosingConfirmation?.();

  // Set header color
  tg.setHeaderColor?.('#0a0a0f');

  // Set background color
  tg.setBackgroundColor?.('#0a0a0f');
}

// ================================================================
// ERROR SCREEN — Non-Telegram Environment
// ================================================================

function NotTelegramScreen() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-8">
      <div className="glass flex max-w-sm flex-col items-center gap-6 rounded-[var(--radius-lg)] p-8 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-surface">
          <Icons.football className="h-10 w-10 text-primary" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold text-foreground">
            Yaxshi Hayot
          </h1>
          <p className="text-sm leading-relaxed text-foreground-secondary">
            Bu ilova faqat Telegram orqali ishlaydi.
            Iltimos, Telegram ilovasidan oching.
          </p>
        </div>
        <a
          href="https://t.me/YaxshiHayotBot"
          className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-transform pressable"
        >
          <Icons.football className="h-4 w-4" />
          Telegram orqali ochish
        </a>
      </div>
    </div>
  );
}

// ================================================================
// LOADING SCREEN
// ================================================================

function LoadingScreen() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4 animate-fade-in">
        <div className="relative">
          <div className="h-16 w-16 rounded-full bg-surface flex items-center justify-center animate-pulse-glow">
            <Icons.stadium className="h-8 w-8 text-primary" />
          </div>
        </div>
        <div className="space-y-1 text-center">
          <p className="text-sm font-medium text-foreground">Yaxshi Hayot</p>
          <p className="text-xs text-foreground-muted">Yuklanmoqda...</p>
        </div>
      </div>
    </div>
  );
}

// ================================================================
// PROVIDER
// ================================================================

export function TelegramProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<'loading' | 'ready' | 'not-telegram'>('loading');

  const initialize = useCallback(() => {
    // Development mode bypass
    if (process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_TG_DEV_BYPASS === 'true') {
      setState('ready');
      return;
    }

    if (!isTelegramEnvironment()) {
      setState('not-telegram');
      return;
    }

    // Sync theme & viewport
    syncTelegramTheme();
    setupViewport();

    setState('ready');
  }, []);

  useEffect(() => {
    // Wait for Telegram WebApp script to load
    const checkReady = () => {
      if (window.Telegram?.WebApp) {
        initialize();
      } else {
        // Script not loaded yet — wait
        const timer = setTimeout(checkReady, 50);
        // Timeout after 3 seconds
        const timeout = setTimeout(() => {
          clearTimeout(timer);
          if (!window.Telegram?.WebApp) {
            // In dev, allow without Telegram
            if (process.env.NODE_ENV === 'development') {
              setState('ready');
            } else {
              setState('not-telegram');
            }
          }
        }, 3000);

        return () => {
          clearTimeout(timer);
          clearTimeout(timeout);
        };
      }
    };

    checkReady();
  }, [initialize]);

  if (state === 'loading') return <LoadingScreen />;
  if (state === 'not-telegram') return <NotTelegramScreen />;

  return <>{children}</>;
}
