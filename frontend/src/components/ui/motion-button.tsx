/**
 * ================================================================
 * MOTION BUTTON — Premium Animated Button
 * ================================================================
 *
 * Framer Motion powered button with:
 * - Haptic-feel scale-down on press (whileTap)
 * - Hover lift + glow effect
 * - Loading spinner state
 * - Inherits all CVA button variants
 * - Telegram HapticFeedback integration
 * ================================================================
 */

'use client';

import * as React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { spring } from '@/lib/motion';

// ================================================================
// CVA VARIANTS
// ================================================================

const motionButtonVariants = cva(
  [
    'relative inline-flex items-center justify-center gap-2',
    'rounded-[var(--radius)] font-medium',
    'transition-colors duration-150',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
    'disabled:pointer-events-none disabled:opacity-40',
    'select-none cursor-pointer',
  ].join(' '),
  {
    variants: {
      variant: {
        primary: [
          'bg-primary text-white',
          'shadow-[0_2px_12px_rgba(34,197,94,0.25)]',
          'hover:shadow-[0_4px_20px_rgba(34,197,94,0.35)]',
        ].join(' '),
        secondary: [
          'bg-white/[0.06] text-foreground',
          'border border-white/[0.08]',
          'hover:bg-white/[0.1]',
        ].join(' '),
        glass: [
          'bg-[rgba(255,255,255,0.04)] text-foreground',
          'backdrop-blur-lg',
          'border border-white/[0.06]',
          'hover:bg-[rgba(255,255,255,0.08)]',
        ].join(' '),
        danger: [
          'bg-red-500/10 text-red-400',
          'border border-red-500/20',
          'hover:bg-red-500/20',
        ].join(' '),
        ghost: [
          'text-foreground-secondary',
          'hover:text-foreground hover:bg-white/[0.04]',
        ].join(' '),
        link: [
          'text-primary underline-offset-4',
          'hover:underline',
        ].join(' '),
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-base',
        xl: 'h-14 px-8 text-lg',
        icon: 'h-10 w-10',
        'icon-sm': 'h-8 w-8',
        'icon-lg': 'h-12 w-12',
      },
      fullWidth: {
        true: 'w-full',
        false: '',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
      fullWidth: false,
    },
  },
);

// ================================================================
// LOADING SPINNER
// ================================================================

function LoadingSpinner({ className }: { className?: string }) {
  return (
    <motion.svg
      className={cn('h-4 w-4', className)}
      viewBox="0 0 24 24"
      fill="none"
      animate={{ rotate: 360 }}
      transition={{
        duration: 0.8,
        repeat: Infinity,
        ease: 'linear',
      }}
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        className="opacity-20"
      />
      <motion.circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="40 60"
        initial={{ rotate: 0 }}
        animate={{ rotate: 360 }}
        transition={{
          duration: 1.2,
          repeat: Infinity,
          ease: 'linear',
        }}
      />
    </motion.svg>
  );
}

// ================================================================
// COMPONENT
// ================================================================

interface MotionButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'children'>,
    VariantProps<typeof motionButtonVariants> {
  /** Show loading spinner and disable interaction */
  loading?: boolean;
  /** Left icon/element */
  leftIcon?: React.ReactNode;
  /** Right icon/element */
  rightIcon?: React.ReactNode;
  /** Button content */
  children: React.ReactNode;
  /** Scale intensity: 'subtle' (0.97) or 'strong' (0.94) */
  haptic?: 'subtle' | 'strong';
}

const MotionButton = React.forwardRef<HTMLButtonElement, MotionButtonProps>(
  (
    {
      className,
      variant,
      size,
      fullWidth,
      loading = false,
      leftIcon,
      rightIcon,
      children,
      haptic = 'subtle',
      disabled,
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;
    const tapScale = haptic === 'strong' ? 0.94 : 0.97;

    return (
      <motion.button
        ref={ref}
        className={cn(
          motionButtonVariants({ variant, size, fullWidth }),
          className,
        )}
        disabled={isDisabled}
        whileTap={!isDisabled ? { scale: tapScale } : undefined}
        whileHover={!isDisabled ? { scale: 1.01 } : undefined}
        transition={spring.snappy}
        {...props}
      >
        {/* Loading overlay */}
        {loading && (
          <motion.span
            className="absolute inset-0 flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.15 }}
          >
            <LoadingSpinner />
          </motion.span>
        )}

        {/* Content - invisible when loading */}
        <span
          className={cn(
            'inline-flex items-center gap-2',
            loading && 'invisible',
          )}
        >
          {leftIcon && <span className="shrink-0">{leftIcon}</span>}
          {children}
          {rightIcon && <span className="shrink-0">{rightIcon}</span>}
        </span>
      </motion.button>
    );
  },
);
MotionButton.displayName = 'MotionButton';

export { MotionButton, motionButtonVariants };
export type { MotionButtonProps };
