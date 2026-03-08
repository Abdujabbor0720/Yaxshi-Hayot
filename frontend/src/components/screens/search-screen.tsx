/**
 * ================================================================
 * SEARCH SCREEN — Stadium Discovery
 * ================================================================
 */

'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Icons } from '@/components/icons';
import { IllustrationEmpty } from '@/components/illustrations';
import { SearchResultsSkeleton } from '@/components/skeletons';
import {
  PageTransition,
  FadeIn,
} from '@/components/providers/page-transition';
import { hapticScale, variants, durations } from '@/lib/motion';

export function SearchScreen() {
  const [query, setQuery] = useState('');

  return (
    <PageTransition>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-4">
        {/* Search Input */}
        <FadeIn>
          <div className="glass flex items-center gap-3 rounded-[var(--radius)] px-4 py-3">
            <Icons.search className="h-5 w-5 shrink-0 text-foreground-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Stadion nomi yoki joylashuv..."
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-foreground-muted outline-none"
              aria-label="Stadion qidirish"
              autoFocus
            />
            <AnimatePresence>
              {query && (
                <motion.button
                  onClick={() => setQuery('')}
                  className="text-foreground-muted"
                  aria-label="Qidiruvni tozalash"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  whileTap={{ scale: 0.9 }}
                  transition={{ duration: durations.fast }}
                >
                  ✕
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </FadeIn>

        {/* Filters */}
        <FadeIn delay={0.05}>
          <div className="flex gap-2 overflow-x-auto">
            {['Hammasi', 'Yaqinda', 'Arzon', 'Top reyting', "Katta o'lcham"].map(
              (filter) => (
                <motion.button
                  key={filter}
                  className="glass shrink-0 rounded-full px-4 py-2 text-xs font-medium text-foreground-secondary transition-colors hover:text-foreground"
                  {...hapticScale}
                >
                  {filter}
                </motion.button>
              ),
            )}
          </div>
        </FadeIn>

        {/* Empty State */}
        <AnimatePresence mode="wait">
          {!query && (
            <motion.div
              key="empty"
              className="flex flex-col items-center gap-4 pt-12"
              variants={variants.fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <IllustrationEmpty className="h-28 w-28 opacity-70" />
              <p className="text-center text-sm text-foreground-secondary">
                Stadion nomi yoki manzilini kiriting
              </p>
            </motion.div>
          )}

          {/* Results / Loading */}
          {query && (
            <motion.div
              key="results"
              className="flex flex-col gap-3"
              variants={variants.fadeInUp}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <p className="text-xs text-foreground-muted">
                &ldquo;{query}&rdquo; bo&apos;yicha qidirilmoqda...
              </p>
              <SearchResultsSkeleton count={3} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </PageTransition>
  );
}
