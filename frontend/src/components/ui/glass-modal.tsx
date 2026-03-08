/**
 * ================================================================
 * GLASS MODAL — Premium Glassmorphism Dialog
 * ================================================================
 *
 * Full-featured modal with:
 * - Radix Dialog primitive (accessibility, focus trap)
 * - Framer Motion enter/exit animations
 * - Glassmorphism backdrop and panel
 * - Telegram-safe bottom sheet on mobile
 * ================================================================
 */

'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { variants, durations } from '@/lib/motion';

// ================================================================
// ROOT + TRIGGER
// ================================================================

const GlassModal = DialogPrimitive.Root;
const GlassModalTrigger = DialogPrimitive.Trigger;
const GlassModalClose = DialogPrimitive.Close;
const GlassModalPortal = DialogPrimitive.Portal;

// ================================================================
// OVERLAY — Glassmorphism backdrop
// ================================================================

const GlassModalOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay ref={ref} asChild {...props}>
    <motion.div
      className={cn(
        'fixed inset-0 z-[100]',
        'bg-black/40 backdrop-blur-sm',
        className,
      )}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: durations.fast }}
    />
  </DialogPrimitive.Overlay>
));
GlassModalOverlay.displayName = 'GlassModalOverlay';

// ================================================================
// CONTENT — Glassmorphism panel
// ================================================================

interface GlassModalContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** 'center' for desktop dialog, 'bottom' for mobile sheet */
  position?: 'center' | 'bottom';
}

const GlassModalContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  GlassModalContentProps
>(({ className, children, position = 'center', ...props }, ref) => {
  const isSheet = position === 'bottom';

  return (
    <GlassModalPortal>
      <AnimatePresence>
        <GlassModalOverlay />
        <DialogPrimitive.Content ref={ref} asChild {...props}>
          <motion.div
            className={cn(
              'fixed z-[101] w-full focus:outline-none',
              // Glass effect
              'bg-[rgba(15,15,25,0.85)] backdrop-blur-xl',
              'border border-white/[0.06]',
              'shadow-[0_24px_80px_rgba(0,0,0,0.5)]',
              isSheet
                ? [
                    'bottom-0 left-0 right-0',
                    'max-h-[85dvh]',
                    'rounded-t-[var(--radius-lg)]',
                    'pb-[calc(env(safe-area-inset-bottom)+16px)]',
                  ].join(' ')
                : [
                    'left-1/2 top-1/2',
                    'max-w-lg max-h-[85dvh]',
                    'rounded-[var(--radius-lg)]',
                  ].join(' '),
              className,
            )}
            variants={isSheet ? variants.slideUp : variants.scaleIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            style={!isSheet ? { x: '-50%', y: '-50%' } : undefined}
          >
            {/* Sheet drag indicator */}
            {isSheet && (
              <div className="flex justify-center pt-3 pb-1">
                <div className="h-1 w-10 rounded-full bg-white/10" />
              </div>
            )}

            <div className="scrollable max-h-[80dvh] px-5 py-4">
              {children}
            </div>
          </motion.div>
        </DialogPrimitive.Content>
      </AnimatePresence>
    </GlassModalPortal>
  );
});
GlassModalContent.displayName = 'GlassModalContent';

// ================================================================
// HEADER / TITLE / DESCRIPTION
// ================================================================

function GlassModalHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mb-4 space-y-1.5', className)}
      {...props}
    />
  );
}

const GlassModalTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-lg font-semibold text-foreground', className)}
    {...props}
  />
));
GlassModalTitle.displayName = 'GlassModalTitle';

const GlassModalDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-foreground-secondary', className)}
    {...props}
  />
));
GlassModalDescription.displayName = 'GlassModalDescription';

// ================================================================
// FOOTER
// ================================================================

function GlassModalFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mt-4 flex gap-3', className)}
      {...props}
    />
  );
}

// ================================================================
// EXPORTS
// ================================================================

export {
  GlassModal,
  GlassModalTrigger,
  GlassModalClose,
  GlassModalContent,
  GlassModalOverlay,
  GlassModalHeader,
  GlassModalTitle,
  GlassModalDescription,
  GlassModalFooter,
};
