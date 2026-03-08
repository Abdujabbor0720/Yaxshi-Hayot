/**
 * ================================================================
 * PROFILE SCREEN — User Info & Settings
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { Icons } from '@/components/icons';
import { GlassCard } from '@/components/ui/glass-card';
import { useTelegram } from '@/hooks/use-telegram';
import {
  PageTransition,
  FadeIn,
  StaggerContainer,
  StaggerItem,
} from '@/components/providers/page-transition';
import { hapticScale, variants } from '@/lib/motion';

export function ProfileScreen() {
  const { user } = useTelegram();

  return (
    <PageTransition>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-4">
        {/* User Header */}
        <FadeIn>
          <section className="flex items-center gap-4">
            <motion.div
              className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-elevated"
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.1 }}
            >
              <Icons.user className="h-8 w-8 text-primary" />
            </motion.div>
            <div className="flex-1">
              <h1 className="text-lg font-bold text-foreground">
                {user?.first_name || 'Foydalanuvchi'}{' '}
                {user?.last_name || ''}
              </h1>
              {user?.username && (
                <p className="text-sm text-foreground-secondary">
                  @{user.username}
                </p>
              )}
            </div>
          </section>
        </FadeIn>

        {/* Stats */}
        <StaggerContainer className="grid grid-cols-3 gap-3" staggerDelay={0.06} delayChildren={0.05}>
          <StaggerItem>
            <GlassCard className="flex flex-col items-center gap-1 py-4">
              <span className="text-xl font-bold text-foreground">0</span>
              <span className="text-[10px] text-foreground-muted">Bronlar</span>
            </GlassCard>
          </StaggerItem>
          <StaggerItem>
            <GlassCard className="flex flex-col items-center gap-1 py-4">
              <span className="text-xl font-bold text-foreground">0</span>
              <span className="text-[10px] text-foreground-muted">Sevimlilar</span>
            </GlassCard>
          </StaggerItem>
          <StaggerItem>
            <GlassCard className="flex flex-col items-center gap-1 py-4">
              <span className="text-xl font-bold text-foreground">0</span>
              <span className="text-[10px] text-foreground-muted">Sharhlar</span>
            </GlassCard>
          </StaggerItem>
        </StaggerContainer>

        {/* Menu Items */}
        <StaggerContainer className="flex flex-col gap-2" staggerDelay={0.04} delayChildren={0.12}>
          <StaggerItem>
            <MenuItem icon="wallet" label="To'lovlar tarixi" />
          </StaggerItem>
          <StaggerItem>
            <MenuItem icon="star" label="Baholashlarim" />
          </StaggerItem>
          <StaggerItem>
            <MenuItem icon="location" label="Manzillarim" />
          </StaggerItem>
          <StaggerItem>
            <MenuItem icon="clock" label="So'nggi ko'rilganlar" />
          </StaggerItem>
        </StaggerContainer>
      </div>
    </PageTransition>
  );
}

function MenuItem({ icon, label }: { icon: keyof typeof Icons; label: string }) {
  const Icon = Icons[icon];

  return (
    <GlassCard pressable className="flex items-center justify-between px-4 py-3.5">
      <div className="flex items-center gap-3">
        <Icon className="h-5 w-5 text-foreground-secondary" />
        <span className="text-sm text-foreground">{label}</span>
      </div>
      <Icons.chevronRight className="h-4 w-4 text-foreground-muted" />
    </GlassCard>
  );
}
