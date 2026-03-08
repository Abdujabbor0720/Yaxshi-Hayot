/**
 * ================================================================
 * OFFLINE PAGE — Network Disconnection Fallback
 * ================================================================
 *
 * Shown when the user loses internet connection.
 * Custom SVG illustration: broken signal waves.
 * Auto-retry with haptic feedback on reconnect.
 * ================================================================
 */

'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Icons } from '@/components/icons';
import { easings, durations, spring } from '@/lib/motion';

// ================================================================
// DISCONNECTED ILLUSTRATION — Animated broken signal
// ================================================================

function IllustrationOffline() {
  return (
    <motion.svg
      width={160}
      height={160}
      viewBox="0 0 160 160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Internet aloqasi yo'q"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.slow, ease: easings.outExpo }}
    >
      <title>Internet aloqasi yo&apos;q</title>

      {/* Background pulse ring */}
      <motion.circle
        cx="80"
        cy="80"
        r="72"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="4 6"
        opacity={0.05}
        animate={{ scale: [1, 1.05, 1], opacity: [0.05, 0.03, 0.05] }}
        transition={{ duration: 3, repeat: Infinity }}
      />

      {/* Signal waves — broken/fading */}
      {[40, 52, 64].map((r, i) => (
        <motion.path
          key={r}
          d={`M${80 - r * 0.7} ${80 - r * 0.5} A ${r} ${r} 0 0 1 ${80 + r * 0.7} ${80 - r * 0.5}`}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
          opacity={0.08 + i * 0.03}
          strokeDasharray={i === 2 ? '8 6' : undefined}
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.5, delay: 0.2 + i * 0.15, ease: easings.outExpo }}
        />
      ))}

      {/* Center device dot */}
      <motion.circle
        cx="80"
        cy="80"
        r="10"
        fill="currentColor"
        opacity={0.08}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.4, delay: 0.1, ease: easings.outExpo }}
      />
      <motion.circle
        cx="80"
        cy="80"
        r="10"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        opacity={0.15}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.4, delay: 0.1, ease: easings.outExpo }}
      />
      <circle cx="80" cy="80" r="3" fill="currentColor" opacity={0.2} />

      {/* Diagonal slash — "disconnected" */}
      <motion.line
        x1="50"
        y1="110"
        x2="110"
        y2="50"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        opacity={0.15}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.4, delay: 0.6, ease: easings.outExpo }}
      />

      {/* Small dots — data particles frozen */}
      {[
        { cx: 60, cy: 55, delay: 0.8 },
        { cx: 105, cy: 65, delay: 0.9 },
        { cx: 55, cy: 90, delay: 1.0 },
        { cx: 108, cy: 92, delay: 1.1 },
      ].map(({ cx, cy, delay }) => (
        <motion.circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r="2"
          fill="currentColor"
          opacity={0.1}
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.2, delay, ease: easings.outExpo }}
        />
      ))}

      {/* Pulsing "no signal" indicator */}
      <motion.circle
        cx="80"
        cy="80"
        r="4"
        fill="currentColor"
        animate={{ opacity: [0.3, 0.1, 0.3] }}
        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
      />
    </motion.svg>
  );
}

// ================================================================
// OFFLINE PAGE
// ================================================================

export default function OfflinePage() {
  const [isRetrying, setIsRetrying] = useState(false);
  const [isOnline, setIsOnline] = useState(false);

  // Listen for online/offline events
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      // Auto-reload after brief delay
      setTimeout(() => window.location.reload(), 500);
    };

    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Check initial state
    setIsOnline(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleRetry = useCallback(() => {
    setIsRetrying(true);

    // Haptic feedback if available
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('medium');

    // Try to fetch a small resource to check connectivity
    fetch('/api/health', { method: 'HEAD', cache: 'no-store' })
      .then(() => {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success');
        window.location.reload();
      })
      .catch(() => {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('error');
        setIsRetrying(false);
      });
  }, []);

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-8">
      <motion.div
        className="glass flex max-w-sm flex-col items-center gap-8 rounded-[var(--radius-lg)] p-8 text-center"
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: durations.slow, ease: easings.outExpo }}
      >
        <IllustrationOffline />

        <div className="space-y-2">
          <h1 className="text-xl font-semibold text-foreground">
            Internet aloqasi yo&apos;q
          </h1>
          <p className="text-sm text-foreground-secondary">
            Iltimos, internet ulanishingizni tekshiring va qayta urinib ko&apos;ring.
          </p>
        </div>

        {isOnline && (
          <motion.p
            className="text-sm font-medium text-success"
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
          >
            ✓ Aloqa tiklandi, yuklanmoqda...
          </motion.p>
        )}

        <motion.button
          onClick={handleRetry}
          disabled={isRetrying}
          className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-transform pressable disabled:opacity-60"
          whileTap={{ scale: 0.95 }}
          transition={spring.snappy}
          aria-label="Qayta urinish"
        >
          {isRetrying ? (
            <>
              <Icons.loader className="h-4 w-4" aria-hidden="true" />
              Tekshirilmoqda...
            </>
          ) : (
            <>
              <Icons.stadium className="h-4 w-4" aria-hidden="true" />
              Qayta urinish
            </>
          )}
        </motion.button>
      </motion.div>
    </div>
  );
}
