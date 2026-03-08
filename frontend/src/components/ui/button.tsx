/**
 * ================================================================
 * BUTTON — Shadcn/UI Compatible Button with Glassmorphism
 * ================================================================
 * 
 * Uses class-variance-authority for variant management.
 * Supports all standard button variants + glass variant.
 * ================================================================
 */

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2',
    'whitespace-nowrap rounded-[var(--radius-sm)] text-sm font-medium',
    'transition-all duration-200 pressable',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
    'disabled:pointer-events-none disabled:opacity-50',
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-lg shadow-primary/20 hover:brightness-110',
        secondary:
          'bg-surface-elevated text-foreground hover:bg-surface-border',
        ghost: 'text-foreground-secondary hover:bg-surface hover:text-foreground',
        glass: 'glass text-foreground hover:bg-white/5',
        danger: 'bg-danger text-white hover:brightness-110',
        outline: 'border border-surface-border text-foreground hover:bg-surface',
      },
      size: {
        default: 'h-11 px-5',
        sm: 'h-9 px-3 text-xs',
        lg: 'h-12 px-8 text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
