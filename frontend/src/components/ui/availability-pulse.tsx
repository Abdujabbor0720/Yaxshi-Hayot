/**
 * ================================================================
 * PULSATING SVG — Stadium Availability Status Indicator
 * ================================================================
 *
 * Premium animated SVG that indicates stadium slot availability.
 * Three states: available (green pulse), limited (amber pulse), full (red static).
 *
 * The animation is GPU-accelerated via SVG filters and opacity,
 * NOT CSS box-shadow (which triggers repaints).
 *
 * Usage:
 *   <AvailabilityPulse status="available" />
 *   <AvailabilityPulse status="limited" label="3 ta joy qoldi" />
 *   <AvailabilityPulse status="full" />
 * ================================================================
 */

'use client';

import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

// ================================================================
// TYPES
// ================================================================

type AvailabilityStatus = 'available' | 'limited' | 'full';

interface AvailabilityPulseProps {
  status: AvailabilityStatus;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

// ================================================================
// CONFIG PER STATUS
// ================================================================

const statusConfig = {
  available: {
    color: 'hsl(142, 76%, 36%)',
    colorMuted: 'hsla(142, 76%, 36%, 0.15)',
    label: "Bo'sh joylar mavjud",
    dotClass: 'bg-success',
    textClass: 'text-success',
  },
  limited: {
    color: 'hsl(38, 92%, 50%)',
    colorMuted: 'hsla(38, 92%, 50%, 0.15)',
    label: 'Kam joy qoldi',
    dotClass: 'bg-warning',
    textClass: 'text-warning',
  },
  full: {
    color: 'hsl(0, 84%, 60%)',
    colorMuted: 'hsla(0, 84%, 60%, 0.15)',
    label: 'Band',
    dotClass: 'bg-danger',
    textClass: 'text-danger',
  },
} as const;

const sizeConfig = {
  sm: { svgSize: 32, dotR: 3.5, ringR: 8, fontSize: 'text-[10px]' },
  md: { svgSize: 40, dotR: 4.5, ringR: 10, fontSize: 'text-xs' },
  lg: { svgSize: 52, dotR: 6, ringR: 14, fontSize: 'text-sm' },
} as const;

// ================================================================
// COMPONENT
// ================================================================

export function AvailabilityPulse({
  status,
  label,
  size = 'md',
  className,
}: AvailabilityPulseProps) {
  const config = statusConfig[status];
  const sizeConf = sizeConfig[size];
  const isPulsing = status !== 'full';
  const displayLabel = label || config.label;
  const cx = sizeConf.svgSize / 2;
  const cy = sizeConf.svgSize / 2;

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      {/* SVG Pulse Indicator */}
      <svg
        width={sizeConf.svgSize}
        height={sizeConf.svgSize}
        viewBox={`0 0 ${sizeConf.svgSize} ${sizeConf.svgSize}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        {/* Outer pulsing ring — GPU-accelerated opacity animation */}
        {isPulsing && (
          <>
            <motion.circle
              cx={cx}
              cy={cy}
              r={sizeConf.ringR}
              stroke={config.color}
              strokeWidth={1}
              fill="none"
              initial={{ opacity: 0.4, scale: 0.8 }}
              animate={{
                opacity: [0.4, 0.08, 0.4],
                scale: [0.8, 1.3, 0.8],
              }}
              transition={{
                duration: 2.4,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              style={{ transformOrigin: `${cx}px ${cy}px` }}
            />
            <motion.circle
              cx={cx}
              cy={cy}
              r={sizeConf.ringR * 0.7}
              fill={config.color}
              initial={{ opacity: 0.08 }}
              animate={{ opacity: [0.08, 0.16, 0.08] }}
              transition={{
                duration: 2.4,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            />
          </>
        )}

        {/* Core dot — solid, always visible */}
        <circle
          cx={cx}
          cy={cy}
          r={sizeConf.dotR}
          fill={config.color}
          opacity={0.9}
        />

        {/* Inner highlight — gives depth */}
        <circle
          cx={cx - sizeConf.dotR * 0.25}
          cy={cy - sizeConf.dotR * 0.25}
          r={sizeConf.dotR * 0.4}
          fill="white"
          opacity={0.25}
        />
      </svg>

      {/* Label */}
      <span className={cn(sizeConf.fontSize, 'font-medium', config.textClass)}>
        {displayLabel}
      </span>
    </div>
  );
}

// ================================================================
// COMPACT DOT — For lists and cards (no label)
// ================================================================

export function AvailabilityDot({
  status,
  className,
}: {
  status: AvailabilityStatus;
  className?: string;
}) {
  const config = statusConfig[status];
  const isPulsing = status !== 'full';

  return (
    <span className={cn('relative inline-flex h-2.5 w-2.5', className)}>
      {isPulsing && (
        <motion.span
          className={cn('absolute inset-0 rounded-full', config.dotClass)}
          animate={{ opacity: [0.6, 0.15, 0.6], scale: [1, 1.8, 1] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full', config.dotClass)} />
    </span>
  );
}
