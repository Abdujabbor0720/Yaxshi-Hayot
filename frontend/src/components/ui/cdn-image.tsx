/**
 * ================================================================
 * CDN IMAGE — Optimized Image with Bunny.net CDN
 * ================================================================
 *
 * Wraps next/image with:
 * - Auto WebP format via Bunny CDN query params
 * - Responsive sizes preset for TWA viewport
 * - Blur placeholder (inline SVG, zero CLS)
 * - Error fallback gradient
 * - Lazy loading by default
 * ================================================================
 */

'use client';

import { useState, useCallback } from 'react';
import Image, { type ImageProps } from 'next/image';
import { cdnImageUrl, BLUR_PLACEHOLDER, type CdnImageOptions } from '@/lib/api-client';
import { cn } from '@/lib/utils';

// ================================================================
// TYPES
// ================================================================

interface CdnImageProps extends Omit<ImageProps, 'src' | 'blurDataURL'> {
  /** Path on Bunny CDN (e.g., "stadiums/abc123.jpg") */
  path: string;
  /** CDN optimization options */
  cdn?: CdnImageOptions;
  /** Show blur placeholder */
  placeholder?: 'blur' | 'empty';
  /** Custom fallback on error */
  fallbackClassName?: string;
}

// ================================================================
// RESPONSIVE SIZES
// ================================================================

/** Default responsive sizes for TWA viewport (max ~430px) */
const TWA_SIZES = '(max-width: 430px) 100vw, 430px';

// ================================================================
// COMPONENT
// ================================================================

export function CdnImage({
  path,
  cdn,
  placeholder = 'blur',
  fallbackClassName,
  className,
  alt,
  sizes = TWA_SIZES,
  ...props
}: CdnImageProps) {
  const [hasError, setHasError] = useState(false);

  const handleError = useCallback(() => {
    setHasError(true);
  }, []);

  if (hasError) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-surface-elevated',
          fallbackClassName || className,
        )}
        role="img"
        aria-label={alt}
      >
        <svg
          className="h-8 w-8 text-foreground-muted opacity-30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      </div>
    );
  }

  const src = cdnImageUrl(path, cdn);

  return (
    <Image
      src={src}
      alt={alt}
      sizes={sizes}
      className={className}
      onError={handleError}
      loading="lazy"
      quality={cdn?.quality ?? 80}
      {...(placeholder === 'blur'
        ? { placeholder: 'blur' as const, blurDataURL: BLUR_PLACEHOLDER }
        : {})}
      {...props}
    />
  );
}

/**
 * Stadium card thumbnail — preset optimizations.
 * 80x80 crop, quality 75, WebP.
 */
export function StadiumThumbnail({
  path,
  alt,
  className,
  ...props
}: Omit<CdnImageProps, 'cdn' | 'width' | 'height'>) {
  return (
    <CdnImage
      path={path}
      alt={alt}
      width={80}
      height={80}
      cdn={{ width: 160, height: 160, quality: 75 }} // 2x for retina
      className={cn('rounded-[var(--radius-sm)] object-cover', className)}
      sizes="80px"
      {...props}
    />
  );
}

/**
 * Stadium hero image — full-width, high quality.
 */
export function StadiumHeroImage({
  path,
  alt,
  className,
  ...props
}: Omit<CdnImageProps, 'cdn' | 'fill'>) {
  return (
    <CdnImage
      path={path}
      alt={alt}
      fill
      cdn={{ width: 860, quality: 85 }} // Wide, high quality
      className={cn('object-cover', className)}
      sizes="100vw"
      priority // Hero images should load immediately
      {...props}
    />
  );
}
