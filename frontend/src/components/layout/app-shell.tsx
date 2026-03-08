/**
 * ================================================================
 * APP SHELL — Fixed Viewport Layout (Server Component)
 * ================================================================
 * 
 * Fixed layout with:
 * - Safe area top (Telegram header)
 * - Scrollable main content area
 * - Fixed bottom navigation
 * - Safe area bottom
 * 
 * Mimics native mobile app structure.
 * ================================================================
 */

import type { PropsWithChildren } from 'react';
import { BottomNav } from './bottom-nav';

export function AppShell({ children }: PropsWithChildren) {
  return (
    <div className="fixed inset-0 flex flex-col bg-background">
      {/* Main Content — scrollable */}
      <main id="main-content" className="flex-1 scrollable tg-safe-top">
        {children}
      </main>

      {/* Bottom Navigation — fixed */}
      <BottomNav />
    </div>
  );
}
