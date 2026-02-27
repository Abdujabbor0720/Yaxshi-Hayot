import { Logger } from '@nestjs/common';

/**
 * ===============================================================
 * CIRCUIT BREAKER PATTERN
 * ===============================================================
 * Tashqi xizmatlar (Redis, Elasticsearch va h.k.) bilan ishlashda
 * xatolik kaskadini oldini olish uchun avtomatik o'chirish mexanizmi.
 *
 * Holatlar:
 *   CLOSED  → Hammasi ishlaydi, so'rovlar o'tkaziladi
 *   OPEN    → Xatoliklar chegaradan oshdi, so'rovlar bloklanadi
 *   HALF_OPEN → Test rejimi, bitta so'rov o'tkaziladi
 *
 * Ishlash prinsipi:
 *   1. CLOSED: xatolik soni threshold'ga yetsa → OPEN'ga o'tadi
 *   2. OPEN: resetTimeout'dan keyin → HALF_OPEN'ga o'tadi
 *   3. HALF_OPEN: birinchi so'rov muvaffaqiyatli → CLOSED'ga qaytadi
 *                 birinchi so'rov xato → OPEN'ga qaytadi
 */

export enum CircuitState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN',
}

export interface CircuitBreakerOptions {
  /** Xatoliklar chegarasi — shu miqdorga yetganda OPEN'ga o'tadi */
  failureThreshold: number;
  /** OPEN holatdan HALF_OPEN'ga o'tish uchun kutish vaqti (ms) */
  resetTimeoutMs: number;
  /** Xatolik hisoblagichini tozalash oynasi (ms) */
  failureWindowMs: number;
  /** CircuitBreaker nomi (log uchun) */
  name: string;
}

const DEFAULT_OPTIONS: CircuitBreakerOptions = {
  failureThreshold: 5,
  resetTimeoutMs: 30_000,  // 30 soniya
  failureWindowMs: 60_000, // 1 daqiqa
  name: 'CircuitBreaker',
};

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private lastFailureTime = 0;
  private nextAttemptTime = 0;
  private readonly options: CircuitBreakerOptions;
  private readonly logger: Logger;

  constructor(options?: Partial<CircuitBreakerOptions>) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.logger = new Logger(`CircuitBreaker:${this.options.name}`);
  }

  /** Joriy holat */
  getState(): CircuitState {
    return this.state;
  }

  /** Circuit ochiqmi? (so'rovlar bloklansinmi?) */
  isOpen(): boolean {
    if (this.state === CircuitState.OPEN) {
      // Reset timeout o'tdimi?
      if (Date.now() >= this.nextAttemptTime) {
        this.transitionTo(CircuitState.HALF_OPEN);
        return false; // Bitta so'rov o'tkazamiz
      }
      return true;
    }
    return false;
  }

  /**
   * Himoyalangan funksiyani bajarish.
   * Circuit ochiq bo'lsa, fallback chaqiriladi.
   *
   * @param action — Asosiy funksiya (Redis, Elasticsearch va h.k.)
   * @param fallback — Zaxira funksiya (circuit ochiq bo'lganda)
   */
  async execute<T>(
    action: () => Promise<T>,
    fallback: () => Promise<T>,
  ): Promise<T> {
    if (this.isOpen()) {
      this.logger.warn(
        `⚡ Circuit OPEN — fallback ishlatilmoqda. Qayta urinish: ${new Date(this.nextAttemptTime).toISOString()}`,
      );
      return fallback();
    }

    try {
      const result = await action();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure(error);
      return fallback();
    }
  }

  /** Muvaffaqiyatli so'rov — xatolik hisoblagichini tozalash */
  private onSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      this.logger.log('✅ Circuit CLOSED — xizmat qayta ishlayapti');
    }
    this.failureCount = 0;
    this.transitionTo(CircuitState.CLOSED);
  }

  /** Xatolik — hisoblagichni oshirish va kerak bo'lsa circuit'ni ochish */
  private onFailure(error: unknown): void {
    const now = Date.now();

    // Xatolik oynasi tashqarisida bo'lsa, hisoblagichni tozalash
    if (now - this.lastFailureTime > this.options.failureWindowMs) {
      this.failureCount = 0;
    }

    this.failureCount++;
    this.lastFailureTime = now;

    const errMsg = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `⚠️ Xatolik (${this.failureCount}/${this.options.failureThreshold}): ${errMsg}`,
    );

    if (this.state === CircuitState.HALF_OPEN) {
      // HALF_OPEN'da birinchi xato — darhol OPEN'ga qaytarish
      this.transitionTo(CircuitState.OPEN);
    } else if (this.failureCount >= this.options.failureThreshold) {
      this.transitionTo(CircuitState.OPEN);
    }
  }

  /** Holatni o'zgartirish */
  private transitionTo(newState: CircuitState): void {
    if (this.state === newState) return;

    const oldState = this.state;
    this.state = newState;

    if (newState === CircuitState.OPEN) {
      this.nextAttemptTime = Date.now() + this.options.resetTimeoutMs;
      this.logger.error(
        `🔴 ${oldState} → OPEN. Xizmat ${this.options.resetTimeoutMs}ms davomida bloklanadi.`,
      );
    } else if (newState === CircuitState.HALF_OPEN) {
      this.logger.log(`🟡 ${oldState} → HALF_OPEN. Test so'rovi yuboriladi.`);
    } else {
      this.logger.log(`🟢 ${oldState} → CLOSED.`);
    }
  }
}
