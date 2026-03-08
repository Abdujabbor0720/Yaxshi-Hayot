/**
 * ================================================================
 * NOT FOUND — Premium 404 Page
 * ================================================================
 *
 * Creative animated SVG illustration: a football rolling off
 * an empty stadium pitch into the void.
 * Framer-motion entrance + floating ball animation.
 * ================================================================
 */

'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { Icons } from '@/components/icons';
import { easings, durations, spring } from '@/lib/motion';

// ================================================================
// LOST BALL ILLUSTRATION — Custom animated SVG
// ================================================================

function IllustrationLostBall() {
  return (
    <motion.svg
      width={200}
      height={200}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Sahifa topilmadi — adashgan to'p"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: durations.slow, ease: easings.outExpo }}
    >
      <title>Sahifa topilmadi</title>

      {/* Background dotted circle */}
      <motion.circle
        cx="100"
        cy="100"
        r="90"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="4 6"
        opacity={0.06}
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 0.06 }}
        transition={{ duration: 0.6, ease: easings.outExpo }}
      />

      {/* Stadium ground — broken/cracked pitch */}
      <motion.rect
        x="30"
        y="130"
        width="140"
        height="6"
        rx="3"
        fill="currentColor"
        opacity={0.08}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.5, delay: 0.1, ease: easings.outExpo }}
      />
      {/* Pitch dashes */}
      {[50, 80, 110, 140].map((x, i) => (
        <motion.line
          key={x}
          x1={x}
          y1="133"
          x2={x + 12}
          y2="133"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity={0.06}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.3, delay: 0.2 + i * 0.05 }}
        />
      ))}

      {/* Empty goal posts */}
      <motion.g
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.2 }}
      >
        {/* Left post */}
        <rect x="60" y="95" width="3" height="36" rx="1.5" fill="currentColor" opacity={0.12} />
        {/* Right post */}
        <rect x="137" y="95" width="3" height="36" rx="1.5" fill="currentColor" opacity={0.12} />
        {/* Crossbar */}
        <rect x="60" y="93" width="80" height="3" rx="1.5" fill="currentColor" opacity={0.12} />
        {/* Net lines */}
        {[72, 84, 96, 108, 120].map((x) => (
          <line key={x} x1={x} y1="96" x2={x} y2="130" stroke="currentColor" strokeWidth="0.5" opacity={0.05} />
        ))}
        {[105, 115, 125].map((y) => (
          <line key={y} x1="62" y1={y} x2="138" y2={y} stroke="currentColor" strokeWidth="0.5" opacity={0.04} />
        ))}
      </motion.g>

      {/* Bouncing lost football */}
      <motion.g
        initial={{ x: 0, y: 0 }}
        animate={{
          x: [0, 5, -3, 4, 0],
          y: [0, -12, 0, -6, 0],
        }}
        transition={{
          duration: 3,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        {/* Ball body */}
        <circle cx="100" cy="76" r="18" fill="currentColor" opacity={0.06} />
        <circle cx="100" cy="76" r="18" stroke="currentColor" strokeWidth="1.5" opacity={0.2} />
        {/* Pentagon pattern */}
        <path
          d="M100 62 L106 67 L104 74 L96 74 L94 67 Z"
          fill="currentColor"
          opacity={0.08}
        />
        {/* Ball detail lines */}
        <path d="M100 62 L100 58" stroke="currentColor" strokeWidth="0.75" opacity={0.1} />
        <path d="M106 67 L112 64" stroke="currentColor" strokeWidth="0.75" opacity={0.1} />
        <path d="M104 74 L108 80" stroke="currentColor" strokeWidth="0.75" opacity={0.1} />
        <path d="M96 74 L92 80" stroke="currentColor" strokeWidth="0.75" opacity={0.1} />
        <path d="M94 67 L88 64" stroke="currentColor" strokeWidth="0.75" opacity={0.1} />
      </motion.g>

      {/* Question marks floating */}
      <motion.text
        x="152"
        y="60"
        fontSize="20"
        fill="currentColor"
        opacity={0.1}
        initial={{ y: 65, opacity: 0 }}
        animate={{ y: 55, opacity: 0.1 }}
        transition={{ duration: 2, repeat: Infinity, repeatType: 'reverse' }}
      >
        ?
      </motion.text>
      <motion.text
        x="40"
        y="75"
        fontSize="14"
        fill="currentColor"
        opacity={0.07}
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 70, opacity: 0.07 }}
        transition={{ duration: 2.5, repeat: Infinity, repeatType: 'reverse', delay: 0.5 }}
      >
        ?
      </motion.text>

      {/* Shadow under ball */}
      <motion.ellipse
        cx="100"
        cy="132"
        rx="14"
        ry="3"
        fill="currentColor"
        opacity={0.06}
        animate={{ rx: [14, 12, 14], opacity: [0.06, 0.04, 0.06] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
      />
    </motion.svg>
  );
}

// ================================================================
// PAGE
// ================================================================

export default function NotFound() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-8">
      <motion.div
        className="glass flex max-w-sm flex-col items-center gap-8 rounded-[var(--radius-lg)] p-8 text-center"
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: durations.slow, ease: easings.outExpo }}
      >
        <IllustrationLostBall />

        <div className="space-y-2">
          <h1 className="text-5xl font-bold text-gradient">404</h1>
          <p className="text-base font-medium text-foreground">
            Sahifa topilmadi
          </p>
          <p className="text-sm text-foreground-secondary">
            To&apos;p maydonga qaytmadi... Bosh sahifaga qaytib, qayta urinib ko&apos;ring.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-transform pressable"
          aria-label="Bosh sahifaga qaytish"
        >
          <motion.span
            className="inline-flex items-center gap-2"
            whileTap={{ scale: 0.95 }}
            transition={spring.snappy}
          >
            <Icons.stadium className="h-4 w-4" aria-hidden="true" />
            Bosh sahifaga qaytish
          </motion.span>
        </Link>
      </motion.div>
    </div>
  );
}
