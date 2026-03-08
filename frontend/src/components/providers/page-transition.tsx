/**
 * ================================================================
 * PAGE TRANSITION — AnimatePresence Wrapper
 * ================================================================
 *
 * Wraps page content with framer-motion enter/exit transitions.
 * Uses the `variants.page` preset from motion.ts for consistent
 * page-level animations across all routes.
 *
 * Usage:
 *   <PageTransition>
 *     <YourPageContent />
 *   </PageTransition>
 * ================================================================
 */

'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { variants, durations, easings } from '@/lib/motion';

// ================================================================
// PAGE TRANSITION WRAPPER
// ================================================================

interface PageTransitionProps {
  children: React.ReactNode;
  className?: string;
  /** Custom variant key from motion.ts (default: 'page') */
  variant?: 'page' | 'fadeIn' | 'fadeInUp';
}

export function PageTransition({
  children,
  className,
  variant = 'page',
}: PageTransitionProps) {
  const pathname = usePathname();
  const selectedVariant = variants[variant];

  // page variant uses 'enter', others use 'visible'
  const animateState = variant === 'page' ? 'enter' : 'visible';

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={pathname}
        className={cn('flex-1', className)}
        variants={selectedVariant}
        initial="hidden"
        animate={animateState}
        exit="exit"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// ================================================================
// STAGGER CONTAINER — For staggered child animations
// ================================================================

interface StaggerContainerProps {
  children: React.ReactNode;
  className?: string;
  /** Delay between each child (default: 0.05s) */
  staggerDelay?: number;
  /** Delay before first child (default: 0.1s) */
  delayChildren?: number;
}

export function StaggerContainer({
  children,
  className,
  staggerDelay = 0.05,
  delayChildren = 0.1,
}: StaggerContainerProps) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="visible"
      variants={{
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: {
            staggerChildren: staggerDelay,
            delayChildren,
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

// ================================================================
// STAGGER ITEM — Child of StaggerContainer
// ================================================================

interface StaggerItemProps {
  children: React.ReactNode;
  className?: string;
}

export function StaggerItem({ children, className }: StaggerItemProps) {
  return (
    <motion.div
      className={className}
      variants={variants.fadeInUp}
    >
      {children}
    </motion.div>
  );
}

// ================================================================
// FADE IN — Simple fade-in on mount
// ================================================================

interface FadeInProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  duration?: number;
}

export function FadeIn({
  children,
  className,
  delay = 0,
  duration = durations.normal,
}: FadeInProps) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration,
        delay,
        ease: easings.outCubic,
      }}
    >
      {children}
    </motion.div>
  );
}

// ================================================================
// SLIDE UP — Slide from bottom on mount
// ================================================================

interface SlideUpProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

export function SlideUp({
  children,
  className,
  delay = 0,
}: SlideUpProps) {
  return (
    <motion.div
      className={className}
      variants={variants.slideUp}
      initial="hidden"
      animate="visible"
      custom={delay}
    >
      {children}
    </motion.div>
  );
}

// ================================================================
// SCALE IN — Scale from 0.95 on mount
// ================================================================

interface ScaleInProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

export function ScaleIn({
  children,
  className,
  delay = 0,
}: ScaleInProps) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{
        duration: durations.normal,
        delay,
        ease: easings.outCubic,
      }}
    >
      {children}
    </motion.div>
  );
}
