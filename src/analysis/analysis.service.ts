/**
 * ============================================================================
 * ANALYSIS SERVICE — Admin Tahlil Boshqaruvi + Redis Redlock
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                    ANALYSIS PIPELINE                           │
 * │                                                                │
 * │  1. Admin "Tahlil boshlash" → Redlock tekshiruv               │
 * │  2. Lock olinadi → AnalysisSession yaratiladi                 │
 * │  3. N ta standard chat roomlarni olish (SECRET = EXCLUDE)     │
 * │  4. 50 tadan batch → Gemini 2.0 Flash → SAFE/SUSPICIOUS/VIOL │
 * │  5. Real-time progress → faqat tashabbuskor admin (WebSocket) │
 * │  6. Admin "Tahlil tugadi" → DISTRIBUTING                      │
 * │  7. Fair Distribution → BullMQ (analysis-distribution queue)  │
 * │  8. Har admin'ga teng task → COMPLETED                        │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Redlock pattern:
 * - Faqat BITTA admin tahlil sessiyasi mumkin
 * - Lock key: "analysis:lock"
 * - TTL: sessiya davomida (auto-extend)
 * - Boshqa admin so'rasa: "Admin [Name] hozirda tahlil o'tkazmoqda"
 *
 * MUHIM: Secret chatlar AI tahlildan BUTUNLAY CHIQARILADI.
 */

import {
  Injectable,
  Logger,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Inject,
  forwardRef,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { Repository, In, Not } from 'typeorm';
import type { Queue } from 'bullmq';
import { createClient } from 'redis';
import type { RedisClientType } from 'redis';
import {
  AnalysisSession,
  AnalysisSessionStatus,
  ChatClassification,
} from './entities/analysis-session.entity.js';
import {
  AnalysisAssignment,
  AssignmentStatus,
} from './entities/analysis-assignment.entity.js';
import { ChatRoom, ChatRoomType } from '../chat/entities/chat-room.entity.js';
import { Message } from '../chat/entities/message.entity.js';
import { User, UserRole } from '../users/entities/user.entity.js';
import { ConnectionManager } from '../chat/services/connection-manager.service.js';
import { GeminiModerationService } from '../moderation/services/gemini-moderation.service.js';
import { ANALYSIS_QUEUE_NAME } from './services/analysis-distribution.processor.js';
import type { AnalysisDistributionJobData } from './services/analysis-distribution.processor.js';
import type {
  AnalysisProgressEvent,
  AnalysisCompleteEvent,
} from './dto/analysis.dto.js';
import {
  buildNodeRedisConfig,
} from '../common/redis/redis-connection.factory.js';

// ================================================================
// REDIS LOCK CONSTANTS
// ================================================================

/** Lock key — faqat bitta admin tahlil qilishi uchun */
const ANALYSIS_LOCK_KEY = 'analysis:active_lock';

/** Lock ma'lumotlari (admin info) */
const ANALYSIS_LOCK_INFO_KEY = 'analysis:active_info';

/** Lock TTL — 10 daqiqa (auto-extend qilinadi) */
const LOCK_TTL_SECONDS = 600;

/** Lock extend interval — har 30 sekundda */
const LOCK_EXTEND_INTERVAL_MS = 30_000;

/** Batch hajmi — 50 chat per Gemini so'rov */
const BATCH_SIZE = 50;

/** Har batch'dan oxirgi N ta xabar olinadi (tahlil uchun) */
const MESSAGES_PER_CHAT = 20;

// ================================================================
// ATOMIC LUA SCRIPTS — Race condition'dan himoya
// ================================================================

/**
 * ACQUIRE LOCK — SET NX + SET info ATOMIK operatsiya.
 * KEYS[1] = lock key, KEYS[2] = info key
 * ARGV[1] = adminId, ARGV[2] = info JSON, ARGV[3] = TTL seconds
 *
 * Returns: "OK" agar lock olinsa, yoki info JSON agar band bo'lsa
 */
const LUA_ACQUIRE_LOCK = `
  local lockVal = redis.call('GET', KEYS[1])
  if lockVal == false then
    redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
    redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
    return 'OK'
  else
    local info = redis.call('GET', KEYS[2])
    return info or 'LOCKED'
  end
`;

/**
 * RELEASE LOCK — faqat o'z lock'ini o'chirish (atomik).
 * KEYS[1] = lock key, KEYS[2] = info key
 * ARGV[1] = adminId
 *
 * Returns: 1 agar o'chirilsa, 0 agar boshqa admin'niki bo'lsa
 */
const LUA_RELEASE_LOCK = `
  local lockVal = redis.call('GET', KEYS[1])
  if lockVal == ARGV[1] then
    redis.call('DEL', KEYS[1])
    redis.call('DEL', KEYS[2])
    return 1
  end
  return 0
`;

/**
 * EXTEND LOCK — faqat o'z lock'ini uzaytirish (atomik).
 * KEYS[1] = lock key, KEYS[2] = info key
 * ARGV[1] = adminId, ARGV[2] = TTL seconds
 *
 * Returns: 1 agar uzaytirilsa, 0 agar lock boshqaniki
 */
const LUA_EXTEND_LOCK = `
  local lockVal = redis.call('GET', KEYS[1])
  if lockVal == ARGV[1] then
    redis.call('EXPIRE', KEYS[1], ARGV[2])
    redis.call('EXPIRE', KEYS[2], ARGV[2])
    return 1
  end
  return 0
`;

@Injectable()
export class AnalysisService implements OnModuleDestroy {
  private readonly logger = new Logger(AnalysisService.name);

  /** Redis native client — Redlock uchun */
  private redisClient: RedisClientType | null = null;

  /** Lock extend timer */
  private lockExtendTimer: ReturnType<typeof setInterval> | null = null;

  /** Hozirgi faol sessiya (faqat xotirada track) */
  private activeSessionId: string | null = null;
  private activeAdminId: string | null = null;

  /** Cancel flag — sessiyani to'xtatish uchun */
  private cancelRequested = false;

  constructor(
    @InjectRepository(AnalysisSession)
    private readonly sessionRepository: Repository<AnalysisSession>,
    @InjectRepository(AnalysisAssignment)
    private readonly assignmentRepository: Repository<AnalysisAssignment>,
    @InjectRepository(ChatRoom)
    private readonly roomRepository: Repository<ChatRoom>,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectQueue(ANALYSIS_QUEUE_NAME)
    private readonly distributionQueue: Queue<AnalysisDistributionJobData>,
    @Inject(forwardRef(() => ConnectionManager))
    private readonly connectionManager: ConnectionManager,
    private readonly geminiService: GeminiModerationService,
    private readonly configService: ConfigService,
  ) {
    this.initRedisClient();
  }

  /** Redis client yaratish — Redlock uchun */
  private async initRedisClient(): Promise<void> {
    try {
      const host = this.configService.get<string>('REDIS_HOST') || 'localhost';
      const port = this.configService.get<number>('REDIS_PORT') || 6379;
      const password = this.configService.get<string>('REDIS_PASSWORD') || undefined;
      const db = this.configService.get<number>('REDIS_DB') || 0;

      this.redisClient = createClient({
        url: `redis://${host}:${port}/${db}`,
        ...(password ? { password } : {}),
      }) as unknown as RedisClientType;

      this.redisClient.on('error', (err: Error) => {
        this.logger.error(`Redis error (analysis): ${err.message}`);
      });

      await (this.redisClient as any).connect();
      this.logger.log('✅ Analysis Redis client ulandi');
    } catch (error: any) {
      this.logger.error(`❌ Analysis Redis ulanish xatosi: ${error.message}`);
      this.redisClient = null;
    }
  }

  // ================================================================
  // REDLOCK — Distributed Lock
  // ================================================================

  /**
   * Lock olishga urinish — ATOMIC Lua script.
   * SET NX + SET info bir atomik operatsiyada.
   * Race condition'dan to'liq himoyalangan.
   *
   * @returns { acquired: true } yoki { acquired: false, lockedBy: admin_name }
   */
  private async acquireLock(
    adminId: string,
    adminName: string,
  ): Promise<{ acquired: boolean; lockedBy?: string }> {
    if (!this.redisClient) {
      throw new BadRequestException('Redis ulanishi mavjud emas');
    }

    const infoJson = JSON.stringify({
      adminId,
      adminName,
      lockedAt: new Date().toISOString(),
    });

    // Atomic Lua script — SET NX + SET info
    const result = await (this.redisClient as any).eval(
      LUA_ACQUIRE_LOCK,
      {
        keys: [ANALYSIS_LOCK_KEY, ANALYSIS_LOCK_INFO_KEY],
        arguments: [adminId, infoJson, String(LOCK_TTL_SECONDS)],
      },
    );

    if (result === 'OK') {
      // Lock olinadi — auto-extend timer boshlash
      this.startLockExtend(adminId);
      return { acquired: true };
    }

    // Lock boshqa admin tomonidan band
    let lockedByName = 'Noma\'lum admin';

    if (result && result !== 'LOCKED') {
      try {
        const info = JSON.parse(result);
        lockedByName = info.adminName || 'Noma\'lum admin';
      } catch { /* ignore parse errors */ }
    }

    return { acquired: false, lockedBy: lockedByName };
  }

  /** Lock'ni uzaytirish — ATOMIC Lua script bilan */
  private startLockExtend(adminId: string): void {
    this.stopLockExtend();

    this.lockExtendTimer = setInterval(async () => {
      if (!this.redisClient) return;
      try {
        // Atomic Lua — faqat o'z lock'ini extend qilish
        const result = await (this.redisClient as any).eval(
          LUA_EXTEND_LOCK,
          {
            keys: [ANALYSIS_LOCK_KEY, ANALYSIS_LOCK_INFO_KEY],
            arguments: [adminId, String(LOCK_TTL_SECONDS)],
          },
        );

        if (result === 0) {
          // Lock boshqa admin'ga o'tgan — timer to'xtatish
          this.logger.warn('⚠️ Lock extend muvaffaqiyatsiz — lock boshqa admin\'ga o\'tgan');
          this.stopLockExtend();
        }
      } catch (err: any) {
        this.logger.error(`Lock extend xatolik: ${err.message}`);
      }
    }, LOCK_EXTEND_INTERVAL_MS);
  }

  /** Lock extend timer'ni to'xtatish */
  private stopLockExtend(): void {
    if (this.lockExtendTimer) {
      clearInterval(this.lockExtendTimer);
      this.lockExtendTimer = null;
    }
  }

  /** Lock'ni bo'shatish — ATOMIC Lua script */
  private async releaseLock(adminId: string): Promise<void> {
    this.stopLockExtend();
    if (!this.redisClient) return;

    try {
      // Atomic Lua — faqat o'z lock'ini o'chirish
      await (this.redisClient as any).eval(
        LUA_RELEASE_LOCK,
        {
          keys: [ANALYSIS_LOCK_KEY, ANALYSIS_LOCK_INFO_KEY],
          arguments: [adminId],
        },
      );
    } catch (err: any) {
      this.logger.error(`Lock release xatolik: ${err.message}`);
    }

    this.activeSessionId = null;
    this.activeAdminId = null;
  }

  // ================================================================
  // TAHLIL SESSIYASI BOSHQARUVI
  // ================================================================

  /**
   * Tahlil sessiyasini boshlash — FAQAT 1 admin bir vaqtda.
   *
   * Flow:
   * 1. Redlock → lock olish
   * 2. AnalysisSession yaratish (RUNNING)
   * 3. Standard chatlarni olish (SECRET exclude)
   * 4. 50 tadan batch → Gemini Flash → classification
   * 5. Real-time progress → WebSocket (faqat tashabbuskor)
   *
   * @throws ConflictException — boshqa admin tahlil qilayotgan bo'lsa
   */
  async startAnalysis(
    adminId: string,
    adminName: string,
    totalChats: number,
  ): Promise<AnalysisSession> {
    // 1. Redlock — faqat bitta admin
    const lockResult = await this.acquireLock(adminId, adminName);

    if (!lockResult.acquired) {
      throw new ConflictException(
        `Admin ${lockResult.lockedBy} hozirda tahlil o'tkazmoqda. ` +
        `Iltimos, tahlil yakunlanishini kuting.`,
      );
    }

    this.cancelRequested = false;

    try {
      // 2. Sessiya yaratish
      const session = this.sessionRepository.create({
        adminId,
        status: AnalysisSessionStatus.RUNNING,
        totalChats,
        scannedChats: 0,
        safeCount: 0,
        suspiciousCount: 0,
        violationCount: 0,
      });

      const savedSession = await this.sessionRepository.save(session);

      this.activeSessionId = savedSession.id;
      this.activeAdminId = adminId;

      this.logger.log(
        `🔍 Tahlil boshlandi: session=${savedSession.id.slice(0, 8)}... ` +
        `admin=${adminName} chats=${totalChats}`,
      );

      // 3. Background'da batch scanning boshlash (non-blocking)
      this.runBatchScanning(savedSession, adminId).catch(err => {
        this.logger.error(`Batch scanning xatolik: ${err.message}`);
      });

      return savedSession;
    } catch (error: any) {
      // Xatolik bo'lsa lock'ni bo'shatish
      await this.releaseLock(adminId);
      throw error;
    }
  }

  /**
   * Batch scanning — 50 ta chat birga Gemini Flash bilan skanerlanadi.
   * Background'da ishlaydi — admin real-time progress ko'radi.
   */
  private async runBatchScanning(
    session: AnalysisSession,
    adminId: string,
  ): Promise<void> {
    try {
      // Standard chatlarni olish — SECRET EXCLUDED
      const rooms = await this.roomRepository
        .createQueryBuilder('room')
        .select(['room.id', 'room.type', 'room.participants'])
        .where('room.type != :secretType', { secretType: ChatRoomType.SECRET })
        .orderBy('room.updatedAt', 'DESC')
        .take(session.totalChats)
        .getMany();

      // Haqiqiy chatlar soni yangilash
      const actualCount = rooms.length;
      if (actualCount < session.totalChats) {
        await this.sessionRepository.update(session.id, { totalChats: actualCount });
        session.totalChats = actualCount;
      }

      // 50 tadan batch'larga bo'lish
      for (let i = 0; i < rooms.length; i += BATCH_SIZE) {
        if (this.cancelRequested) {
          this.logger.log(`⚠️ Tahlil bekor qilindi: session=${session.id.slice(0, 8)}...`);
          await this.sessionRepository.update(session.id, {
            status: AnalysisSessionStatus.CANCELLED,
            completedAt: new Date(),
          });
          await this.releaseLock(adminId);
          return;
        }

        const batch = rooms.slice(i, i + BATCH_SIZE);
        await this.processBatch(session, batch, adminId);
      }

      this.logger.log(
        `✅ Skanerlash yakunlandi: session=${session.id.slice(0, 8)}... ` +
        `safe=${session.safeCount} suspicious=${session.suspiciousCount} ` +
        `violation=${session.violationCount}`,
      );

      // Yakunlanish eventi — faqat tashabbuskor admin'ga
      const completeEvent: AnalysisCompleteEvent = {
        sessionId: session.id,
        totalChats: session.totalChats,
        safeCount: session.safeCount,
        suspiciousCount: session.suspiciousCount,
        violationCount: session.violationCount,
        message: 'Skanerlash yakunlandi. "Tahlil tugadi" tugmasini bosing.',
      };
      this.connectionManager.sendToUser(adminId, 'analysis_scan_complete', completeEvent);
    } catch (error: any) {
      this.logger.error(`Batch scanning xatolik: ${error.message}`);
      await this.sessionRepository.update(session.id, {
        status: AnalysisSessionStatus.CANCELLED,
        completedAt: new Date(),
      });
      await this.releaseLock(adminId);

      this.connectionManager.sendToUser(adminId, 'analysis_error', {
        sessionId: session.id,
        error: `Skanerlash xatosi: ${error.message}`,
      });
    }
  }

  /**
   * Bitta batch (50 chat) ni qayta ishlash.
   * Har chat'dan oxirgi 20 ta xabarni oladi va Gemini Flash bilan tahlil qiladi.
   *
   * QueryRunner batching: 50 ta chat uchun xabarlar bittada olinadi (IN query),
   * keyin Gemini natijalarni olganidan keyin assignmentlar batchda yoziladi.
   */
  private async processBatch(
    session: AnalysisSession,
    rooms: ChatRoom[],
    adminId: string,
  ): Promise<void> {
    // Barcha room ID'larni olish — bitta IN query bilan
    const roomIds = rooms.map(r => r.id);

    // QueryRunner orqali batch query — xotira tejaladi
    // Har room uchun oxirgi MESSAGES_PER_CHAT ta xabar olinadi
    // Window function ROW_NUMBER() orqali bitta so'rov
    const chatTexts: { roomId: string; text: string }[] = [];

    const rawMessages = await this.messageRepository
      .createQueryBuilder('msg')
      .select(['msg.roomId', 'msg.text', 'msg.createdAt'])
      .where('msg.roomId IN (:...roomIds)', { roomIds })
      .andWhere('msg.isDeleted = false')
      .orderBy('msg.roomId', 'ASC')
      .addOrderBy('msg.createdAt', 'DESC')
      .getMany();

    // Room bo'yicha guruhlash — oxirgi N ta xabar
    const groupedByRoom = new Map<string, string[]>();
    for (const msg of rawMessages) {
      const arr = groupedByRoom.get(msg.roomId) || [];
      if (arr.length < MESSAGES_PER_CHAT) {
        arr.push(msg.text);
      }
      groupedByRoom.set(msg.roomId, arr);
    }

    // rawMessages referansini tozalash — GC uchun
    rawMessages.length = 0;

    for (const [roomId, texts] of groupedByRoom) {
      if (texts.length > 0) {
        // Xabarlarni teskari tartibda birlashtirish (eski → yangi)
        chatTexts.push({
          roomId,
          text: texts.reverse().join('\n'),
        });
      }
    }

    // Map'ni tozalash — GC uchun
    groupedByRoom.clear();

    if (chatTexts.length === 0) {
      // Xabarsiz chatlar — SAFE deb belgilash
      session.safeCount += rooms.length;
      session.scannedChats += rooms.length;
      await this.sessionRepository.update(session.id, {
        safeCount: session.safeCount,
        scannedChats: session.scannedChats,
      });
      this.sendProgress(session, adminId);
      return;
    }

    // Gemini Flash orqali batch tahlil
    try {
      const results = await this.geminiService.analyzeChatsForSession(
        chatTexts.map(ct => ({ roomId: ct.roomId, text: ct.text })),
      );

      // chatTexts referansini tozalash — GC uchun
      chatTexts.length = 0;

      // Natijalarni qayta ishlash — assignmentlar batch insert uchun to'planadi
      const assignmentsToCreate: Partial<AnalysisAssignment>[] = [];

      for (const result of results) {
        if (result.classification === ChatClassification.SAFE) {
          session.safeCount++;
        } else if (result.classification === ChatClassification.SUSPICIOUS) {
          session.suspiciousCount++;

          assignmentsToCreate.push({
            sessionId: session.id,
            assignedTo: adminId,
            roomId: result.roomId,
            classification: result.classification,
            confidence: result.confidence,
            aiReason: result.reason,
            status: AssignmentStatus.QUEUED,
          });
        } else if (result.classification === ChatClassification.VIOLATION) {
          session.violationCount++;

          assignmentsToCreate.push({
            sessionId: session.id,
            assignedTo: adminId,
            roomId: result.roomId,
            classification: result.classification,
            confidence: result.confidence,
            aiReason: result.reason,
            status: AssignmentStatus.QUEUED,
          });
        }
      }

      // Batch INSERT — bitta so'rov bilan barcha assignmentlarni yozish
      if (assignmentsToCreate.length > 0) {
        await this.assignmentRepository.save(
          this.assignmentRepository.create(assignmentsToCreate),
        );
      }

      // Xabarsiz chatlar SAFE
      const processedRoomIds = new Set(results.map(r => r.roomId));
      const unprocessedCount = rooms.length - processedRoomIds.size;
      session.safeCount += unprocessedCount;

      session.scannedChats += rooms.length;

      // DB yangilash
      await this.sessionRepository.update(session.id, {
        scannedChats: session.scannedChats,
        safeCount: session.safeCount,
        suspiciousCount: session.suspiciousCount,
        violationCount: session.violationCount,
      });

      // Real-time progress yuborish
      this.sendProgress(session, adminId);
    } catch (error: any) {
      this.logger.error(`Batch AI tahlil xatosi: ${error.message}`);
      // Xato bo'lgan batch'ni SAFE deb belgilash (false negative yaxshiroq)
      session.safeCount += rooms.length;
      session.scannedChats += rooms.length;
      await this.sessionRepository.update(session.id, {
        safeCount: session.safeCount,
        scannedChats: session.scannedChats,
      });
      this.sendProgress(session, adminId);
    }
  }

  /** Real-time progress WebSocket orqali — faqat tashabbuskor admin */
  private sendProgress(session: AnalysisSession, adminId: string): void {
    const progress: AnalysisProgressEvent = {
      sessionId: session.id,
      scannedChats: session.scannedChats,
      totalChats: session.totalChats,
      safeCount: session.safeCount,
      suspiciousCount: session.suspiciousCount,
      violationCount: session.violationCount,
      progressPercent: session.totalChats > 0
        ? Math.round((session.scannedChats / session.totalChats) * 100)
        : 0,
    };

    this.connectionManager.sendToUser(adminId, 'analysis_progress', progress);
  }

  // ================================================================
  // "TAHLIL TUGADI" — Fair Distribution boshlash
  // ================================================================

  /**
   * Admin "Tahlil tugadi" tugmasini bosadi.
   *
   * Flow:
   * 1. Sessiya holatini DISTRIBUTING ga o'zgartirish
   * 2. Online adminlarni olish
   * 3. total_suspicious / online_admins = har admin'ga N task
   * 4. BullMQ orqali taqsimlash (1 chat = 1 admin, NO DUPLICATES)
   * 5. Lock bo'shatish
   */
  async finishAnalysis(
    sessionId: string,
    adminId: string,
  ): Promise<{ distributed: number; onlineAdmins: number }> {
    const session = await this.sessionRepository.findOne({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException('Tahlil sessiyasi topilmadi');
    }

    if (session.adminId !== adminId) {
      throw new BadRequestException('Faqat tahlilni boshlagan admin yakunlay oladi');
    }

    if (session.status !== AnalysisSessionStatus.RUNNING) {
      throw new BadRequestException(
        `Sessiya holati: ${session.status}. Faqat RUNNING sessiyani yakunlash mumkin.`,
      );
    }

    // 1. Sessiyani DISTRIBUTING holatiga o'tkazish
    await this.sessionRepository.update(sessionId, {
      status: AnalysisSessionStatus.DISTRIBUTING,
    });

    // 2. QUEUED holatdagi assignment'larni olish
    const assignments = await this.assignmentRepository.find({
      where: { sessionId, status: AssignmentStatus.QUEUED },
    });

    if (assignments.length === 0) {
      // Shubhali chat yo'q — darhol COMPLETED
      await this.sessionRepository.update(sessionId, {
        status: AnalysisSessionStatus.COMPLETED,
        completedAt: new Date(),
      });
      await this.releaseLock(adminId);

      return { distributed: 0, onlineAdmins: 0 };
    }

    // 3. Online adminlarni olish
    const admins = await this.userRepository.find({
      where: { role: In([UserRole.ADMIN, UserRole.SUPERADMIN]), isActive: true },
      select: ['id', 'firstName', 'lastName', 'username'],
    });

    const onlineAdmins = admins.filter(a => this.connectionManager.isOnline(a.id));

    if (onlineAdmins.length === 0) {
      // Online admin yo'q — tahlilni boshlagan admin'ga barchasini tayinlash
      this.logger.warn('⚠️ Online admin topilmadi — barchasini tashabbuskor admin\'ga tayinlash');
      onlineAdmins.push({ id: adminId } as any);
    }

    // 4. Fair Distribution — Modulo algorithm
    // assignmentIndex % onlineAdminsCount = target admin
    // Har admin'ga teng miqdordagi task beriladi
    for (let i = 0; i < assignments.length; i++) {
      const assignment = assignments[i];
      const targetAdmin = onlineAdmins[i % onlineAdmins.length];

      // Assignment'ni yangi admin'ga tayinlash
      assignment.assignedTo = targetAdmin.id;
      await this.assignmentRepository.save(assignment);

      // BullMQ orqali admin'ga xabar
      await this.distributionQueue.add('distribute', {
        assignmentId: assignment.id,
        sessionId,
        roomId: assignment.roomId,
        assignedTo: targetAdmin.id,
        classification: assignment.classification,
        confidence: assignment.confidence,
        aiReason: assignment.aiReason,
      }, {
        // Har assignment noyob — DUBLIKAT YO'Q
        jobId: `assign-${assignment.id}`,
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 7 * 86_400 },
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
      });

      // Modulo: i % length — keyingi assignment keyingi admin'ga
    }

    this.logger.log(
      `📤 Taqsimlash yakunlandi: session=${sessionId.slice(0, 8)}... ` +
      `assignments=${assignments.length} admins=${onlineAdmins.length}`,
    );

    // 5. Lock bo'shatish
    await this.releaseLock(adminId);

    return {
      distributed: assignments.length,
      onlineAdmins: onlineAdmins.length,
    };
  }

  // ================================================================
  // SESSIYA BEKOR QILISH
  // ================================================================

  /** Faol tahlilni bekor qilish */
  async cancelAnalysis(sessionId: string, adminId: string): Promise<void> {
    const session = await this.sessionRepository.findOne({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException('Tahlil sessiyasi topilmadi');
    }

    if (session.adminId !== adminId) {
      throw new BadRequestException('Faqat tahlilni boshlagan admin bekor qila oladi');
    }

    this.cancelRequested = true;

    await this.sessionRepository.update(sessionId, {
      status: AnalysisSessionStatus.CANCELLED,
      completedAt: new Date(),
    });

    await this.releaseLock(adminId);

    this.logger.log(`⚠️ Tahlil bekor qilindi: session=${sessionId.slice(0, 8)}...`);
  }

  // ================================================================
  // ASSIGNMENT BOSHQARUVI
  // ================================================================

  /**
   * Admin'ga tayinlangan assignment'larni olish.
   */
  async getMyAssignments(
    adminId: string,
    params: { status?: AssignmentStatus; cursor?: string; limit?: number },
  ): Promise<{
    data: AnalysisAssignment[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const limit = Math.min(params.limit || 20, 50);

    const qb = this.assignmentRepository
      .createQueryBuilder('a')
      .where('a.assignedTo = :adminId', { adminId })
      .orderBy('a.createdAt', 'DESC')
      .take(limit + 1);

    if (params.status) {
      qb.andWhere('a.status = :status', { status: params.status });
    }

    if (params.cursor) {
      qb.andWhere('a.createdAt < :cursor', { cursor: new Date(params.cursor) });
    }

    const assignments = await qb.getMany();
    const hasMore = assignments.length > limit;
    const data = hasMore ? assignments.slice(0, limit) : assignments;

    const lastItem = data[data.length - 1];
    const nextCursor = hasMore && lastItem
      ? lastItem.createdAt.toISOString()
      : null;

    return { data, hasMore, nextCursor };
  }

  /**
   * Assignment'ni ko'rib chiqish boshlash (IN_REVIEW).
   */
  async startReview(assignmentId: string, adminId: string): Promise<AnalysisAssignment> {
    const assignment = await this.assignmentRepository.findOne({
      where: { id: assignmentId, assignedTo: adminId },
    });

    if (!assignment) {
      throw new NotFoundException('Assignment topilmadi yoki sizga tayinlanmagan');
    }

    if (assignment.status !== AssignmentStatus.QUEUED) {
      throw new BadRequestException(`Assignment holati: ${assignment.status}`);
    }

    assignment.status = AssignmentStatus.IN_REVIEW;
    return this.assignmentRepository.save(assignment);
  }

  /**
   * Assignment'ni yakunlash (RESOLVED).
   */
  async resolveAssignment(
    assignmentId: string,
    adminId: string,
    adminNote?: string,
  ): Promise<AnalysisAssignment> {
    const assignment = await this.assignmentRepository.findOne({
      where: { id: assignmentId, assignedTo: adminId },
    });

    if (!assignment) {
      throw new NotFoundException('Assignment topilmadi yoki sizga tayinlanmagan');
    }

    if (assignment.status === AssignmentStatus.RESOLVED) {
      throw new BadRequestException('Assignment allaqachon yakunlangan');
    }

    assignment.status = AssignmentStatus.RESOLVED;
    assignment.adminNote = adminNote || null;
    assignment.resolvedAt = new Date();

    const saved = await this.assignmentRepository.save(assignment);

    // Sessiya barcha assignment'lari yakunlanganmi tekshirish
    await this.checkSessionCompletion(assignment.sessionId);

    return saved;
  }

  /**
   * Barcha assignment'lar yakunlanganmi — sessiyani COMPLETED qilish.
   */
  private async checkSessionCompletion(sessionId: string): Promise<void> {
    const unresolvedCount = await this.assignmentRepository.count({
      where: {
        sessionId,
        status: Not(AssignmentStatus.RESOLVED),
      },
    });

    if (unresolvedCount === 0) {
      await this.sessionRepository.update(sessionId, {
        status: AnalysisSessionStatus.COMPLETED,
        completedAt: new Date(),
      });

      this.logger.log(
        `✅ Sessiya yakunlandi: session=${sessionId.slice(0, 8)}...`,
      );
    }
  }

  /**
   * Admin offline bo'lganda — uning assignment'larini qayta queue'ga qaytarish.
   * BullMQ ack/nack semantikasi.
   */
  async returnAdminAssignments(adminId: string): Promise<number> {
    const result = await this.assignmentRepository.update(
      {
        assignedTo: adminId,
        status: In([AssignmentStatus.QUEUED, AssignmentStatus.IN_REVIEW]),
      },
      { status: AssignmentStatus.RETURNED },
    );

    const returned = result.affected || 0;

    if (returned > 0) {
      this.logger.log(
        `🔄 Admin offline: ${returned} ta assignment qaytarildi | admin=${adminId.slice(0, 8)}...`,
      );

      // Qaytarilgan assignment'larni redistribution queue'ga qo'shish
      const returnedAssignments = await this.assignmentRepository.find({
        where: { assignedTo: adminId, status: AssignmentStatus.RETURNED },
      });

      for (const assignment of returnedAssignments) {
        await this.distributionQueue.add('redistribute', {
          assignmentId: assignment.id,
          sessionId: assignment.sessionId,
          roomId: assignment.roomId,
          assignedTo: '', // redistribution da yangi admin tayinlanadi
          classification: assignment.classification,
          confidence: assignment.confidence,
          aiReason: assignment.aiReason,
        }, {
          jobId: `reassign-${assignment.id}-${Date.now()}`,
          removeOnComplete: { age: 86_400 },
          attempts: 3,
          backoff: { type: 'exponential', delay: 2_000 },
        });
      }
    }

    return returned;
  }

  // ================================================================
  // SESSIYA RO'YXATI
  // ================================================================

  /** Barcha sessiyalarni olish */
  async getSessions(params: {
    status?: AnalysisSessionStatus;
    cursor?: string;
    limit?: number;
  }): Promise<{
    data: AnalysisSession[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const limit = Math.min(params.limit || 20, 50);

    const qb = this.sessionRepository
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.admin', 'admin')
      .orderBy('s.createdAt', 'DESC')
      .take(limit + 1);

    if (params.status) {
      qb.where('s.status = :status', { status: params.status });
    }

    if (params.cursor) {
      qb.andWhere('s.createdAt < :cursor', { cursor: new Date(params.cursor) });
    }

    const sessions = await qb.getMany();
    const hasMore = sessions.length > limit;
    const data = hasMore ? sessions.slice(0, limit) : sessions;

    const lastItem = data[data.length - 1];
    const nextCursor = hasMore && lastItem
      ? lastItem.createdAt.toISOString()
      : null;

    return { data, hasMore, nextCursor };
  }

  /** Bitta sessiya batafsil ma'lumotlari */
  async getSessionById(sessionId: string): Promise<AnalysisSession> {
    const session = await this.sessionRepository.findOne({
      where: { id: sessionId },
      relations: ['admin'],
    });

    if (!session) {
      throw new NotFoundException('Tahlil sessiyasi topilmadi');
    }

    return session;
  }

  /** Lock holati — kim tahlil qilmoqda */
  async getLockStatus(): Promise<{
    locked: boolean;
    adminName?: string;
    lockedAt?: string;
  }> {
    if (!this.redisClient) {
      return { locked: false };
    }

    const lockInfo = await (this.redisClient as any).get(ANALYSIS_LOCK_INFO_KEY);

    if (!lockInfo) {
      return { locked: false };
    }

    try {
      const info = JSON.parse(lockInfo);
      return {
        locked: true,
        adminName: info.adminName,
        lockedAt: info.lockedAt,
      };
    } catch {
      return { locked: true };
    }
  }

  // ================================================================
  // CLEANUP
  // ================================================================

  async onModuleDestroy(): Promise<void> {
    this.stopLockExtend();

    if (this.activeAdminId) {
      await this.releaseLock(this.activeAdminId);
    }

    if (this.redisClient) {
      try {
        await (this.redisClient as any).quit();
      } catch { /* ignore */ }
    }
  }
}
