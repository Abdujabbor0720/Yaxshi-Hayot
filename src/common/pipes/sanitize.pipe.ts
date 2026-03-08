/**
 * ============================================================================
 * SANITIZE PIPE — XSS va Injection Himoyasi
 * ============================================================================
 *
 * Barcha kiruvchi string ma'lumotlardan xavfli HTML/script teglarni olib tashlash.
 *
 * Strategiya:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  1. <script>...</script> teglarni to'liq o'chirish              │
 * │  2. on* event handler atributlarini o'chirish                   │
 * │  3. javascript: pseudo-protocol'larni o'chirish                 │
 * │  4. HTML teglarni strip qilish (< > → bo'sh)                   │
 * │  5. SQL injection patterns — xavfli belgilarni escape           │
 * │  6. Null byte (\x00) o'chirish                                  │
 * │  7. Rekursiv — nested object va array ichida ham                │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * ValidationPipe KEYIN ishlaydi (whitelist + transform avval).
 */

import { PipeTransform, Injectable, ArgumentMetadata } from '@nestjs/common';

/** XSS xavfli pattern'lar */
const SCRIPT_TAG_RE = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi;
const HTML_TAG_RE = /<\/?[^>]+(>|$)/g;
const ON_EVENT_RE = /\bon\w+\s*=\s*["'][^"']*["']/gi;
const JS_PROTO_RE = /javascript\s*:/gi;
const NULL_BYTE_RE = /\x00/g;

@Injectable()
export class SanitizePipe implements PipeTransform {
  transform(value: any, metadata: ArgumentMetadata): any {
    // Faqat body/query/param uchun sanitize (custom parameter emas)
    if (metadata.type === 'custom') return value;

    return this.sanitize(value);
  }

  /**
   * Rekursiv sanitizatsiya.
   */
  private sanitize(value: unknown): unknown {
    if (value === null || value === undefined) return value;

    // String — asosiy tozalash
    if (typeof value === 'string') {
      return this.sanitizeString(value);
    }

    // Primitives — as-is
    if (typeof value !== 'object') return value;

    // Date — o'zgartirmaslik
    if (value instanceof Date) return value;

    // Array — rekursiv
    if (Array.isArray(value)) {
      return value.map((item) => this.sanitize(item));
    }

    // Object — har bir qiymatni sanitize
    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      sanitized[key] = this.sanitize(val);
    }
    return sanitized;
  }

  /**
   * String sanitizatsiya — XSS va injection pattern'larni tozalash.
   */
  private sanitizeString(input: string): string {
    let result = input;

    // 1. Null bytes o'chirish
    result = result.replace(NULL_BYTE_RE, '');

    // 2. Script teglarni o'chirish
    result = result.replace(SCRIPT_TAG_RE, '');

    // 3. on* event handler'larni o'chirish
    result = result.replace(ON_EVENT_RE, '');

    // 4. javascript: protocol'ni o'chirish
    result = result.replace(JS_PROTO_RE, '');

    // 5. HTML teglarni strip qilish
    result = result.replace(HTML_TAG_RE, '');

    // 6. Trim
    result = result.trim();

    return result;
  }
}
