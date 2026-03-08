/**
 * ================================================================
 * AUTH PROVIDER — Authentication State Manager
 * ================================================================
 *
 * Runs the Telegram → JWT handshake on app mount.
 * Shows loading/error screens during auth flow.
 * Wraps children only when authenticated.
 *
 * Flow:
 * 1. TelegramProvider ensures we're in TG environment
 * 2. AuthProvider extracts initData → sends to /api/auth/telegram
 * 3. Server proxy sets httpOnly cookies
 * 4. On success, renders children with active session
 * ================================================================
 */

'use client';

import { type PropsWithChildren } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTelegramAuth } from '@/hooks/use-telegram-auth';
import { Icons } from '@/components/icons';
import { variants, durations } from '@/lib/motion';

// ================================================================
// AUTH LOADING SCREEN
// ================================================================

function AuthLoadingScreen() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background">
      <motion.div
        className="flex flex-col items-center gap-4"
        variants={variants.fadeIn}
        initial="hidden"
        animate="visible"
      >
        <div className="relative">
          <div className="h-16 w-16 rounded-full bg-surface flex items-center justify-center">
            <Icons.stadium className="h-8 w-8 text-primary" />
          </div>
          {/* Pulsing ring */}
          <motion.div
            className="absolute inset-0 rounded-full border-2 border-primary/30"
            animate={{ scale: [1, 1.3, 1], opacity: [0.5, 0, 0.5] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          />
        </div>
        <div className="space-y-1 text-center">
          <p className="text-sm font-medium text-foreground">Yaxshi Hayot</p>
          <p className="text-xs text-foreground-muted">Hisobga kirilmoqda...</p>
        </div>
      </motion.div>
    </div>
  );
}

// ================================================================
// AUTH ERROR SCREEN
// ================================================================

function AuthErrorScreen({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-8">
      <motion.div
        className="glass flex max-w-sm flex-col items-center gap-6 rounded-[var(--radius-lg)] p-8 text-center"
        variants={variants.scaleIn}
        initial="hidden"
        animate="visible"
      >
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500/10">
          <svg
            className="h-8 w-8 text-red-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="m15 9-6 6M9 9l6 6" />
          </svg>
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">
            Xatolik yuz berdi
          </h2>
          <p className="text-sm text-foreground-secondary">{error}</p>
        </div>
        <motion.button
          onClick={onRetry}
          className="rounded-[var(--radius)] bg-primary px-6 py-3 text-sm font-medium text-white"
          whileTap={{ scale: 0.97 }}
          transition={{ duration: durations.fast }}
        >
          Qayta urinish
        </motion.button>
      </motion.div>
    </div>
  );
}

// ================================================================
// PROVIDER
// ================================================================

export function AuthProvider({ children }: PropsWithChildren) {
  const { isAuthenticating, isAuthenticated, error, retry } =
    useTelegramAuth();

  return (
    <AnimatePresence mode="wait">
      {isAuthenticating && <AuthLoadingScreen key="auth-loading" />}
      {error && !isAuthenticating && (
        <AuthErrorScreen key="auth-error" error={error} onRetry={retry} />
      )}
      {isAuthenticated && !isAuthenticating && (
        <motion.div
          key="auth-ready"
          className="contents"
          variants={variants.fadeIn}
          initial="hidden"
          animate="visible"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
