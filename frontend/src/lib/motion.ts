/**
 * ================================================================
 * MOTION PRIMITIVES — Framer Motion Shared Configuration
 * ================================================================
 *
 * Central animation config for the entire design system.
 * All durations 200-300ms, ease-out-expo curves.
 * No childish bouncing — only professional micro-interactions.
 *
 * Usage:
 *   import { transitions, variants } from '@/lib/motion';
 *   <motion.div variants={variants.fadeInUp} {...transitions.page} />
 * ================================================================
 */

import type { Variants, Transition } from 'framer-motion';

// ================================================================
// EASING CURVES — Professional Grade
// ================================================================

export const easings = {
  /** Sharp deceleration — UI elements entering */
  outExpo: [0.16, 1, 0.3, 1] as const,
  /** Smooth deceleration — page transitions */
  outQuart: [0.25, 1, 0.5, 1] as const,
  /** Subtle spring — interactive feedback */
  outCubic: [0.33, 1, 0.68, 1] as const,
  /** Entrance with slight overshoot — attention-grabbing */
  outBack: [0.34, 1.56, 0.64, 1] as const,
} as const;

// ================================================================
// TRANSITION PRESETS
// ================================================================

export const spring = {
  /** Snappy haptic-like response (buttons, toggles) */
  snappy: { type: 'spring', stiffness: 400, damping: 30 } as const,
  /** Gentle settle (modals, sheets) */
  gentle: { type: 'spring', stiffness: 260, damping: 25 } as const,
  /** Bouncy micro-interaction (badges, notifications) */
  soft: { type: 'spring', stiffness: 200, damping: 20 } as const,
} as const;

export const durations = {
  fast: 0.15,
  normal: 0.25,
  slow: 0.35,
  page: 0.3,
} as const;

// ================================================================
// VARIANT PRESETS — Reusable Animation States
// ================================================================

export const variants = {
  /** Fade in with subtle upward motion */
  fadeInUp: {
    hidden: { opacity: 0, y: 12 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: durations.normal, ease: easings.outExpo },
    },
    exit: {
      opacity: 0,
      y: -8,
      transition: { duration: durations.fast, ease: easings.outCubic },
    },
  } satisfies Variants,

  /** Fade in from nothing */
  fadeIn: {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { duration: durations.normal, ease: easings.outCubic },
    },
    exit: {
      opacity: 0,
      transition: { duration: durations.fast },
    },
  } satisfies Variants,

  /** Scale from 95% — for modals, cards */
  scaleIn: {
    hidden: { opacity: 0, scale: 0.95 },
    visible: {
      opacity: 1,
      scale: 1,
      transition: { duration: durations.normal, ease: easings.outExpo },
    },
    exit: {
      opacity: 0,
      scale: 0.97,
      transition: { duration: durations.fast },
    },
  } satisfies Variants,

  /** Slide up from bottom — for sheets, bottom panels */
  slideUp: {
    hidden: { opacity: 0, y: '100%' },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: durations.slow, ease: easings.outExpo },
    },
    exit: {
      opacity: 0,
      y: '30%',
      transition: { duration: durations.normal, ease: easings.outCubic },
    },
  } satisfies Variants,

  /** Staggered list children */
  staggerContainer: {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.06,
        delayChildren: 0.04,
      },
    },
  } satisfies Variants,

  /** Individual stagger child */
  staggerChild: {
    hidden: { opacity: 0, y: 10 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: durations.normal, ease: easings.outExpo },
    },
  } satisfies Variants,

  /** Page transition for route changes */
  page: {
    hidden: { opacity: 0, y: 6 },
    enter: {
      opacity: 1,
      y: 0,
      transition: { duration: durations.page, ease: easings.outExpo },
    },
    exit: {
      opacity: 0,
      y: -4,
      transition: { duration: durations.fast, ease: easings.outCubic },
    },
  } satisfies Variants,
} as const;

// ================================================================
// TRANSITION PROPS — Shorthand for common patterns
// ================================================================

export const transitions = {
  /** Full page animate-presence config */
  page: {
    initial: 'hidden',
    animate: 'enter',
    exit: 'exit',
    variants: variants.page,
  } as const,

  /** Stagger list wrapper */
  stagger: {
    initial: 'hidden',
    animate: 'visible',
    variants: variants.staggerContainer,
  } as const,

  /** Individual item in stagger list */
  staggerItem: {
    variants: variants.staggerChild,
  } as const,

  /** Fade-in section */
  fadeIn: {
    initial: 'hidden',
    animate: 'visible',
    exit: 'exit',
    variants: variants.fadeInUp,
  } as const,

  /** Modal / overlay */
  modal: {
    initial: 'hidden',
    animate: 'visible',
    exit: 'exit',
    variants: variants.scaleIn,
  } as const,
} as const;

// ================================================================
// HAPTIC SCALE — Button press feedback via Framer Motion
// ================================================================

export const hapticScale = {
  whileTap: { scale: 0.97 },
  transition: spring.snappy,
} as const;

export const hapticScaleStrong = {
  whileTap: { scale: 0.94 },
  transition: spring.snappy,
} as const;
