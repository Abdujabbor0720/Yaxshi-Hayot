/**
 * ================================================================
 * FAVORITES SCREEN — Saved Stadiums
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { IllustrationEmpty } from '@/components/illustrations';
import {
  PageTransition,
  FadeIn,
} from '@/components/providers/page-transition';
import { variants } from '@/lib/motion';

export function FavoritesScreen() {
  return (
    <PageTransition>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-4">
        <FadeIn>
          <h1 className="text-xl font-bold text-foreground">
            Sevimlilar
          </h1>
        </FadeIn>

        {/* Empty State */}
        <motion.div
          className="flex flex-col items-center gap-4 pt-14"
          variants={variants.fadeInUp}
          initial="hidden"
          animate="visible"
          transition={{ delay: 0.05 }}
        >
          <IllustrationEmpty className="h-32 w-32 opacity-70" />
          <div className="space-y-1 text-center">
            <p className="text-sm font-medium text-foreground">
              Sevimlilar ro&apos;yxati bo&apos;sh
            </p>
            <p className="text-xs text-foreground-secondary">
              Yoqqan stadionlarni ♡ bosib saqlang
            </p>
          </div>
        </motion.div>
      </div>
    </PageTransition>
  );
}
