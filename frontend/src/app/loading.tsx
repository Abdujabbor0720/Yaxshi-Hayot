/**
 * ================================================================
 * LOADING — Global Loading Skeleton
 * ================================================================
 */

import { Icons } from '@/components/icons';

export default function Loading() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4 animate-fade-in">
        <Icons.loader className="h-8 w-8 text-primary" />
        <p className="text-xs text-foreground-muted">Yuklanmoqda...</p>
      </div>
    </div>
  );
}
