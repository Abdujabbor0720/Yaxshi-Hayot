/**
 * ================================================================
 * GLASS CARD — Glassmorphism Container Component
 * ================================================================
 * 
 * Reusable card with glassmorphism effect.
 * Supports optional framer-motion animations via `animated` prop.
 * ================================================================
 */

'use client';

import type { PropsWithChildren } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '@/lib/utils';
import { hapticScale } from '@/lib/motion';

interface GlassCardProps
  extends PropsWithChildren,
    Omit<HTMLMotionProps<'div'>, 'children'> {
  variant?: 'default' | 'strong' | 'subtle';
  /** Enable framer-motion haptic press effect */
  pressable?: boolean;
}

export function GlassCard({
  children,
  variant = 'default',
  pressable = false,
  className,
  ...props
}: GlassCardProps) {
  return (
    <motion.div
      className={cn(
        'rounded-[var(--radius)]',
        {
          glass: variant === 'default',
          'glass-strong': variant === 'strong',
          'glass-subtle': variant === 'subtle',
        },
        pressable && 'cursor-pointer',
        className,
      )}
      {...(pressable ? hapticScale : {})}
      {...props}
    >
      {children}
    </motion.div>
  );
}
