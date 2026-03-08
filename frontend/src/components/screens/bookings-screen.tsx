/**
 * ================================================================
 * BOOKINGS SCREEN — User Reservations
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { IllustrationNoBookings } from '@/components/illustrations';
import {
  PageTransition,
  FadeIn,
} from '@/components/providers/page-transition';
import { hapticScale, variants } from '@/lib/motion';

export function BookingsScreen() {
  return (
    <PageTransition>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-4">
        <FadeIn>
          <h1 className="text-xl font-bold text-foreground">
            Bronlarim
          </h1>
        </FadeIn>

        {/* Tabs */}
        <FadeIn delay={0.05}>
          <div className="flex gap-1 rounded-[var(--radius)] bg-surface p-1">
            {['Faol', 'Kutilmoqda', 'Tarix'].map((tab, i) => (
              <motion.button
                key={tab}
                className={`flex-1 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium transition-colors ${
                  i === 0
                    ? 'bg-surface-elevated text-foreground'
                    : 'text-foreground-muted'
                }`}
                {...hapticScale}
              >
                {tab}
              </motion.button>
            ))}
          </div>
        </FadeIn>

        {/* Empty State */}
        <motion.div
          className="flex flex-col items-center gap-4 pt-10"
          variants={variants.fadeInUp}
          initial="hidden"
          animate="visible"
          transition={{ delay: 0.1 }}
        >
          <IllustrationNoBookings className="h-32 w-32 opacity-70" />
          <div className="space-y-1 text-center">
            <p className="text-sm font-medium text-foreground">
              Bronlar yo&apos;q
            </p>
            <p className="text-xs text-foreground-secondary">
              Stadionlarni ko&apos;rib chiqing va bron qiling
            </p>
          </div>
        </motion.div>
      </div>
    </PageTransition>
  );
}
