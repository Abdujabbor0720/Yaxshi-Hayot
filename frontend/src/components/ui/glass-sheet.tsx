/**
 * ================================================================
 * GLASS SHEET — Premium Bottom Sheet
 * ================================================================
 *
 * Slide-up bottom sheet with:
 * - Radix Dialog for accessibility
 * - Framer Motion drag-to-dismiss
 * - Glassmorphism panel
 * - Telegram safe area padding
 * - Snap points for partial heights
 * ================================================================
 */

'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  motion,
  AnimatePresence,
  useMotionValue,
  type PanInfo,
} from 'framer-motion';
import { cn } from '@/lib/utils';
import { spring, durations } from '@/lib/motion';

// ================================================================
// ROOT + TRIGGER
// ================================================================

const GlassSheet = DialogPrimitive.Root;
const GlassSheetTrigger = DialogPrimitive.Trigger;
const GlassSheetClose = DialogPrimitive.Close;

// ================================================================
// OVERLAY
// ================================================================

const GlassSheetOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay ref={ref} asChild {...props}>
    <motion.div
      className={cn('fixed inset-0 z-[100] bg-black/50', className)}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: durations.fast }}
    />
  </DialogPrimitive.Overlay>
));
GlassSheetOverlay.displayName = 'GlassSheetOverlay';

// ================================================================
// CONTENT
// ================================================================

interface GlassSheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Maximum height of the sheet ('sm' | 'md' | 'lg' | 'full') */
  size?: 'sm' | 'md' | 'lg' | 'full';
  /** Enable drag-to-dismiss gesture */
  draggable?: boolean;
  /** Called when sheet is dismissed by drag */
  onDragDismiss?: () => void;
}

const sheetHeights = {
  sm: 'max-h-[35dvh]',
  md: 'max-h-[55dvh]',
  lg: 'max-h-[75dvh]',
  full: 'max-h-[92dvh]',
} as const;

const DISMISS_THRESHOLD = 120;

const GlassSheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  GlassSheetContentProps
>(
  (
    {
      className,
      children,
      size = 'md',
      draggable = true,
      onDragDismiss,
      ...props
    },
    ref,
  ) => {
    const y = useMotionValue(0);

    function handleDragEnd(_: unknown, info: PanInfo) {
      if (info.offset.y > DISMISS_THRESHOLD || info.velocity.y > 500) {
        onDragDismiss?.();
      }
    }

    return (
      <DialogPrimitive.Portal>
        <AnimatePresence>
          <GlassSheetOverlay />
          <DialogPrimitive.Content ref={ref} asChild {...props}>
            <motion.div
              className={cn(
                'fixed bottom-0 left-0 right-0 z-[101]',
                'w-full focus:outline-none',
                sheetHeights[size],
                // Glassmorphism
                'bg-[rgba(15,15,25,0.92)] backdrop-blur-2xl',
                'border-t border-white/[0.06]',
                'rounded-t-[20px]',
                'shadow-[0_-16px_64px_rgba(0,0,0,0.5)]',
                // Telegram safe area
                'pb-[calc(env(safe-area-inset-bottom)+12px)]',
                className,
              )}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={spring.snappy}
              style={{ y }}
              drag={draggable ? 'y' : false}
              dragConstraints={{ top: 0 }}
              dragElastic={0.1}
              onDragEnd={handleDragEnd}
            >
              {/* Drag handle */}
              {draggable && (
                <div className="flex justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing">
                  <div className="h-[5px] w-9 rounded-full bg-white/12" />
                </div>
              )}

              {/* Scrollable content */}
              <div className="scrollable flex-1 overflow-y-auto overscroll-contain px-5 py-2">
                {children}
              </div>
            </motion.div>
          </DialogPrimitive.Content>
        </AnimatePresence>
      </DialogPrimitive.Portal>
    );
  },
);
GlassSheetContent.displayName = 'GlassSheetContent';

// ================================================================
// HEADER / TITLE
// ================================================================

function GlassSheetHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mb-4 space-y-1', className)}
      {...props}
    />
  );
}

const GlassSheetTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-base font-semibold text-foreground', className)}
    {...props}
  />
));
GlassSheetTitle.displayName = 'GlassSheetTitle';

const GlassSheetDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-foreground-secondary', className)}
    {...props}
  />
));
GlassSheetDescription.displayName = 'GlassSheetDescription';

// ================================================================
// EXPORTS
// ================================================================

export {
  GlassSheet,
  GlassSheetTrigger,
  GlassSheetClose,
  GlassSheetContent,
  GlassSheetHeader,
  GlassSheetTitle,
  GlassSheetDescription,
};
