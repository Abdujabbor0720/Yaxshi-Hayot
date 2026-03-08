/**
 * ============================================================================
 * MULTI-STAGE CIRCUIT BREAKER — Gemini API Adaptive Protection
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │             MULTI-STAGE CIRCUIT BREAKER                        │
 * │                                                                │
 * │  5 ta holat — 3 ta klassik + 2 ta yangi:                     │
 * │                                                                │
 * │  ┌──────────┐ latency>500ms ┌───────────┐                    │
 * │  │  CLOSED  │──────────────→│LOCAL_ONLY │ (30s)              │
 * │  │ (normal) │               │ (fast-sw) │                     │
 * │  └──────────┘               └───────────┘                     │
 * │       │                          │                             │
 * │       │ failures>=5              │ 30s o'tdi                  │
 * │       ↓                          ↓                             │
 * │  ┌──────────┐              ┌──────────┐                       │
 * │  │   OPEN   │              │HALF-OPEN │                       │
 * │  │ (block)  │──60s───────→ │ (test)   │                       │
 * │  └──────────┘              └──────────┘                       │
 * │       ↑                          │                             │
 * │       │ test fail                │ test success               │
 * │       └──────────────────────────│                             │
 * │                                  ↓                             │
 * │                            ┌──────────┐                       │
 * │                            │ DEGRADED │                       │
 * │                            │(throttle)│                       │
 * │                            └──────────┘                       │
 * │                                  │ 3 success                  │
 * │                                  ↓                             │
 * │                            ┌──────────┐                       │
 * │                            │  CLOSED  │                       │
 * │                            │ (normal) │                       │
 * │                            └──────────┘                       │
 * │                                                                │
 * │  LOCAL_ONLY: Gemini API latency>500ms → 30s mahalliy filtr    │
 * │  DEGRADED: API tiklandi lekin hali to'liq ishonchli emas     │
 * │                                                                │
 * │  Sliding window latency tracking:                              │
 * │  - Oxirgi 100 ta so'rov latency'si saqlanadi                 │
 * │  - p50, p95, p99 hisob-kitob                                 │
 * │  - p95 > 500ms → LOCAL_ONLY ga tez o'tish (30s)              │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger } from '@nestjs/common';
import { MetricsService } from '../../common/metrics/metrics.service.js';

/** Multi-Stage Circuit Breaker holatlari */
export enum CircuitState {
  /** Normal ishlash — barcha so'rovlar o'tadi */
  CLOSED = 'CLOSED',
  /** API pastga tushgan — so'rovlar bloklangan */
  OPEN = 'OPEN',
  /** Test rejimi — bitta so'rov o'tkaziladi */
  HALF_OPEN = 'HALF_OPEN',
  /** Latency yuqori — faqat mahalliy filtr (30s) */
  LOCAL_ONLY = 'LOCAL_ONLY',
  /** API tiklangan lekin throttled — har 3-chi so'rov o'tadi */
  DEGRADED = 'DEGRADED',
}

/** Circuit Breaker kengaytirilgan statistikasi */
export interface CircuitBreakerStats {
  state: CircuitState;
  failures: number;
  successes: number;
  lastFailureTime: Date | null;
  lastSuccessTime: Date | null;
  totalRequests: number;
  totalFailures: number;
  totalCircuitOpens: number;
  totalLocalOnlySwitches: number;
  /** Latency percentiles (ms) */
  latencyP50: number;
  latencyP95: number;
  latencyP99: number;
  /** LOCAL_ONLY holatdan chiqish vaqti */
  localOnlyExpiresAt: Date | null;
  /** DEGRADED holatdagi muvaffaqiyatlar */
  degradedSuccesses: number;
}

@Injectable()
export class CircuitBreakerService {
  private readonly logger = new Logger(CircuitBreakerService.name);

  constructor(private readonly metrics: MetricsService) {}

  // ================================================================
  // SOZLAMALAR
  // ================================================================

  /** Ketma-ket xatoliklar → OPEN */
  private readonly FAILURE_THRESHOLD = 5;

  /** OPEN → HALF_OPEN kutish (ms) */
  private readonly RESET_TIMEOUT_MS = 60_000;

  /** HALF_OPEN → CLOSED uchun kerak bo'lgan muvaffaqiyatlar */
  private readonly SUCCESS_THRESHOLD = 2;

  /** Sliding window hajmi (ms) */
  private readonly WINDOW_SIZE_MS = 120_000;

  /** LOCAL_ONLY davomiyligi (ms) — 30 sekund */
  private readonly LOCAL_ONLY_DURATION_MS = 30_000;

  /** Latency threshold (ms) — p95 > bu → LOCAL_ONLY */
  private readonly LATENCY_THRESHOLD_MS = 500;

  /** Latency sliding window hajmi — oxirgi N ta so'rov */
  private readonly LATENCY_WINDOW_SIZE = 100;

  /** DEGRADED → CLOSED uchun kerak bo'lgan ketma-ket muvaffaqiyatlar */
  private readonly DEGRADED_SUCCESS_THRESHOLD = 3;

  /** DEGRADED holatda har nechta so'rovdan bittasini o'tkazish */
  private readonly DEGRADED_PASS_RATE = 3; // har 3-chisi

  // ================================================================
  // HOLAT
  // ================================================================

  private state: CircuitState = CircuitState.CLOSED;
  private failures = 0;
  private successes = 0;
  private lastFailureTime: Date | null = null;
  private lastSuccessTime: Date | null = null;
  private openedAt: number | null = null;

  /** LOCAL_ONLY holatga o'tgan vaqt */
  private localOnlyStartedAt: number | null = null;

  /** DEGRADED holatdagi ketma-ket muvaffaqiyatlar */
  private degradedSuccesses = 0;

  /** DEGRADED holatdagi so'rov hisoblagich (pass rate uchun) */
  private degradedRequestCount = 0;

  // Statistika
  private totalRequests = 0;
  private totalFailures = 0;
  private totalCircuitOpens = 0;
  private totalLocalOnlySwitches = 0;

  // Sliding window — xatolik vaqtlari
  private failureTimestamps: number[] = [];

  // ================================================================
  // LATENCY TRACKING — Sliding window
  // ================================================================

  /** Oxirgi N ta so'rov latency'si (ms) */
  private latencyWindow: number[] = [];

  /** Cached percentiles — har bir so'rovda qayta hisoblash emas */
  private cachedP50 = 0;
  private cachedP95 = 0;
  private cachedP99 = 0;
  private latencyRecalcCounter = 0;
  private readonly LATENCY_RECALC_INTERVAL = 10; // har 10 ta so'rovda

  // ================================================================
  // ASOSIY METODLAR
  // ================================================================

  /**
   * So'rov yuborishga ruxsat bormi?
   *
   * CLOSED → true (normal)
   * OPEN → false (bloklangan) yoki HALF_OPEN ga o'tish
   * HALF_OPEN → true (test so'rov)
   * LOCAL_ONLY → false (30s kutish) yoki HALF_OPEN ga o'tish
   * DEGRADED → har 3-chi true
   */
  canExecute(): boolean {
    this.totalRequests++;

    switch (this.state) {
      case CircuitState.CLOSED:
        return true;

      case CircuitState.OPEN: {
        const elapsed = Date.now() - (this.openedAt ?? 0);
        if (elapsed >= this.RESET_TIMEOUT_MS) {
          this.transitionTo(CircuitState.HALF_OPEN);
          return true;
        }
        return false;
      }

      case CircuitState.HALF_OPEN:
        return true;

      case CircuitState.LOCAL_ONLY: {
        const elapsed = Date.now() - (this.localOnlyStartedAt ?? 0);
        if (elapsed >= this.LOCAL_ONLY_DURATION_MS) {
          // 30s o'tdi — HALF_OPEN ga o'tish (test)
          this.transitionTo(CircuitState.HALF_OPEN);
          return true;
        }
        return false; // Hali LOCAL_ONLY — Gemini chaqirilmaydi
      }

      case CircuitState.DEGRADED: {
        this.degradedRequestCount++;
        // Har 3-chi so'rov o'tkaziladi
        return this.degradedRequestCount % this.DEGRADED_PASS_RATE === 0;
      }

      default:
        return true;
    }
  }

  /**
   * Muvaffaqiyatli so'rov — latency bilan.
   * @param latencyMs — API so'rov davomiyligi (ms)
   */
  recordSuccess(latencyMs?: number): void {
    this.lastSuccessTime = new Date();

    // Latency tracking
    if (latencyMs !== undefined) {
      this.recordLatency(latencyMs);

      // CLOSED holatda latency check
      if (this.state === CircuitState.CLOSED) {
        this.checkLatencyThreshold();
      }
    }

    switch (this.state) {
      case CircuitState.HALF_OPEN:
        this.successes++;
        if (this.successes >= this.SUCCESS_THRESHOLD) {
          // To'liq tiklanish emas — DEGRADED ga o'tish
          this.transitionTo(CircuitState.DEGRADED);
        }
        break;

      case CircuitState.CLOSED:
        this.failures = 0;
        break;

      case CircuitState.DEGRADED:
        this.degradedSuccesses++;
        if (this.degradedSuccesses >= this.DEGRADED_SUCCESS_THRESHOLD) {
          // To'liq tiklanish
          this.transitionTo(CircuitState.CLOSED);
        }
        break;
    }
  }

  /**
   * Xatolik qayd qilish.
   */
  recordFailure(): void {
    this.totalFailures++;
    this.lastFailureTime = new Date();

    const now = Date.now();
    this.failureTimestamps.push(now);

    // Sliding window cleanup
    this.failureTimestamps = this.failureTimestamps.filter(
      (ts) => now - ts < this.WINDOW_SIZE_MS,
    );

    switch (this.state) {
      case CircuitState.CLOSED:
        this.failures++;
        if (this.failures >= this.FAILURE_THRESHOLD) {
          this.transitionTo(CircuitState.OPEN);
        }
        break;

      case CircuitState.HALF_OPEN:
        // Test xatolik — qaytadan OPEN
        this.transitionTo(CircuitState.OPEN);
        break;

      case CircuitState.DEGRADED:
        // DEGRADED da xatolik — OPEN ga qaytarish
        this.degradedSuccesses = 0;
        this.transitionTo(CircuitState.OPEN);
        break;
    }
  }

  // ================================================================
  // LATENCY TRACKING
  // ================================================================

  private recordLatency(latencyMs: number): void {
    this.latencyWindow.push(latencyMs);

    // Window hajmini cheklash
    if (this.latencyWindow.length > this.LATENCY_WINDOW_SIZE) {
      this.latencyWindow.shift();
    }

    // Percentile'larni periodic qayta hisoblash
    this.latencyRecalcCounter++;
    if (this.latencyRecalcCounter >= this.LATENCY_RECALC_INTERVAL) {
      this.recalculatePercentiles();
      this.latencyRecalcCounter = 0;
    }
  }

  private recalculatePercentiles(): void {
    if (this.latencyWindow.length < 5) return; // Kam ma'lumot

    const sorted = [...this.latencyWindow].sort((a, b) => a - b);
    const len = sorted.length;

    this.cachedP50 = sorted[Math.floor(len * 0.5)] ?? 0;
    this.cachedP95 = sorted[Math.floor(len * 0.95)] ?? 0;
    this.cachedP99 = sorted[Math.floor(len * 0.99)] ?? 0;
  }

  /**
   * CLOSED holatda latency check — p95 > 500ms → LOCAL_ONLY
   */
  private checkLatencyThreshold(): void {
    if (this.latencyWindow.length < 10) return; // Yetarli ma'lumot yo'q

    // Lazy recalc — agar periodic recalc o'tmagan bo'lsa
    if (this.cachedP95 === 0) {
      this.recalculatePercentiles();
    }

    if (this.cachedP95 > this.LATENCY_THRESHOLD_MS) {
      this.logger.warn(
        `⚡ Latency p95=${this.cachedP95.toFixed(0)}ms > ${this.LATENCY_THRESHOLD_MS}ms threshold. ` +
          `LOCAL_ONLY rejimga o'tilmoqda (${this.LOCAL_ONLY_DURATION_MS / 1000}s)...`,
      );
      this.transitionTo(CircuitState.LOCAL_ONLY);
    }
  }

  // ================================================================
  // HOLAT OLISH
  // ================================================================

  getStats(): CircuitBreakerStats {
    // Auto-check — timeout o'tgan bo'lsa state o'zgartirish
    this.autoCheckTimeouts();

    return {
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      lastFailureTime: this.lastFailureTime,
      lastSuccessTime: this.lastSuccessTime,
      totalRequests: this.totalRequests,
      totalFailures: this.totalFailures,
      totalCircuitOpens: this.totalCircuitOpens,
      totalLocalOnlySwitches: this.totalLocalOnlySwitches,
      latencyP50: this.cachedP50,
      latencyP95: this.cachedP95,
      latencyP99: this.cachedP99,
      localOnlyExpiresAt: this.localOnlyStartedAt
        ? new Date(this.localOnlyStartedAt + this.LOCAL_ONLY_DURATION_MS)
        : null,
      degradedSuccesses: this.degradedSuccesses,
    };
  }

  getState(): CircuitState {
    this.autoCheckTimeouts();
    return this.state;
  }

  /** Manual reset — admin tomonidan */
  reset(): void {
    this.logger.log('🔄 Circuit Breaker manual reset');
    this.transitionTo(CircuitState.CLOSED);
    // Latency window'ni ham tozalash
    this.latencyWindow = [];
    this.cachedP50 = 0;
    this.cachedP95 = 0;
    this.cachedP99 = 0;
  }

  // ================================================================
  // AUTO-CHECK TIMEOUTS
  // ================================================================

  private autoCheckTimeouts(): void {
    if (this.state === CircuitState.OPEN) {
      const elapsed = Date.now() - (this.openedAt ?? 0);
      if (elapsed >= this.RESET_TIMEOUT_MS) {
        this.transitionTo(CircuitState.HALF_OPEN);
      }
    } else if (this.state === CircuitState.LOCAL_ONLY) {
      const elapsed = Date.now() - (this.localOnlyStartedAt ?? 0);
      if (elapsed >= this.LOCAL_ONLY_DURATION_MS) {
        this.transitionTo(CircuitState.HALF_OPEN);
      }
    }
  }

  // ================================================================
  // HOLAT O'TKAZISH
  // ================================================================

  private transitionTo(newState: CircuitState): void {
    const oldState = this.state;
    this.state = newState;

    // Prometheus metric: 0=CLOSED, 0.25=DEGRADED, 0.5=HALF_OPEN, 0.75=LOCAL_ONLY, 1=OPEN
    const stateValue =
      newState === CircuitState.OPEN
        ? 1
        : newState === CircuitState.LOCAL_ONLY
          ? 0.75
          : newState === CircuitState.HALF_OPEN
            ? 0.5
            : newState === CircuitState.DEGRADED
              ? 0.25
              : 0;
    this.metrics.circuitBreakerState.set(stateValue);

    switch (newState) {
      case CircuitState.OPEN:
        this.openedAt = Date.now();
        this.successes = 0;
        this.totalCircuitOpens++;
        this.logger.warn(
          `🔴 Circuit OPEN: Gemini API pastga tushdi. ` +
            `Xatoliklar: ${this.failures}/${this.FAILURE_THRESHOLD}. ` +
            `${this.RESET_TIMEOUT_MS / 1000}s dan keyin test.`,
        );
        break;

      case CircuitState.LOCAL_ONLY:
        this.localOnlyStartedAt = Date.now();
        this.totalLocalOnlySwitches++;
        this.logger.warn(
          `🟠 Circuit LOCAL_ONLY: API latency yuqori (p95=${this.cachedP95.toFixed(0)}ms). ` +
            `${this.LOCAL_ONLY_DURATION_MS / 1000}s mahalliy filtr bilan ishlaydi.`,
        );
        break;

      case CircuitState.HALF_OPEN:
        this.successes = 0;
        this.logger.log(`🟡 Circuit HALF_OPEN: Gemini API test qilinmoqda...`);
        break;

      case CircuitState.DEGRADED:
        this.degradedSuccesses = 0;
        this.degradedRequestCount = 0;
        this.logger.log(
          `🟡 Circuit DEGRADED: API tiklangan, throttled rejim ` +
            `(har ${this.DEGRADED_PASS_RATE}-chi so'rov). ` +
            `${this.DEGRADED_SUCCESS_THRESHOLD} muvaffaqiyat kerak.`,
        );
        break;

      case CircuitState.CLOSED:
        this.failures = 0;
        this.successes = 0;
        this.openedAt = null;
        this.localOnlyStartedAt = null;
        this.failureTimestamps = [];
        this.degradedSuccesses = 0;
        this.degradedRequestCount = 0;
        if (oldState !== CircuitState.CLOSED) {
          this.logger.log(
            `🟢 Circuit CLOSED: Gemini API to'liq tiklandi. Normal rejim.`,
          );
        }
        break;
    }
  }
}
