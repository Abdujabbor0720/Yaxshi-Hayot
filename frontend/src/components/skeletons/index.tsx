/**
 * ================================================================
 * STADIUM CARD SKELETON — Zero-CLS Loading Placeholder
 * ================================================================
 *
 * Exact-dimension skeleton that matches the real StadiumCard layout.
 * Uses Framer Motion for staggered fade-in, no layout shift.
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { variants, transitions, durations, easings } from '@/lib/motion';

// ================================================================
// STADIUM CARD SKELETON — Matches real card exactly
// ================================================================

export function StadiumCardSkeleton() {
  return (
    <div className="glass flex gap-3 rounded-[var(--radius)] p-3">
      {/* Image placeholder — 80x80 matches real image */}
      <div className="h-20 w-20 shrink-0 rounded-[var(--radius-sm)] bg-surface-elevated animate-shimmer" />

      {/* Content column */}
      <div className="flex flex-1 flex-col justify-between py-0.5">
        {/* Title */}
        <div className="h-4 w-3/4 rounded-md bg-surface-elevated animate-shimmer" />
        {/* Location row */}
        <div className="flex items-center gap-1.5">
          <div className="h-3 w-3 rounded-full bg-surface-elevated animate-shimmer" />
          <div className="h-3 w-24 rounded bg-surface-elevated animate-shimmer" />
        </div>
        {/* Bottom row — rating + price */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <div className="h-3 w-3 rounded-full bg-surface-elevated animate-shimmer" />
            <div className="h-3 w-7 rounded bg-surface-elevated animate-shimmer" />
          </div>
          <div className="h-3 w-20 rounded bg-surface-elevated animate-shimmer" />
          {/* Availability dot */}
          <div className="ml-auto h-2.5 w-2.5 rounded-full bg-surface-elevated animate-shimmer" />
        </div>
      </div>
    </div>
  );
}

// ================================================================
// STADIUM LIST SKELETON — Full scrollable list
// ================================================================

export function StadiumListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <motion.div
      className="flex flex-col gap-3"
      {...transitions.stagger}
    >
      {Array.from({ length: count }).map((_, i) => (
        <motion.div key={i} variants={variants.staggerChild}>
          <StadiumCardSkeleton />
        </motion.div>
      ))}
    </motion.div>
  );
}

// ================================================================
// STADIUM DETAIL SKELETON — Full page detail
// ================================================================

export function StadiumDetailSkeleton() {
  return (
    <motion.div
      className="flex flex-col gap-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: durations.normal, ease: easings.outExpo }}
    >
      {/* Hero image */}
      <div className="h-52 w-full rounded-[var(--radius-lg)] bg-surface-elevated animate-shimmer" />

      {/* Title + rating */}
      <div className="space-y-2 px-4">
        <div className="h-6 w-2/3 rounded-md bg-surface-elevated animate-shimmer" />
        <div className="flex items-center gap-3">
          <div className="h-4 w-12 rounded bg-surface-elevated animate-shimmer" />
          <div className="h-4 w-24 rounded bg-surface-elevated animate-shimmer" />
        </div>
      </div>

      {/* Info cards row */}
      <div className="grid grid-cols-3 gap-3 px-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="glass flex flex-col items-center gap-2 rounded-[var(--radius)] py-4"
          >
            <div className="h-8 w-8 rounded-full bg-surface-elevated animate-shimmer" />
            <div className="h-3 w-12 rounded bg-surface-elevated animate-shimmer" />
          </div>
        ))}
      </div>

      {/* Time slots */}
      <div className="space-y-2 px-4">
        <div className="h-4 w-20 rounded bg-surface-elevated animate-shimmer" />
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-10 rounded-[var(--radius-sm)] bg-surface-elevated animate-shimmer"
            />
          ))}
        </div>
      </div>

      {/* Description */}
      <div className="space-y-2 px-4">
        <div className="h-4 w-full rounded bg-surface-elevated animate-shimmer" />
        <div className="h-4 w-5/6 rounded bg-surface-elevated animate-shimmer" />
        <div className="h-4 w-3/4 rounded bg-surface-elevated animate-shimmer" />
      </div>
    </motion.div>
  );
}

// ================================================================
// BOOKING CARD SKELETON — Matches booking history item
// ================================================================

export function BookingCardSkeleton() {
  return (
    <div className="glass flex items-center gap-3 rounded-[var(--radius)] p-3">
      {/* Status indicator */}
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-elevated animate-shimmer" />
      {/* Content */}
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="h-4 w-1/2 rounded bg-surface-elevated animate-shimmer" />
        <div className="h-3 w-3/4 rounded bg-surface-elevated animate-shimmer" />
      </div>
      {/* Price */}
      <div className="h-5 w-16 rounded bg-surface-elevated animate-shimmer" />
    </div>
  );
}

// ================================================================
// PROFILE SKELETON — Matches profile page layout
// ================================================================

export function ProfileSkeleton() {
  return (
    <motion.div
      className="flex flex-col gap-4 px-4 pt-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: durations.normal }}
    >
      {/* Avatar + name */}
      <div className="flex items-center gap-4">
        <div className="h-16 w-16 rounded-full bg-surface-elevated animate-shimmer" />
        <div className="space-y-2">
          <div className="h-5 w-32 rounded bg-surface-elevated animate-shimmer" />
          <div className="h-3 w-20 rounded bg-surface-elevated animate-shimmer" />
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="glass flex flex-col items-center gap-1.5 rounded-[var(--radius)] py-4"
          >
            <div className="h-6 w-8 rounded bg-surface-elevated animate-shimmer" />
            <div className="h-3 w-12 rounded bg-surface-elevated animate-shimmer" />
          </div>
        ))}
      </div>

      {/* Menu items */}
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="glass flex items-center gap-3 rounded-[var(--radius)] px-4 py-3.5"
          >
            <div className="h-5 w-5 rounded bg-surface-elevated animate-shimmer" />
            <div className="h-4 w-28 rounded bg-surface-elevated animate-shimmer" />
          </div>
        ))}
      </div>
    </motion.div>
  );
}

// ================================================================
// SEARCH RESULTS SKELETON
// ================================================================

export function SearchResultsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <motion.div
      className="flex flex-col gap-3"
      {...transitions.stagger}
    >
      {/* Filter chips */}
      <div className="flex gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-8 w-20 shrink-0 rounded-full bg-surface-elevated animate-shimmer"
          />
        ))}
      </div>

      {/* Result cards */}
      {Array.from({ length: count }).map((_, i) => (
        <motion.div key={i} variants={variants.staggerChild}>
          <StadiumCardSkeleton />
        </motion.div>
      ))}
    </motion.div>
  );
}
