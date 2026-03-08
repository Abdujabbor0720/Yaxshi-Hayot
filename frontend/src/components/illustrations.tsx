/**
 * ================================================================
 * SVG ILLUSTRATIONS — Premium Hand-Crafted Decorative SVGs
 * ================================================================
 *
 * Stadium types, success/error states, empty states.
 * Every illustration is pure code SVG — zero raster assets.
 * Lightweight, scalable, and theme-aware via currentColor.
 *
 * ARCHITECTURE:
 *   Illustrations (large decorative) → this file
 *   Icons (16-24px functional)       → ../icons.tsx
 * ================================================================
 */

'use client';

import { motion, type SVGMotionProps } from 'framer-motion';
import { easings, durations } from '@/lib/motion';

type IllustrationProps = SVGMotionProps<SVGSVGElement> & {
  size?: number;
  /** Accessible title for screen readers */
  title?: string;
};

// ================================================================
// STADIUM TYPE ILLUSTRATIONS
// ================================================================

/**
 * Football / Soccer Stadium — Aerial view with pitch lines
 */
export function StadiumFootball({ size = 120, title = 'Futbol stadioni', ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Stadium oval shell */}
      <ellipse cx="60" cy="60" rx="56" ry="40" fill="currentColor" opacity={0.04} />
      <ellipse cx="60" cy="60" rx="56" ry="40" stroke="currentColor" strokeWidth="1.5" opacity={0.15} />
      {/* Inner stands ring */}
      <ellipse cx="60" cy="60" rx="46" ry="32" stroke="currentColor" strokeWidth="1" opacity={0.1} strokeDasharray="4 3" />
      {/* Pitch */}
      <rect x="26" y="40" width="68" height="40" rx="3" fill="currentColor" opacity={0.06} />
      <rect x="26" y="40" width="68" height="40" rx="3" stroke="currentColor" strokeWidth="0.75" opacity={0.2} />
      {/* Center line */}
      <line x1="60" y1="40" x2="60" y2="80" stroke="currentColor" strokeWidth="0.75" opacity={0.15} />
      {/* Center circle */}
      <circle cx="60" cy="60" r="8" stroke="currentColor" strokeWidth="0.75" fill="none" opacity={0.15} />
      <circle cx="60" cy="60" r="1.5" fill="currentColor" opacity={0.2} />
      {/* Penalty boxes */}
      <rect x="26" y="48" width="14" height="24" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.12} />
      <rect x="80" y="48" width="14" height="24" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.12} />
      {/* Goal areas */}
      <rect x="26" y="53" width="6" height="14" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.1} />
      <rect x="88" y="53" width="6" height="14" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.1} />
      {/* Stadium lights */}
      {[18, 102].map((x) => (
        <g key={x}>
          <line x1={x} y1="20" x2={x} y2="30" stroke="currentColor" strokeWidth="1" opacity={0.15} />
          <circle cx={x} cy="18" r="3" fill="currentColor" opacity={0.08} />
        </g>
      ))}
    </motion.svg>
  );
}

/**
 * Futsal / Indoor Arena — Smaller enclosed pitch
 */
export function StadiumFutsal({ size = 120, title = 'Futsal maydoni', ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Building shell */}
      <rect x="16" y="24" width="88" height="72" rx="8" fill="currentColor" opacity={0.04} />
      <rect x="16" y="24" width="88" height="72" rx="8" stroke="currentColor" strokeWidth="1.5" opacity={0.15} />
      {/* Roof line */}
      <path d="M16 40 C16 28 28 24 60 24 C92 24 104 28 104 40" stroke="currentColor" strokeWidth="1" opacity={0.1} />
      {/* Court */}
      <rect x="28" y="40" width="64" height="44" rx="2" fill="currentColor" opacity={0.06} />
      <rect x="28" y="40" width="64" height="44" rx="2" stroke="currentColor" strokeWidth="0.75" opacity={0.2} />
      {/* Center line + circle */}
      <line x1="60" y1="40" x2="60" y2="84" stroke="currentColor" strokeWidth="0.75" opacity={0.15} />
      <circle cx="60" cy="62" r="7" stroke="currentColor" strokeWidth="0.75" fill="none" opacity={0.15} />
      {/* Goals */}
      <rect x="28" y="54" width="3" height="16" rx="1" fill="currentColor" opacity={0.1} />
      <rect x="89" y="54" width="3" height="16" rx="1" fill="currentColor" opacity={0.1} />
    </motion.svg>
  );
}

/**
 * Tennis Court — Net and court lines
 */
export function StadiumTennis({ size = 120, title = 'Tennis korti', ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Court boundary */}
      <rect x="20" y="28" width="80" height="64" rx="3" fill="currentColor" opacity={0.05} />
      <rect x="20" y="28" width="80" height="64" rx="3" stroke="currentColor" strokeWidth="1.5" opacity={0.15} />
      {/* Service boxes */}
      <rect x="28" y="36" width="28" height="48" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.12} />
      <rect x="64" y="36" width="28" height="48" rx="1" stroke="currentColor" strokeWidth="0.5" fill="none" opacity={0.12} />
      {/* Net */}
      <line x1="60" y1="28" x2="60" y2="92" stroke="currentColor" strokeWidth="1.5" opacity={0.2} strokeDasharray="3 2" />
      {/* Center service line */}
      <line x1="28" y1="60" x2="92" y2="60" stroke="currentColor" strokeWidth="0.5" opacity={0.1} />
      {/* Ball */}
      <circle cx="72" cy="48" r="3" fill="currentColor" opacity={0.12} />
    </motion.svg>
  );
}

// ================================================================
// STATE ILLUSTRATIONS
// ================================================================

/**
 * Success State — Animated checkmark in circle
 */
export function IllustrationSuccess({ size = 120, title = 'Muvaffaqiyat', ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.slow, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Outer glow ring */}
      <motion.circle
        cx="60"
        cy="60"
        r="52"
        stroke="currentColor"
        strokeWidth="1"
        opacity={0.06}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 0.06 }}
        transition={{ duration: 0.5, ease: easings.outExpo }}
      />
      {/* Main circle */}
      <motion.circle
        cx="60"
        cy="60"
        r="40"
        fill="currentColor"
        opacity={0.08}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.35, ease: easings.outExpo }}
      />
      <motion.circle
        cx="60"
        cy="60"
        r="40"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        opacity={0.2}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.5, delay: 0.1, ease: easings.outQuart }}
      />
      {/* Checkmark */}
      <motion.path
        d="M42 60 L54 72 L78 48"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={0.7}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.35, delay: 0.3, ease: easings.outExpo }}
      />
    </motion.svg>
  );
}

/**
 * Error State — Animated X in circle
 */
export function IllustrationError({ size = 120, title = 'Xatolik', ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.slow, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Outer glow */}
      <motion.circle
        cx="60"
        cy="60"
        r="52"
        stroke="currentColor"
        strokeWidth="1"
        opacity={0.05}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 0.05 }}
        transition={{ duration: 0.5 }}
      />
      {/* Main circle */}
      <motion.circle
        cx="60"
        cy="60"
        r="40"
        fill="currentColor"
        opacity={0.06}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.35, ease: easings.outExpo }}
      />
      <motion.circle
        cx="60"
        cy="60"
        r="40"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        opacity={0.15}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.5, delay: 0.1 }}
      />
      {/* X mark */}
      <motion.path
        d="M46 46 L74 74"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity={0.6}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.25, delay: 0.3, ease: easings.outExpo }}
      />
      <motion.path
        d="M74 46 L46 74"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity={0.6}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.25, delay: 0.4, ease: easings.outExpo }}
      />
    </motion.svg>
  );
}

/**
 * Empty State — Magnifying glass with no results
 */
export function IllustrationEmpty({ size = 120, title = "Natija topilmadi", ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Dotted background circle */}
      <circle cx="60" cy="56" r="42" stroke="currentColor" strokeWidth="1" strokeDasharray="3 4" opacity={0.06} />
      {/* Magnifying glass body */}
      <circle cx="52" cy="50" r="22" stroke="currentColor" strokeWidth="2" fill="currentColor" fillOpacity={0.04} opacity={0.2} />
      {/* Handle */}
      <line x1="68" y1="66" x2="86" y2="84" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity={0.15} />
      {/* Sad face inside lens */}
      <circle cx="45" cy="46" r="2" fill="currentColor" opacity={0.15} />
      <circle cx="59" cy="46" r="2" fill="currentColor" opacity={0.15} />
      <path d="M45 58 C48 54 56 54 59 58" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity={0.12} />
    </motion.svg>
  );
}

/**
 * No Bookings — Calendar with empty slots
 */
export function IllustrationNoBookings({ size = 120, title = "Bronlar yo'q", ...props }: IllustrationProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
      {...props}
    >
      <title>{title}</title>
      {/* Calendar body */}
      <rect x="22" y="28" width="76" height="72" rx="8" fill="currentColor" opacity={0.04} />
      <rect x="22" y="28" width="76" height="72" rx="8" stroke="currentColor" strokeWidth="1.5" opacity={0.15} />
      {/* Header bar */}
      <rect x="22" y="28" width="76" height="18" rx="8" fill="currentColor" opacity={0.06} />
      {/* Hanging tabs */}
      <line x1="42" y1="22" x2="42" y2="34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity={0.15} />
      <line x1="78" y1="22" x2="78" y2="34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity={0.15} />
      {/* Grid lines */}
      {[56, 68, 80].map((y) => (
        <line key={y} x1="30" y1={y} x2="90" y2={y} stroke="currentColor" strokeWidth="0.5" opacity={0.06} />
      ))}
      {[44, 60, 76].map((x) => (
        <line key={x} x1={x} y1="50" x2={x} y2="92" stroke="currentColor" strokeWidth="0.5" opacity={0.06} />
      ))}
      {/* Dash marks (empty slots) */}
      {[
        [36, 60], [52, 60], [68, 60], [84, 60],
        [36, 72], [52, 72], [68, 72],
      ].map(([x, y], i) => (
        <line key={i} x1={x - 4} y1={y} x2={x + 4} y2={y} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity={0.1} />
      ))}
    </motion.svg>
  );
}

// ================================================================
// EXPORT ALL ILLUSTRATIONS
// ================================================================

export const Illustrations = {
  stadiumFootball: StadiumFootball,
  stadiumFutsal: StadiumFutsal,
  stadiumTennis: StadiumTennis,
  success: IllustrationSuccess,
  error: IllustrationError,
  empty: IllustrationEmpty,
  noBookings: IllustrationNoBookings,
} as const;

export type IllustrationName = keyof typeof Illustrations;
