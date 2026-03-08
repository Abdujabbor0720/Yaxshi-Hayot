/**
 * ================================================================
 * BOTTOM NAVIGATION — Native Tab Bar
 * ================================================================
 * 
 * Fixed bottom navigation with glassmorphism.
 * Uses Telegram haptic feedback + framer-motion press animation.
 * Respects safe-area-inset-bottom.
 * ================================================================
 */

'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Icons, type IconName } from '@/components/icons';
import { useTelegram } from '@/hooks/use-telegram';
import { cn } from '@/lib/utils';
import { spring } from '@/lib/motion';

// ================================================================
// NAV ITEMS
// ================================================================

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Bosh sahifa', icon: 'stadium' },
  { href: '/search', label: 'Qidirish', icon: 'search' },
  { href: '/bookings', label: 'Bronlar', icon: 'booking' },
  { href: '/favorites', label: 'Sevimlilar', icon: 'heart' },
  { href: '/profile', label: 'Profil', icon: 'user' },
];

// ================================================================
// COMPONENT
// ================================================================

export function BottomNav() {
  const pathname = usePathname();
  const { haptic } = useTelegram();

  return (
    <nav className="glass-strong tg-safe-bottom relative z-50 border-t border-white/5" aria-label="Asosiy navigatsiya">
      <div className="mx-auto flex max-w-lg items-center justify-around px-2 py-1">
        {NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href || 
            (item.href !== '/' && pathname.startsWith(item.href));
          const Icon = Icons[item.icon];

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => haptic('light')}
              className="relative flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl"
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
            >
              <motion.div
                className="flex flex-col items-center gap-0.5"
                whileTap={{ scale: 0.9 }}
                transition={spring.snappy}
              >
                <Icon
                  className={cn(
                    'h-5 w-5 transition-colors duration-200',
                    isActive
                      ? 'text-primary'
                      : 'text-foreground-muted',
                  )}
                />
                <span
                  className={cn(
                    'text-[10px] font-medium leading-none transition-colors duration-200',
                    isActive
                      ? 'text-primary'
                      : 'text-foreground-muted',
                  )}
                >
                  {item.label}
                </span>
              </motion.div>

              {/* Active indicator with layout animation */}
              {isActive && (
                <motion.div
                  className="absolute -bottom-0 h-0.5 w-6 rounded-full bg-primary"
                  layoutId="nav-indicator"
                  transition={spring.snappy}
                />
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
