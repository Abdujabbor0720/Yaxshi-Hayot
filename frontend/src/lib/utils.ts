/**
 * ================================================================
 * CN — Tailwind Class Merge Utility
 * ================================================================
 * 
 * Combines clsx (conditional classes) with tailwind-merge
 * (deduplicates conflicting Tailwind classes).
 * 
 * Usage: cn('px-4 py-2', isActive && 'bg-primary', className)
 * ================================================================
 */

import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
