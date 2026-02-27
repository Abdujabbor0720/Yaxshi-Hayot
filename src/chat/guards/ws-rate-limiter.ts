/**
 * ============================================================================
 * SLIDING WINDOW RATE LIMITER — DDoS himoyasi (WebSocket uchun)
 * ============================================================================
 *
 * Nima uchun kerak:
 * - HTTP @nestjs/throttler WebSocket'larda ishlamaydi
 * - Bitta client juda ko'p xabar yubora olmasligi kerak
 * - DDoS hujumlarining oldini olish
 *
 * Algoritm: Sliding Window Counter
 * - Fixed window'dan aniqroq (chegarada spike'larni oldini oladi)
 * - Token Bucket'dan oddiyroq (CPU overhead kam)
 * - Har bir client uchun O(1) xotira (faqat 2 ta son saqlanadi)
 *
 * Misol (limit=30, windowMs=60000):
 * - t=0s:   client xabar yuboradi → count=1  → ✅ ruxsat
 * - t=30s:  client 29 ta xabar → count=30    → ✅ ruxsat
 * - t=31s:  client xabar yuboradi → count=31 → ❌ bloklash
 * - t=61s:  window yangilanadi → count=1     → ✅ ruxsat
 *
 * Xotira: har bir client uchun ~50 bayt (2 number + 1 Map entry)
 * 200K client = ~10MB RAM — juda samarali
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

/** Bitta client'ning rate limit holati */
interface RateLimitEntry {
  /** Joriy window'dagi so'rovlar soni */
  count: number;
  /** Window boshlanish vaqti (ms) */
  windowStart: number;
  /** Oldingi window'dagi so'rovlar soni (sliding uchun) */
  prevCount: number;
  /** Oldingi window boshlanish vaqti */
  prevWindowStart: number;
}

/** Rate limit tekshiruv natijasi */
export interface RateLimitResult {
  /** Ruxsat berildi yoki yo'q */
  allowed: boolean;
  /** Qolgan so'rovlar soni */
  remaining: number;
  /** Qayta urinish vaqti (ms, faqat bloklanganda) */
  retryAfterMs: number;
}

@Injectable()
export class WsRateLimiter implements OnModuleDestroy {
  private readonly logger = new Logger(WsRateLimiter.name);

  /**
   * Client rate limit holatlari.
   * Map<clientId, RateLimitEntry> — O(1) lookup
   */
  private readonly limits = new Map<string, RateLimitEntry>();

  /** Window davomiyligi (ms) — default: 60 soniya */
  private readonly windowMs: number;

  /** Window ichidagi maksimal so'rovlar — default: 30 */
  private readonly maxRequests: number;

  /** Tozalash intervali — eskirgan yozuvlarni o'chirish */
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    // Konfiguratsiya — kerak bo'lsa .env dan oling
    this.windowMs = 60_000;   // 1 daqiqa
    this.maxRequests = 30;    // 1 daqiqada 30 xabar

    // Har 5 daqiqada eskirgan yozuvlarni tozalash (memory leak oldini olish)
    this.cleanupInterval = setInterval(() => this.cleanup(), 5 * 60_000);
  }

  /**
   * So'rov ruxsat etiladimi tekshirish — Sliding Window Counter.
   *
   * Vaqt murakkabligi: O(1)
   * Xotira: O(1) per client
   *
   * Sliding Window formulasi:
   * effectiveCount = prevCount * overlapRatio + currentCount
   *
   * Bu fixed window'dan yaxshi, chunki:
   * - Fixed: window chegarasida 2x spike mumkin (59.9s + 60.1s)
   * - Sliding: overlap hisobga olinadi, spike oldini oladi
   *
   * @param clientId - foydalanuvchi UUID yoki IP
   */
  check(clientId: string): RateLimitResult {
    const now = Date.now();
    let entry = this.limits.get(clientId);

    if (!entry) {
      // Yangi client — birinchi so'rov
      entry = {
        count: 1,
        windowStart: now,
        prevCount: 0,
        prevWindowStart: 0,
      };
      this.limits.set(clientId, entry);
      return { allowed: true, remaining: this.maxRequests - 1, retryAfterMs: 0 };
    }

    // Window tugagan bo'lsa, yangilash
    if (now - entry.windowStart >= this.windowMs) {
      entry.prevCount = entry.count;
      entry.prevWindowStart = entry.windowStart;
      entry.count = 0;
      entry.windowStart = now;
    }

    // Sliding window hisoblash
    const elapsed = now - entry.windowStart;
    const overlapRatio = Math.max(0, 1 - elapsed / this.windowMs);
    const effectiveCount = entry.prevCount * overlapRatio + entry.count;

    if (effectiveCount >= this.maxRequests) {
      // Bloklangan — qayta urinish vaqtini hisoblash
      const retryAfterMs = this.windowMs - elapsed;
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    // Ruxsat — counter oshirish
    entry.count++;
    const remaining = Math.max(
      0,
      Math.floor(this.maxRequests - effectiveCount - 1),
    );

    return { allowed: true, remaining, retryAfterMs: 0 };
  }

  /**
   * Client'ni rate limit'dan tozalash.
   * Disconnect bo'lganda chaqiriladi.
   */
  reset(clientId: string): void {
    this.limits.delete(clientId);
  }

  /**
   * Eskirgan yozuvlarni tozalash — memory leak oldini olish.
   * 2x window vaqtidan eski yozuvlar o'chiriladi.
   */
  private cleanup(): void {
    const now = Date.now();
    const threshold = this.windowMs * 2;
    let cleaned = 0;

    for (const [clientId, entry] of this.limits) {
      if (now - entry.windowStart > threshold) {
        this.limits.delete(clientId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger.debug(`🧹 Rate limiter: ${cleaned} ta eskirgan yozuv tozalandi`);
    }
  }

  /**
   * Resurslarni tozalash — graceful shutdown uchun.
   */
  onModuleDestroy(): void {
    this.destroy();
  }

  /**
   * Resurslarni tozalash — graceful shutdown uchun.
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.limits.clear();
  }

  /**
   * Statistika — monitoring uchun.
   */
  getStats(): { trackedClients: number } {
    return { trackedClients: this.limits.size };
  }
}
