/**
 * ================================================================
 * DYNAMIC IMPORTS — Lazy-Loaded Heavy Components
 * ================================================================
 *
 * Uses next/dynamic to code-split heavy components:
 * - Illustrations (SVG + framer-motion) — ~15KB
 * - Glass Modal / Sheet (Radix + framer-motion) — ~12KB
 * - Skeletons — ~8KB
 *
 * Keeps initial TWA bundle under 200KB.
 * All heavy components are loaded on demand with SSR disabled.
 * ================================================================
 */

import dynamic from 'next/dynamic';

// ================================================================
// ILLUSTRATIONS — Code-split all SVG illustrations
// ================================================================

export const DynamicStadiumFootball = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.StadiumFootball),
  { ssr: false },
);

export const DynamicStadiumFutsal = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.StadiumFutsal),
  { ssr: false },
);

export const DynamicStadiumTennis = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.StadiumTennis),
  { ssr: false },
);

export const DynamicIllustrationSuccess = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.IllustrationSuccess),
  { ssr: false },
);

export const DynamicIllustrationError = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.IllustrationError),
  { ssr: false },
);

export const DynamicIllustrationEmpty = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.IllustrationEmpty),
  { ssr: false },
);

export const DynamicIllustrationNoBookings = dynamic(
  () => import('@/components/illustrations').then((mod) => mod.IllustrationNoBookings),
  { ssr: false },
);

// ================================================================
// GLASS MODAL — Radix Dialog + framer-motion
// ================================================================

export const DynamicGlassModalContent = dynamic(
  () => import('@/components/ui/glass-modal').then((mod) => mod.GlassModalContent),
  { ssr: false },
);

// ================================================================
// GLASS SHEET — Bottom sheet + framer-motion drag
// ================================================================

export const DynamicGlassSheetContent = dynamic(
  () => import('@/components/ui/glass-sheet').then((mod) => mod.GlassSheetContent),
  { ssr: false },
);

// ================================================================
// AVAILABILITY PULSE — Animated SVG indicator
// ================================================================

export const DynamicAvailabilityPulse = dynamic(
  () => import('@/components/ui/availability-pulse').then((mod) => mod.AvailabilityPulse),
  { ssr: false },
);
