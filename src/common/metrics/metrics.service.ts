/**
 * ============================================================================
 * PROMETHEUS METRICS SERVICE — Observability Tizimi
 * ============================================================================
 *
 * 200K CCU monitoring uchun Prometheus metrikalar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  GAUGE: ws_active_connections        — Faol WebSocket ulanishlar│
 * │  GAUGE: ws_unique_users              — Noyob online foydalanuvchilar│
 * │  COUNTER: ws_messages_total          — Jami yuborilgan xabarlar │
 * │  HISTOGRAM: ws_message_duration_ms   — Xabar qayta ishlash vaqti│
 * │  COUNTER: moderation_checks_total    — AI moderatsiya tekshiruvlari│
 * │  GAUGE: circuit_breaker_state        — CB holati (0=CLOSED,1=OPEN)│
 * │  HISTOGRAM: db_query_duration_ms     — DB query vaqti          │
 * │  COUNTER: http_requests_total        — HTTP so'rovlar           │
 * │  HISTOGRAM: http_request_duration_ms — HTTP javob vaqti        │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Endpoint: GET /metrics (Prometheus scrape target)
 */

import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  collectDefaultMetrics,
  register,
  Counter,
  Histogram,
  Gauge,
  Registry,
} from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit {
  private readonly registry: Registry;

  // ================================================================
  // WEBSOCKET METRIKALAR
  // ================================================================

  /** Faol WebSocket ulanishlar soni */
  readonly wsActiveConnections: Gauge;

  /** Noyob online foydalanuvchilar */
  readonly wsUniqueUsers: Gauge;

  /** Jami yuborilgan WebSocket xabarlar */
  readonly wsMessagesTotal: Counter;

  /** WebSocket xabar qayta ishlash vaqti (ms) */
  readonly wsMessageDuration: Histogram;

  // ================================================================
  // AI MODERATSIYA METRIKALAR
  // ================================================================

  /** Moderatsiya tekshiruvlari (label: result=flagged|clean|skipped) */
  readonly moderationChecksTotal: Counter;

  /** Gemini API javob vaqti (ms) */
  readonly geminiLatency: Histogram;

  /** Circuit Breaker holati (0=CLOSED, 1=OPEN, 0.5=HALF_OPEN) */
  readonly circuitBreakerState: Gauge;

  // ================================================================
  // DATABASE METRIKALAR
  // ================================================================

  /** Database query vaqti (ms) — label: operation */
  readonly dbQueryDuration: Histogram;

  // ================================================================
  // HTTP METRIKALAR
  // ================================================================

  /** HTTP so'rovlar soni — label: method, route, status */
  readonly httpRequestsTotal: Counter;

  /** HTTP javob vaqti (ms) */
  readonly httpRequestDuration: Histogram;

  constructor() {
    this.registry = register;

    // WebSocket
    this.wsActiveConnections = new Gauge({
      name: 'ws_active_connections',
      help: 'Current number of active WebSocket connections',
      registers: [this.registry],
    });

    this.wsUniqueUsers = new Gauge({
      name: 'ws_unique_users',
      help: 'Current number of unique online users',
      registers: [this.registry],
    });

    this.wsMessagesTotal = new Counter({
      name: 'ws_messages_total',
      help: 'Total WebSocket messages processed',
      labelNames: ['event'] as const,
      registers: [this.registry],
    });

    this.wsMessageDuration = new Histogram({
      name: 'ws_message_duration_ms',
      help: 'WebSocket message processing duration in ms',
      labelNames: ['event'] as const,
      buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
      registers: [this.registry],
    });

    // Moderation
    this.moderationChecksTotal = new Counter({
      name: 'moderation_checks_total',
      help: 'Total moderation checks performed',
      labelNames: ['result'] as const,
      registers: [this.registry],
    });

    this.geminiLatency = new Histogram({
      name: 'gemini_api_latency_ms',
      help: 'Gemini API response latency in ms',
      labelNames: ['model', 'status'] as const,
      buckets: [50, 100, 200, 500, 1000, 2000, 5000],
      registers: [this.registry],
    });

    this.circuitBreakerState = new Gauge({
      name: 'circuit_breaker_state',
      help: 'Circuit breaker state: 0=CLOSED, 0.5=HALF_OPEN, 1=OPEN',
      registers: [this.registry],
    });

    // Database
    this.dbQueryDuration = new Histogram({
      name: 'db_query_duration_ms',
      help: 'Database query duration in ms',
      labelNames: ['operation'] as const,
      buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000],
      registers: [this.registry],
    });

    // HTTP
    this.httpRequestsTotal = new Counter({
      name: 'http_requests_total',
      help: 'Total HTTP requests',
      labelNames: ['method', 'route', 'status'] as const,
      registers: [this.registry],
    });

    this.httpRequestDuration = new Histogram({
      name: 'http_request_duration_ms',
      help: 'HTTP request duration in ms',
      labelNames: ['method', 'route'] as const,
      buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
      registers: [this.registry],
    });
  }

  onModuleInit(): void {
    // Node.js default metrikalar (event loop lag, heap, GC, etc.)
    collectDefaultMetrics({ register: this.registry });
  }

  /**
   * Prometheus formatida barcha metrikalarni olish.
   * GET /metrics endpoint uchun.
   */
  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  /**
   * Content-Type header uchun.
   */
  getContentType(): string {
    return this.registry.contentType;
  }
}
