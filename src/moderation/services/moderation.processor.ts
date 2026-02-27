/**
 * ============================================================================
 * MODERATION PROCESSORS — Dual-Queue BullMQ Workers
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │              DUAL-QUEUE MODERATION PIPELINE                    │
 * │                                                                │
 * │  QUEUE 1: chat-moderation (Tier 1 — gemini-2.0-flash)        │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  Concurrency: 5 (parallel workers)                        │ │
 * │  │  Source: ChatGateway → KeywordFilter → SUSPICIOUS          │ │
 * │  │  Model: gemini-2.0-flash (tez, arzon)                     │ │
 * │  │  BatchAccumulator: 10 xabar = 1 API so'rov               │ │
 * │  │  Non-blocking: Main event loop ERKIN                      │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  QUEUE 2: deep-audit (Tier 2 — gemini-1.5-pro)              │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  Concurrency: 2 (API limit himoyasi)                      │ │
 * │  │  Source: Admin dashboard → Deep audit so'rovi              │ │
 * │  │  Model: gemini-1.5-pro (chuqur, batafsil)                │ │
 * │  │  Non-blocking: Admin so'rovi async qaytadi                │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Har ikkala queue Redis-backed — server restart safe          │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import type { Job } from 'bullmq';
import { GeminiModerationService } from './gemini-moderation.service.js';
import { ModerationLog, ViolationCategory, ModerationStatus } from '../entities/moderation-log.entity.js';
import { ConnectionManager } from '../../chat/services/connection-manager.service.js';
import { User, UserRole } from '../../users/entities/user.entity.js';
import { StatsService } from '../../stats/stats.service.js';

// ================================================================
// QUEUE NAMES & JOB DATA
// ================================================================

/** Tier 1 queue nomi — Standard Chat Moderation */
export const MODERATION_QUEUE_NAME = 'chat-moderation';

/** Tier 2 queue nomi — Admin Deep Audit */
export const DEEP_AUDIT_QUEUE_NAME = 'deep-audit';

/** Tier 1: BullMQ job ma'lumotlari */
export interface ModerationJobData {
  messageId: string;
  roomId: string;
  senderId: string;
  text: string;
}

/** Tier 2: Deep Audit job ma'lumotlari */
export interface DeepAuditJobData {
  moderationId: string;
  text: string;
  context?: string;
  requestedBy: string; // admin userId
}

// ================================================================
// TIER 1 PROCESSOR — Chat Moderation (gemini-2.0-flash)
// ================================================================

@Processor(MODERATION_QUEUE_NAME, {
  /**
   * Worker sozlamalari:
   * - concurrency: 5 — bir vaqtda 5 ta xabar moderatsiya
   *   BatchAccumulator bilan 5 worker × 10 batch = 50 msg/flush
   * - Non-blocking: Asosiy event loop erkin
   */
  concurrency: 5,
})
export class ModerationProcessor extends WorkerHost {
  private readonly logger = new Logger(ModerationProcessor.name);

  constructor(
    private readonly geminiService: GeminiModerationService,
    @InjectRepository(ModerationLog)
    private readonly moderationLogRepository: Repository<ModerationLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly connectionManager: ConnectionManager,
    private readonly statsService: StatsService,
  ) {
    super();
  }

  /**
   * Har bir BullMQ job'ni ishlov berish.
   * BatchAccumulator orqali 10 xabar bitta API so'rovda yuboriladi.
   */
  async process(job: Job<ModerationJobData>): Promise<void> {
    const { messageId, roomId, senderId, text } = job.data;

    this.logger.debug(
      `🔍 Tier1: msg=${messageId.slice(0, 8)}... ` +
      `text="${text.slice(0, 50)}${text.length > 50 ? '...' : ''}"`,
    );

    try {
      // Gemini AI — moderateMessage ichida BatchAccumulator ishlaydi
      const result = await this.geminiService.moderateMessage(text);

      if (!result.flagged) {
        this.logger.debug(`✅ Toza: msg=${messageId.slice(0, 8)}...`);
        this.statsService.incrAiCheck().catch(() => {});
        return;
      }

      // ⚠️ FLAGGED — ModerationLog yaratish
      this.logger.warn(
        `🚩 FLAG: msg=${messageId.slice(0, 8)}... ` +
        `category=${result.category} confidence=${result.confidence} ` +
        `reason="${result.reason.slice(0, 80)}"`,
      );

      const moderationLog = this.moderationLogRepository.create({
        messageId,
        roomId,
        senderId,
        originalText: text,
        category: this.mapCategory(result.category),
        confidenceScore: result.confidence,
        aiReason: result.reason,
        aiSuggestedWarning: result.suggestedWarning,
        status: ModerationStatus.PENDING,
      });

      const savedLog = await this.moderationLogRepository.save(moderationLog);

      if (!savedLog?.id) {
        this.logger.error(`❌ ModerationLog saqlanmadi: msg=${messageId.slice(0, 8)}...`);
        return;
      }

      this.statsService.incrTodayFlagged().catch(() => {});

      await this.notifyAdmins(savedLog);
    } catch (error: any) {
      this.logger.error(
        `❌ Tier1 xatolik: msg=${messageId.slice(0, 8)}... ${error.message}`,
      );
      throw error;
    }
  }

  private async notifyAdmins(log: ModerationLog): Promise<void> {
    const admins = await this.userRepository.find({
      where: {
        role: In([UserRole.ADMIN, UserRole.SUPERADMIN]),
        isActive: true,
      },
      select: ['id'],
    });

    const notificationData = {
      type: 'moderation_alert',
      moderationId: log.id,
      messageId: log.messageId,
      roomId: log.roomId,
      senderId: log.senderId,
      originalText: log.originalText,
      category: log.category,
      confidenceScore: log.confidenceScore,
      aiReason: log.aiReason,
      aiSuggestedWarning: log.aiSuggestedWarning,
      createdAt: log.createdAt?.toISOString() ?? new Date().toISOString(),
    };

    let notified = 0;
    for (const admin of admins) {
      if (this.connectionManager.isOnline(admin.id)) {
        this.connectionManager.sendToUser(admin.id, 'moderation_alert', notificationData);
        notified++;
      }
    }

    this.logger.log(
      `📢 Admin xabarnoma: ${notified}/${admins.length} | ` +
      `moderationId=${log.id.slice(0, 8)}...`,
    );
  }

  private mapCategory(aiCategory: string): ViolationCategory {
    const map: Record<string, ViolationCategory> = {
      insult: ViolationCategory.INSULT,
      profanity: ViolationCategory.PROFANITY,
      threat: ViolationCategory.THREAT,
      hate_speech: ViolationCategory.HATE_SPEECH,
      spam: ViolationCategory.SPAM,
      security: ViolationCategory.SECURITY,
      other: ViolationCategory.OTHER,
    };
    return map[aiCategory] || ViolationCategory.OTHER;
  }
}

// ================================================================
// TIER 2 PROCESSOR — Deep Audit (gemini-1.5-pro)
// ================================================================

@Processor(DEEP_AUDIT_QUEUE_NAME, {
  /**
   * Tier 2 Worker:
   * - concurrency: 2 — faqat 2 ta parallel deep audit
   *   (gemini-1.5-pro qimmat, admin faqat kerak bo'lganda chaqiradi)
   * - Non-blocking: Admin so'rov yuboradi → background da ishlanadi
   */
  concurrency: 2,
})
export class DeepAuditProcessor extends WorkerHost {
  private readonly logger = new Logger(DeepAuditProcessor.name);

  constructor(
    private readonly geminiService: GeminiModerationService,
    @InjectRepository(ModerationLog)
    private readonly moderationLogRepository: Repository<ModerationLog>,
    private readonly connectionManager: ConnectionManager,
  ) {
    super();
  }

  /**
   * Deep Audit job'ni ishlov berish.
   * Natija: ModerationLog yangilanadi + Admin'ga natija yuboriladi.
   */
  async process(job: Job<DeepAuditJobData>): Promise<void> {
    const { moderationId, text, context, requestedBy } = job.data;

    this.logger.log(
      `🔬 Tier2 Deep Audit: moderation=${moderationId.slice(0, 8)}... ` +
      `requestedBy=${requestedBy.slice(0, 8)}...`,
    );

    try {
      const auditResult = await this.geminiService.deepAudit(text, context);

      // Admin'ga natijani WebSocket orqali yuborish
      if (this.connectionManager.isOnline(requestedBy)) {
        this.connectionManager.sendToUser(requestedBy, 'deep_audit_result', {
          type: 'deep_audit_result',
          moderationId,
          audit: auditResult,
        });
      }

      this.logger.log(
        `✅ Tier2 tugadi: moderation=${moderationId.slice(0, 8)}... ` +
        `severity=${auditResult.severityLevel} model=${auditResult.modelUsed}`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ Tier2 xatolik: moderation=${moderationId.slice(0, 8)}... ${error.message}`,
      );
      throw error;
    }
  }
}
