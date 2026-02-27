/**
 * ============================================================================
 * MODERATION SERVICE — Admin Moderatsiya Boshqaruvi
 * ============================================================================
 *
 * Admin harakatlari:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Approve:                                                      │
 * │    AI yozgan ogohlantirishni foydalanuvchiga yuboradi           │
 * │    status → APPROVED, reviewedBy → adminId                     │
 * │                                                                │
 * │  Edit & Approve:                                               │
 * │    Admin tahrirlagan ogohlantirishni foydalanuvchiga yuboradi   │
 * │    status → EDITED, adminEditedWarning → yangi matn            │
 * │                                                                │
 * │  Reject:                                                       │
 * │    Ogohlantirishni bekor qiladi (false positive deb hisoblash) │
 * │    status → REJECTED, foydalanuvchiga hech narsa yuborilmaydi  │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Repository } from 'typeorm';
import type { Queue } from 'bullmq';
import { ModerationLog, ModerationStatus } from './entities/moderation-log.entity.js';
import { ConnectionManager } from '../chat/services/connection-manager.service.js';
import {
  MODERATION_QUEUE_NAME,
  DEEP_AUDIT_QUEUE_NAME,
} from './services/moderation.processor.js';
import type { ModerationJobData, DeepAuditJobData } from './services/moderation.processor.js';
import { KeywordFilterService } from './services/keyword-filter.service.js';
import { GeminiModerationService } from './services/gemini-moderation.service.js';
import type { DeepAuditResult } from './services/gemini-moderation.service.js';
import { MetricsService } from '../common/metrics/metrics.service.js';
import { StatsService } from '../stats/stats.service.js';

@Injectable()
export class ModerationService {
  private readonly logger = new Logger(ModerationService.name);

  constructor(
    @InjectRepository(ModerationLog)
    private readonly moderationLogRepository: Repository<ModerationLog>,
    @InjectQueue(MODERATION_QUEUE_NAME)
    private readonly moderationQueue: Queue<ModerationJobData>,
    @InjectQueue(DEEP_AUDIT_QUEUE_NAME)
    private readonly deepAuditQueue: Queue<DeepAuditJobData>,
    private readonly connectionManager: ConnectionManager,
    private readonly keywordFilter: KeywordFilterService,
    private readonly geminiService: GeminiModerationService,
    private readonly metrics: MetricsService,
    private readonly statsService: StatsService,
  ) {}

  // ================================================================
  // NAVBATGA QO'SHISH — ChatGateway'dan chaqiriladi
  // ================================================================

  /**
   * Xabarni moderatsiya navbatiga qo'shish — FAQAT SHUBHALI xabarlar.
   *
   * 200K CCU da samaradorlik:
   * ┌─────────────────────────────────────────────────────────────┐
   * │  Xabar → [Local Keyword Filter] → TOZA (95%) → SKIP       │
   * │                                 → SHUBHALI (5%) → BullMQ  │
   * │                                                   ↓        │
   * │                                          Gemini 2.0-flash  │
   * └─────────────────────────────────────────────────────────────┘
   *
   * Natija: Gemini API chaqiruvlari 95% KAMAYADI.
   *
   * @param data - xabar ma'lumotlari
   */
  async enqueueModeration(data: ModerationJobData): Promise<void> {
    try {
      // ============================================================
      // 1-BOSQICH: Local Keyword Filter (O(1) — Regex + Bloom)
      // ============================================================
      const filterResult = this.keywordFilter.check(data.text);

      if (!filterResult.suspicious) {
        // Toza xabar — Gemini'ga yuborish KERAK EMAS
        this.logger.debug(
          `✅ Filter: CLEAN msg=${data.messageId.slice(0, 8)}...`,
        );
        this.metrics.moderationChecksTotal.inc({ result: 'clean' });
        return;
      }

      // ============================================================
      // 2-BOSQICH: Shubhali — BullMQ navbatiga qo'shish
      // ============================================================
      this.logger.debug(
        `🔍 Filter: SUSPICIOUS msg=${data.messageId.slice(0, 8)}... ` +
        `category=${filterResult.matchedCategory} pattern="${filterResult.matchedPattern}"`,
      );

      await this.moderationQueue.add('moderate', data, {
        removeOnComplete: {
          age: 86_400,
          count: 10_000,
        },
        removeOnFail: {
          age: 7 * 86_400,
        },
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2_000,
        },
      });

      this.logger.debug(
        `📤 Navbatga qo'shildi: msg=${data.messageId.slice(0, 8)}...`,
      );
    } catch (error: any) {
      // Navbat xatoligi moderatsiya xabarini to'xtata OLMAYDI
      this.logger.error(
        `❌ Navbatga qo'shishda xatolik: ${error.message}`,
      );
    }
  }

  // ================================================================
  // ADMIN: RO'YXAT VA STATISTIKA
  // ================================================================

  /**
   * Moderatsiya loglarini olish — admin panel uchun.
   * Keyset pagination bilan.
   */
  async getLogs(params: {
    status?: ModerationStatus;
    cursor?: string;
    limit?: number;
  }): Promise<{
    data: ModerationLog[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const limit = Math.min(params.limit || 20, 50);

    const qb = this.moderationLogRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.sender', 'sender')
      .leftJoinAndSelect('log.reviewer', 'reviewer')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .take(limit + 1);

    if (params.status) {
      qb.where('log.status = :status', { status: params.status });
    }

    if (params.cursor) {
      /**
       * Compound keyset pagination:
       * cursor formatini "ISO_DATE|UUID" sifatida kutamiz.
       * Bu bir xil createdAt bo'lgan yozuvlarni o'tkazib yubormaslik uchun.
       */
      const [cursorDate, cursorId] = params.cursor.split('|');
      if (cursorDate && cursorId) {
        qb.andWhere(
          '(log.createdAt < :cursorDate OR (log.createdAt = :cursorDate AND log.id < :cursorId))',
          { cursorDate: new Date(cursorDate), cursorId },
        );
      } else {
        // Faqat sana berilgan bo'lsa — oddiy cursor
        qb.andWhere('log.createdAt < :cursor', {
          cursor: new Date(params.cursor),
        });
      }
    }

    const logs = await qb.getMany();
    const hasMore = logs.length > limit;
    const data = hasMore ? logs.slice(0, limit) : logs;

    // Compound cursor: "createdAt|id" formatida
    const lastItem = data[data.length - 1];
    const nextCursor = hasMore && lastItem
      ? `${lastItem.createdAt.toISOString()}|${lastItem.id}`
      : null;

    return { data, hasMore, nextCursor };
  }

  /**
   * Bitta moderatsiya log'ini olish (admin).
   */
  async getLogById(id: string): Promise<ModerationLog> {
    const log = await this.moderationLogRepository.findOne({
      where: { id },
      relations: ['sender', 'reviewer'],
    });

    if (!log) {
      throw new NotFoundException(`Moderatsiya log'i topilmadi: ${id}`);
    }

    return log;
  }

  /**
   * Moderatsiya statistikasi — admin dashboard uchun.
   *
   * YANGI: Status taqsimoti Redis'dan olinadi (0 DB query).
   * Kategoriya va queue — ular hali ham Redis-backed (BullMQ).
   */
  async getStats(): Promise<{
    total: number;
    pending: number;
    approved: number;
    edited: number;
    rejected: number;
    byCategory: Record<string, number>;
    queueInfo: { waiting: number; active: number; delayed: number };
  }> {
    // Status taqsimoti — Redis Hash'dan (0 DB query)
    const redisStats = await this.statsService.getModerationStats();

    // Kategoriya statistikasi — nightly sync'da L1 cache'da
    // Bu joyda DB query saqlab qolamiz chunki kategoriyalar
    // dinamik va Redis Hash'ga qo'shish murakkab
    const categoryStats = await this.moderationLogRepository
      .createQueryBuilder('log')
      .select('log.category', 'category')
      .addSelect('COUNT(*)', 'count')
      .groupBy('log.category')
      .getRawMany();

    const byCategory: Record<string, number> = {};
    for (const stat of categoryStats) {
      byCategory[stat.category] = parseInt(stat.count, 10);
    }

    // BullMQ queue holati (Redis-backed, DB emas)
    const [waiting, active, delayed] = await Promise.all([
      this.moderationQueue.getWaitingCount(),
      this.moderationQueue.getActiveCount(),
      this.moderationQueue.getDelayedCount(),
    ]);

    return {
      total: redisStats.total,
      pending: redisStats.pending,
      approved: redisStats.approved,
      edited: redisStats.edited,
      rejected: redisStats.rejected,
      byCategory,
      queueInfo: { waiting, active, delayed },
    };
  }

  // ================================================================
  // ADMIN: APPROVE — AI ogohlantirishini tasdiqlash
  // ================================================================

  /**
   * Moderatsiyani tasdiqlash — AI yozgan ogohlantirish yuboriladi.
   *
   * Flow:
   * 1. Log holatini APPROVED ga o'zgartirish
   * 2. Foydalanuvchiga WebSocket orqali ogohlantirish yuborish
   */
  async approve(
    moderationId: string,
    adminId: string,
    adminNote?: string,
  ): Promise<ModerationLog> {
    const log = await this.findPendingLog(moderationId);

    log.status = ModerationStatus.APPROVED;
    log.reviewedBy = adminId;
    log.reviewedAt = new Date();
    log.adminNote = adminNote || null;

    const saved = await this.moderationLogRepository.save(log);

    // Redis DECR — moderation pending, INCR approved
    this.statsService.onModerationApproved().catch(() => {});

    // Foydalanuvchiga ogohlantirish yuborish
    this.sendWarningToUser(log.senderId, {
      type: 'moderation_warning',
      moderationId: log.id,
      roomId: log.roomId,
      messageId: log.messageId,
      warning: log.aiSuggestedWarning,
      category: log.category,
    });

    this.logger.log(
      `✅ APPROVED: moderation=${moderationId.slice(0, 8)}... ` +
      `admin=${adminId.slice(0, 8)}...`,
    );

    return saved;
  }

  // ================================================================
  // ADMIN: EDIT & APPROVE — Tahrirlangan ogohlantirish
  // ================================================================

  /**
   * Admin tahrirlagan ogohlantirish bilan tasdiqlash.
   *
   * Flow:
   * 1. Log holatini EDITED ga o'zgartirish
   * 2. Admin yozgan ogohlantirishni saqlash
   * 3. Tahrirlangan matnni foydalanuvchiga yuborish
   */
  async editAndApprove(
    moderationId: string,
    adminId: string,
    editedWarning: string,
    adminNote?: string,
  ): Promise<ModerationLog> {
    if (!editedWarning || editedWarning.trim().length < 5) {
      throw new BadRequestException(
        'Tahrirlangan ogohlantirish matni kamida 5 belgi bo\'lishi kerak',
      );
    }

    const log = await this.findPendingLog(moderationId);

    log.status = ModerationStatus.EDITED;
    log.reviewedBy = adminId;
    log.reviewedAt = new Date();
    log.adminEditedWarning = editedWarning.trim();
    log.adminNote = adminNote || null;

    const saved = await this.moderationLogRepository.save(log);

    // Redis DECR — moderation pending, INCR edited
    this.statsService.onModerationEdited().catch(() => {});

    // Foydalanuvchiga tahrirlangan ogohlantirish yuborish
    this.sendWarningToUser(log.senderId, {
      type: 'moderation_warning',
      moderationId: log.id,
      roomId: log.roomId,
      messageId: log.messageId,
      warning: editedWarning.trim(),
      category: log.category,
    });

    this.logger.log(
      `📝 EDITED: moderation=${moderationId.slice(0, 8)}... ` +
      `admin=${adminId.slice(0, 8)}...`,
    );

    return saved;
  }

  // ================================================================
  // ADMIN: REJECT — Ogohlantirishni bekor qilish
  // ================================================================

  /**
   * Moderatsiyani rad etish — false positive deb hisoblash.
   * Foydalanuvchiga hech narsa yuborilMAYDI.
   */
  async reject(
    moderationId: string,
    adminId: string,
    adminNote?: string,
  ): Promise<ModerationLog> {
    const log = await this.findPendingLog(moderationId);

    log.status = ModerationStatus.REJECTED;
    log.reviewedBy = adminId;
    log.reviewedAt = new Date();
    log.adminNote = adminNote || null;

    const saved = await this.moderationLogRepository.save(log);

    // Redis DECR — moderation pending, INCR rejected
    this.statsService.onModerationRejected().catch(() => {});

    this.logger.log(
      `❌ REJECTED: moderation=${moderationId.slice(0, 8)}... ` +
      `admin=${adminId.slice(0, 8)}...`,
    );

    return saved;
  }

  // ================================================================
  // ADMIN: DEEP AUDIT — gemini-1.5-pro chuqur tahlil
  // ================================================================

  /**
   * TIER 2: Admin tomonidan so'ralgan chuqur tahlil.
   * Sync variant — natijani darhol qaytarish kerak bo'lganda.
   *
   * @param moderationId — mavjud moderation log ID
   * @param context — qo'shimcha kontekst (ixtiyoriy)
   */
  async deepAudit(
    moderationId: string,
    context?: string,
  ): Promise<{ moderation: ModerationLog; audit: DeepAuditResult }> {
    const log = await this.moderationLogRepository.findOne({
      where: { id: moderationId },
      relations: ['sender'],
    });

    if (!log) {
      throw new NotFoundException(`Moderatsiya log'i topilmadi: ${moderationId}`);
    }

    const auditResult = await this.geminiService.deepAudit(
      log.originalText,
      context,
    );

    this.logger.log(
      `🔬 DEEP AUDIT: moderation=${moderationId.slice(0, 8)}... ` +
      `model=${auditResult.modelUsed} severity=${auditResult.severityLevel}`,
    );

    return {
      moderation: log,
      audit: auditResult,
    };
  }

  /**
   * TIER 2: Async deep audit — BullMQ deep-audit queue orqali.
   * Admin so'rov yuboradi → natija WebSocket orqali qaytadi.
   * Main event loop'ni bloklaMAYDI.
   *
   * @param moderationId — mavjud moderation log ID
   * @param requestedBy — admin userId
   * @param context — qo'shimcha kontekst (ixtiyoriy)
   */
  async enqueueDeepAudit(
    moderationId: string,
    requestedBy: string,
    context?: string,
  ): Promise<{ queued: boolean; jobId: string }> {
    const log = await this.moderationLogRepository.findOne({
      where: { id: moderationId },
    });

    if (!log) {
      throw new NotFoundException(`Moderatsiya log'i topilmadi: ${moderationId}`);
    }

    const job = await this.deepAuditQueue.add('deep-audit', {
      moderationId,
      text: log.originalText,
      context,
      requestedBy,
    }, {
      attempts: 2,
      backoff: { type: 'exponential', delay: 5_000 },
    });

    this.logger.log(
      `📤 Deep Audit navbatga qo'shildi: moderation=${moderationId.slice(0, 8)}... ` +
      `jobId=${job.id}`,
    );

    return { queued: true, jobId: job.id ?? moderationId };
  }

  // ================================================================
  // ADMIN: CIRCUIT BREAKER STATUS
  // ================================================================

  /**
   * Circuit Breaker holati va statistikasi.
   * Admin dashboard uchun — Gemini API salomatligi.
   */
  getCircuitBreakerStatus() {
    return this.geminiService.getCircuitBreakerStats();
  }

  // ================================================================
  // YORDAMCHI METODLAR
  // ================================================================

  /**
   * PENDING holatdagi log'ni topish va validatsiya.
   */
  private async findPendingLog(moderationId: string): Promise<ModerationLog> {
    const log = await this.moderationLogRepository.findOne({
      where: { id: moderationId },
    });

    if (!log) {
      throw new NotFoundException(`Moderatsiya log'i topilmadi: ${moderationId}`);
    }

    if (log.status !== ModerationStatus.PENDING) {
      throw new BadRequestException(
        `Bu moderatsiya allaqachon ko'rib chiqilgan: ${log.status}`,
      );
    }

    return log;
  }

  /**
   * Foydalanuvchiga WebSocket orqali ogohlantirish yuborish.
   */
  private sendWarningToUser(userId: string, data: unknown): void {
    if (this.connectionManager.isOnline(userId)) {
      this.connectionManager.sendToUser(userId, 'moderation_warning', data);
      this.logger.debug(`📨 Ogohlantirish yuborildi: user=${userId.slice(0, 8)}...`);
    } else {
      /**
       * Foydalanuvchi offline — ogohlantirish yetkazilMAYDI.
       * Bu dizayn bo'yicha to'g'ri: moderatsiya ogohlantirishlari
       * real-time xabarnoma sifatida ishlaydi.
       *
       * Kelajakda: Agar offline foydalanuvchilarga ham yetkazish kerak bo'lsa,
       * alohida notification_queue yoki push_notifications tizimi qo'shilishi mumkin.
       */
      this.logger.debug(
        `📭 Foydalanuvchi offline: user=${userId.slice(0, 8)}... ` +
        `(ogohlantirish yetkazilmadi)`,
      );
    }
  }
}
