/**
 * ================================================================
 * SKELETON — Loading Placeholder with Shimmer
 * ================================================================
 */

import { cn } from '@/lib/utils';

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-sm)] bg-surface-elevated animate-shimmer',
        className,
      )}
      {...props}
    />
  );
}
