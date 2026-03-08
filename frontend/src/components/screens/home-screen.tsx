/**
 * ================================================================
 * HOME SCREEN — Main Landing View
 * ================================================================
 * 
 * Client component — uses Telegram user data, Zustand store.
 * Glassmorphism cards, hero section, featured stadiums.
 * Premium design system: framer-motion stagger, custom SVGs.
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { Icons } from '@/components/icons';
import { useTelegram } from '@/hooks/use-telegram';
import { GlassCard } from '@/components/ui/glass-card';
import { StadiumListSkeleton } from '@/components/skeletons';
import { StadiumFootball } from '@/components/illustrations';
import {
  PageTransition,
  StaggerContainer,
  StaggerItem,
  FadeIn,
} from '@/components/providers/page-transition';
import { hapticScale } from '@/lib/motion';

export function HomeScreen() {
  const { user } = useTelegram();
  const firstName = user?.first_name || 'Foydalanuvchi';

  return (
    <PageTransition>
      <div className="flex flex-col gap-6 px-4 pb-4 pt-4">
        {/* ---- Hero Section ---- */}
        <FadeIn>
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-foreground">
                  Salom, {firstName}! 👋
                </h1>
                <p className="text-sm text-foreground-secondary">
                  Bugun qaysi stadion band qilamiz?
                </p>
              </div>
              <StadiumFootball className="h-14 w-14 opacity-60" />
            </div>
          </section>
        </FadeIn>

        {/* ---- Quick Search ---- */}
        <FadeIn delay={0.05}>
          <motion.button
            className="glass flex w-full items-center gap-3 rounded-[var(--radius)] px-4 py-3.5 text-left"
            aria-label="Stadion qidirish"
            {...hapticScale}
          >
            <Icons.search className="h-5 w-5 text-foreground-muted" />
            <span className="text-sm text-foreground-muted">
              Stadion qidirish...
            </span>
          </motion.button>
        </FadeIn>

        {/* ---- Quick Actions ---- */}
        <StaggerContainer className="grid grid-cols-3 gap-3" staggerDelay={0.06} delayChildren={0.08}>
          <StaggerItem>
            <QuickAction icon="location" label="Yaqin atrofda" />
          </StaggerItem>
          <StaggerItem>
            <QuickAction icon="trophy" label="Top stadionlar" />
          </StaggerItem>
          <StaggerItem>
            <QuickAction icon="clock" label="Bugun bo'sh" />
          </StaggerItem>
        </StaggerContainer>

        {/* ---- Featured Stadiums ---- */}
        <FadeIn delay={0.15}>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-foreground">
                🏟️ Mashhur stadionlar
              </h2>
              <motion.button
                className="text-xs text-primary"
                aria-label="Barcha stadionlarni ko'rish"
                {...hapticScale}
              >
                Hammasi →
              </motion.button>
            </div>

            <StadiumListSkeleton count={3} />
          </section>
        </FadeIn>
      </div>
    </PageTransition>
  );
}

// ================================================================
// SUB-COMPONENTS
// ================================================================

function QuickAction({
  icon,
  label,
}: {
  icon: keyof typeof Icons;
  label: string;
}) {
  const Icon = Icons[icon];

  return (
    <GlassCard pressable className="flex flex-col items-center gap-2 py-4">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-elevated">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <span className="text-[11px] font-medium text-foreground-secondary">
        {label}
      </span>
    </GlassCard>
  );
}
