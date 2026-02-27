/**
 * ============================================================================
 * MODERATION MODULE — AI Moderatsiya Tizimi (Dual-Queue)
 * ============================================================================
 *
 * Komponentlar:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  ModerationController — Admin REST API (approve/edit/reject)   │
 * │  ModerationService — Biznes mantiq + BullMQ navbat             │
 * │  GeminiModerationService — Google AI tahlil + BatchAccumulator │
 * │  KeywordFilterService — 4-stage local pre-screening (99%)      │
 * │  CircuitBreakerService — Multi-stage (5 holat) API himoya      │
 * │                                                                │
 * │  Processors (BullMQ):                                          │
 * │  ModerationProcessor — Tier 1 (flash, concurrency:5)          │
 * │  DeepAuditProcessor — Tier 2 (pro, concurrency:2)             │
 * │                                                                │
 * │  Entity: ModerationLog — PostgreSQL jadvali                    │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Tashqi bog'lanishlar:
 * - ChatModule → ConnectionManager (admin WebSocket xabarnoma)
 * - BullMQ → Redis (2 ta navbat: chat-moderation + deep-audit)
 * - Gemini API → Google Cloud (AI tahlil)
 */

import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ModerationController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';
import { GeminiModerationService } from './services/gemini-moderation.service.js';
import {
  ModerationProcessor,
  DeepAuditProcessor,
  MODERATION_QUEUE_NAME,
  DEEP_AUDIT_QUEUE_NAME,
} from './services/moderation.processor.js';
import { KeywordFilterService } from './services/keyword-filter.service.js';
import { CircuitBreakerService } from './services/circuit-breaker.service.js';
import { ModerationLog } from './entities/moderation-log.entity.js';
import { User } from '../users/entities/user.entity.js';
import { ChatModule } from '../chat/chat.module.js';
import { StatsModule } from '../stats/stats.module.js';

@Module({
  imports: [
    // Entity'lar
    TypeOrmModule.forFeature([ModerationLog, User]),

    // ================================================================
    // QUEUE 1: chat-moderation (Tier 1 — flash model)
    // ================================================================
    BullModule.registerQueue({
      name: MODERATION_QUEUE_NAME,
      defaultJobOptions: {
        removeOnComplete: { age: 86_400, count: 10_000 },
        removeOnFail: { age: 7 * 86_400 },
      },
    }),

    // ================================================================
    // QUEUE 2: deep-audit (Tier 2 — pro model, admin audit)
    // ================================================================
    BullModule.registerQueue({
      name: DEEP_AUDIT_QUEUE_NAME,
      defaultJobOptions: {
        removeOnComplete: { age: 7 * 86_400, count: 1_000 },
        removeOnFail: { age: 14 * 86_400 },
        attempts: 2,
        backoff: { type: 'exponential', delay: 5_000 },
      },
    }),

    // ChatModule — ConnectionManager'dan foydalanish uchun (forwardRef — circular)
    forwardRef(() => ChatModule),

    // Stats moduli — forwardRef (Stats → Chat → Moderation → Stats circular)
    forwardRef(() => StatsModule),
  ],
  controllers: [ModerationController],
  providers: [
    ModerationService,
    GeminiModerationService,
    ModerationProcessor,
    DeepAuditProcessor,
    KeywordFilterService,
    CircuitBreakerService,
  ],
  exports: [ModerationService, GeminiModerationService],
})
export class ModerationModule {}
