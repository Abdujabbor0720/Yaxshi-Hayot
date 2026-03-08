/**
 * ================================================================
 * ERROR — Global Error Boundary
 * ================================================================
 */

'use client';

import { Icons } from '@/components/icons';
import { Button } from '@/components/ui/button';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-8">
      <div className="glass flex max-w-sm flex-col items-center gap-6 rounded-[var(--radius-lg)] p-8 text-center animate-fade-in">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-danger/10">
          <Icons.football className="h-10 w-10 text-danger" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">
            Xatolik yuz berdi
          </h2>
          <p className="text-sm text-foreground-secondary">
            {error.message || "Noma'lum xatolik. Qayta urinib ko'ring."}
          </p>
        </div>
        <Button onClick={reset} variant="default" aria-label="Qayta urinish">
          Qayta urinish
        </Button>
      </div>
    </div>
  );
}
