/**
 * ============================================================================
 * STATS SERVICE — Pure Redis, Zero Hot-Path DB Queries (300K CCU)
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │                 PURE REDIS STATS PIPELINE                      │
 * │                                                                │
 * │  L1 Cache (In-Memory, 5s TTL)                                  │
 * │    ↓ miss                                                      │
 * │  Redis Hash (HGETALL — 1 round-trip, ~0.3ms)                   │
 * │    ↓ FAQAT tungi 3:00 AM (nightly integrity sync)              │
 * │  PostgreSQL (haqiqiy COUNT — faqat nightly cron)               │
 * │                                                                │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  PRINSIP: DB hech qachon hot path'da chaqirilMAYDI ❌     │ │
 * │  │  Barcha real-time o'zgarishlar HINCRBY orqali Redis'ga    │ │
 * │  │  Tungi 3 AM: DB → Redis full sync (drift tuzatish)        │ │
 * │  │  Kun boshi (midnight): "today:*" counter'lar reset         │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * │                                                                │
 * │  Redis INCR Hooks (real-time, atomic):                         │
 * │  ┌───────────────────────────────────────────────────────────┐ │
 * │  │  AuthService.register()          → users:total +1          │ │
 * │  │  BookingsService.createBooking() → bookings:total +1       │ │
 * │  │  BookingsService.accept/reject() → pending ±1              │ │
 * │  │  ChatGateway.handleSendMessage() → today:messages +1       │ │
 * │  │  ModerationProcessor.process()   → today:flagged +1        │ │
 * │  │  ModerationService.approve()     → mod:pending -1          │ │
 * │  │  StadiumsService.create()        → stadiums:total +1       │ │
 * │  │  CommentsService.create()        → comments:total +1       │ │
 * │  └───────────────────────────────────────────────────────────┘ │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Logger, Inject, OnModuleInit, OnModuleDestroy, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Cron } from '@nestjs/schedule';
import * as os from 'os';
import { User, UserRole } from '../users/entities/user.entity.js';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity.js';
import { ModerationLog, ModerationStatus } from '../moderation/entities/moderation-log.entity.js';
import { Message } from '../chat/entities/message.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { ConnectionManager } from '../chat/services/connection-manager.service.js';
import { MetricsService } from '../common/metrics/metrics.service.js';

// ================================================================
// REDIS HASH — barcha counter'lar bitta Hash ichida (30+ field)
// ================================================================

const STATS_HASH = 'stats:counters';

/** Redis hash field nomlari — 30 ta counter */
const F = {
  // ── Foydalanuvchilar ──
  usersTotal:           'users:total',
  usersActive:          'users:active',
  usersInactive:        'users:inactive',
  usersVerified:        'users:verified',
  usersRoleUser:        'users:role:user',
  usersRoleAdmin:       'users:role:admin',
  usersRoleSuperadmin:  'users:role:superadmin',
  todayNewUsers:        'today:new_users',
  monthNewUsers:        'month:new_users',
  yearNewUsers:         'year:new_users',

  // ── Chat ──
  todayMessages:        'today:messages',
  todayFlagged:         'today:flagged',
  moderationPending:    'mod:pending',
  chatRoomsTotal:       'chat:rooms',

  // ── Bookings ──
  bookingsTotal:        'bookings:total',
  todayBookings:        'today:bookings',
  monthBookings:        'month:bookings',
  yearBookings:         'year:bookings',
  bookingsPending:      'bookings:pending',
  todayRejected:        'today:rejected',
  todayAccepted:        'today:accepted',

  // ── Stadiums ──
  stadiumsTotal:        'stadiums:total',
  stadiumsActive:       'stadiums:active',

  // ── Comments ──
  commentsTotal:        'comments:total',

  // ── AI Moderation ──
  aiTotalChecks:        'ai:total_checks',
  aiTodayChecks:        'ai:today_checks',

  // ── Moderation status taqsimoti ──
  modTotal:             'mod:total',
  modApproved:          'mod:approved',
  modEdited:            'mod:edited',
  modRejected:          'mod:rejected',
} as const;

/** Eksport — boshqa modullar uchun */
export { F as STATS_FIELDS, STATS_HASH };

// ================================================================
// L1 CACHE — In-Memory (5 soniya TTL)
// ================================================================
interface L1CacheEntry<T> {
  data: T;
  expireAt: number;
}

/** System health snapshot */
export interface SystemHealthStats {
  cpuLoadPercent: number;
  memoryUsedPercent: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  eventLoopLagMs: number;
  uptimeSeconds: number;
  nodeVersion: string;
}

/** Aggregated summary DTO (Superadmin Stats dashboard) */
export interface StatsSummary {
  users: {
    total: number;
    online: number;
    todayNew: number;
    activePercent: number;
  };
  chat: {
    todayMessages: number;
    todayFlagged: number;
    pendingModeration: number;
    totalRooms: number;
  };
  bookings: {
    todayTotal: number;
    pendingCount: number;
    rejectedToday: number;
    acceptedToday: number;
  };
  stadiums: {
    total: number;
    activeCount: number;
  };
  system: SystemHealthStats;
  aiModeration: {
    topViolationTypes: Array<{ category: string; count: number }>;
    totalChecks: number;
    todayChecks: number;
    averageConfidence: number;
  };
  generatedAt: string;
}

/** Admin dashboard statistikasi (AdminService uchun) */
export interface AdminDashboardStats {
  umumiy: {
    foydalanuvchilar: number;
    stadionlar: number;
    bronlar: number;
    izohlar: number;
  };
  foydalanuvchilar: {
    rollar: Array<{ rol: string; soni: number }>;
    faol: number;
    nofaol: number;
    emailTasdiqlangan: number;
  };
  bugungi: {
    yangiFoydalanuvchilar: number;
    yangiBronlar: number;
  };
  oylik: {
    yangiFoydalanuvchilar: number;
    yangiBronlar: number;
  };
  yillik: {
    yangiFoydalanuvchilar: number;
    yangiBronlar: number;
  };
}

/** Moderation stats (ModerationService uchun) */
export interface ModerationStatsFromRedis {
  total: number;
  pending: number;
  approved: number;
  edited: number;
  rejected: number;
}

@Injectable()
export class StatsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StatsService.name);

  // L1 in-memory cache
  private l1Cache = new Map<string, L1CacheEntry<any>>();
  private readonly L1_TTL_MS = 5_000; // 5 soniya

  // Event loop lag o'lchash
  private eventLoopLag = 0;
  private lagInterval: NodeJS.Timeout | null = null;

  // Redis native client reference (cached)
  private _redisClient: any = null;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Booking)
    private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(ModerationLog)
    private readonly moderationLogRepository: Repository<ModerationLog>,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    @Inject(forwardRef(() => ConnectionManager))
    private readonly connectionManager: ConnectionManager,
    private readonly metricsService: MetricsService,
  ) {}

  // ================================================================
  // LIFECYCLE
  // ================================================================

  async onModuleInit(): Promise<void> {
    // Event loop lag monitor — har 2 soniyada
    this.lagInterval = setInterval(() => {
      const start = Date.now();
      setImmediate(() => {
        this.eventLoopLag = Date.now() - start;
      });
    }, 2_000);

    // Redis client reference olish
    this._redisClient = this.getRedisClient();

    // Boshlang'ich DB → Redis sync (bir martalik, startup)
    this.nightlyDatabaseSync().catch(err =>
      this.logger.warn(`Boshlang'ich sync xatolik: ${err.message}`),
    );
  }

  onModuleDestroy(): void {
    if (this.lagInterval) {
      clearInterval(this.lagInterval);
      this.lagInterval = null;
    }
    this.l1Cache.clear();
  }

  // ================================================================
  // REDIS CLIENT — node-redis native access
  // ================================================================

  private getRedisClient(): any {
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client) return store.client;
      if (store?.hGetAll) return store;
    } catch {
      // Redis mavjud emas
    }
    return null;
  }

  // ================================================================
  // ASOSIY ENDPOINT — Aggregated Summary (Pure Redis)
  // ================================================================

  /**
   * Barcha statistikani Redis Hash'dan 1 round-trip bilan olish.
   * HECH QACHON hot path'da DB chaqirilMAYDI.
   */
  async getSummary(): Promise<StatsSummary> {
    const cacheKey = 'stats:summary';
    const cached = this.l1Get<StatsSummary>(cacheKey);
    if (cached) return cached;

    const counters = await this.getAllCounters();
    const online = this.connectionManager.getUniqueUsers();
    const system = this.getSystemHealth();

    const aiModeration = this.l1Get<StatsSummary['aiModeration']>('ai:analytics')
      || {
        topViolationTypes: [],
        totalChecks: counters[F.aiTotalChecks],
        todayChecks: counters[F.aiTodayChecks],
        averageConfidence: 0,
      };

    const usersTotal = counters[F.usersTotal];

    const summary: StatsSummary = {
      users: {
        total: usersTotal,
        online,
        todayNew: counters[F.todayNewUsers],
        activePercent: usersTotal > 0 ? Math.round((online / usersTotal) * 1000) / 10 : 0,
      },
      chat: {
        todayMessages: counters[F.todayMessages],
        todayFlagged: counters[F.todayFlagged],
        pendingModeration: counters[F.moderationPending],
        totalRooms: counters[F.chatRoomsTotal],
      },
      bookings: {
        todayTotal: counters[F.todayBookings],
        pendingCount: counters[F.bookingsPending],
        rejectedToday: counters[F.todayRejected],
        acceptedToday: counters[F.todayAccepted],
      },
      stadiums: {
        total: counters[F.stadiumsTotal],
        activeCount: counters[F.stadiumsActive],
      },
      system,
      aiModeration,
      generatedAt: new Date().toISOString(),
    };

    this.l1Set(cacheKey, summary);
    return summary;
  }

  // ================================================================
  // ADMIN DASHBOARD — Pure Redis (AdminService delegatsiyasi)
  // ================================================================

  /**
   * AdminService.getStatistics() bu method'ga delegatsiya qiladi.
   * Barcha ma'lumotlar Redis Hash'dan olinadi — 0 ta DB query.
   */
  async getAdminDashboard(): Promise<AdminDashboardStats> {
    const cacheKey = 'stats:admin_dashboard';
    const cached = this.l1Get<AdminDashboardStats>(cacheKey);
    if (cached) return cached;

    const c = await this.getAllCounters();

    const result: AdminDashboardStats = {
      umumiy: {
        foydalanuvchilar: c[F.usersTotal],
        stadionlar: c[F.stadiumsTotal],
        bronlar: c[F.bookingsTotal],
        izohlar: c[F.commentsTotal],
      },
      foydalanuvchilar: {
        rollar: [
          { rol: 'user', soni: c[F.usersRoleUser] },
          { rol: 'admin', soni: c[F.usersRoleAdmin] },
          { rol: 'superadmin', soni: c[F.usersRoleSuperadmin] },
        ].filter(r => r.soni > 0),
        faol: c[F.usersActive],
        nofaol: c[F.usersInactive],
        emailTasdiqlangan: c[F.usersVerified],
      },
      bugungi: {
        yangiFoydalanuvchilar: c[F.todayNewUsers],
        yangiBronlar: c[F.todayBookings],
      },
      oylik: {
        yangiFoydalanuvchilar: c[F.monthNewUsers],
        yangiBronlar: c[F.monthBookings],
      },
      yillik: {
        yangiFoydalanuvchilar: c[F.yearNewUsers],
        yangiBronlar: c[F.yearBookings],
      },
    };

    this.l1Set(cacheKey, result);
    return result;
  }

  // ================================================================
  // MODERATION STATS — Pure Redis
  // ================================================================

  /**
   * ModerationService.getStats() uchun Redis'dan olish.
   * Status taqsimoti: total, pending, approved, edited, rejected.
   */
  async getModerationStats(): Promise<ModerationStatsFromRedis> {
    const c = await this.getAllCounters();
    return {
      total: c[F.modTotal],
      pending: c[F.moderationPending],
      approved: c[F.modApproved],
      edited: c[F.modEdited],
      rejected: c[F.modRejected],
    };
  }

  // ================================================================
  // REDIS HASH — Bitta round-trip bilan barcha counter'lar
  // ================================================================

  /**
   * HGETALL stats:counters — bitta Redis buyrug'i bilan
   * barcha counter'larni olish. Redis bo'sh → 0.
   */
  private async getAllCounters(): Promise<Record<string, number>> {
    const defaults: Record<string, number> = {};
    for (const val of Object.values(F)) {
      defaults[val] = 0;
    }

    try {
      const client = this._redisClient || this.getRedisClient();
      if (!client?.hGetAll) return defaults;

      const raw: Record<string, string> = await client.hGetAll(STATS_HASH);
      if (!raw || Object.keys(raw).length === 0) return defaults;

      const result = { ...defaults };
      for (const fieldName of Object.values(F)) {
        const val = raw[fieldName];
        if (val !== undefined) {
          result[fieldName] = parseInt(val, 10) || 0;
        }
      }
      return result;
    } catch {
      return defaults;
    }
  }

  // ================================================================
  // SYSTEM HEALTH — CPU, RAM, Event Loop (no I/O)
  // ================================================================

  private getSystemHealth(): SystemHealthStats {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;

    const cpuLoad = os.loadavg()[0];
    const cpuCount = os.cpus().length;
    const cpuPercent = Math.round((cpuLoad / cpuCount) * 1000) / 10;

    return {
      cpuLoadPercent: Math.min(cpuPercent, 100),
      memoryUsedPercent: Math.round((usedMem / totalMem) * 1000) / 10,
      memoryUsedMb: Math.round(usedMem / 1024 / 1024),
      memoryTotalMb: Math.round(totalMem / 1024 / 1024),
      eventLoopLagMs: this.eventLoopLag,
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
    };
  }

  // ================================================================
  // REDIS HINCRBY — Atomic counter increment/decrement
  // ================================================================

  /**
   * Redis HINCRBY — O(1), ~0.1ms. Fire-and-forget.
   */
  async hincrby(field: string, amount: number): Promise<void> {
    try {
      const client = this._redisClient || this.getRedisClient();
      if (client?.hIncrBy) {
        await client.hIncrBy(STATS_HASH, field, amount);
      }
    } catch {
      // Redis xatoligi — statistikani buzmasin
    }
  }

  /**
   * Redis Pipeline HINCRBY — bir nechta counter'larni 1 round-trip bilan yangilash.
   * Promise.all([hincrby(), hincrby()]) o'rniga — 1 ta network round-trip.
   *
   * @param ops — [field, amount] juftliklari
   */
  async pipelineHincrby(ops: Array<[field: string, amount: number]>): Promise<void> {
    if (ops.length === 0) return;
    try {
      const client = this._redisClient || this.getRedisClient();
      if (!client) return;

      // node-redis v5: multi() → pipeline rejimi
      if (client.multi) {
        const multi = client.multi();
        for (const [field, amount] of ops) {
          multi.hIncrBy(STATS_HASH, field, amount);
        }
        await multi.exec();
        return;
      }

      // Fallback — parallel HINCRBY (eski Redis client)
      await Promise.all(ops.map(([field, amount]) => this.hincrby(field, amount)));
    } catch {
      // Redis xatoligi — statistikani buzmasin
    }
  }

  // ================================================================
  // PUBLIC INCR/DECR HOOKS — Boshqa service'lar chaqiradi
  // Pipeline orqali — 1 round-trip per hook (6x tezroq)
  // ================================================================

  // ── Users ──

  /** AuthService.register() — yangi foydalanuvchi ro'yxatdan o'tdi */
  async incrTodayNewUsers(): Promise<void> {
    await this.pipelineHincrby([
      [F.usersTotal, 1],
      [F.usersActive, 1],
      [F.usersRoleUser, 1],
      [F.todayNewUsers, 1],
      [F.monthNewUsers, 1],
      [F.yearNewUsers, 1],
    ]);
  }

  /** AuthService — email tasdiqlanganda */
  async onEmailVerified(): Promise<void> {
    await this.hincrby(F.usersVerified, 1);
  }

  /** AdminService — foydalanuvchi bloklanganda */
  async onUserDeactivated(): Promise<void> {
    await this.pipelineHincrby([
      [F.usersActive, -1],
      [F.usersInactive, 1],
    ]);
  }

  /** AdminService — foydalanuvchi faollashtirilganda */
  async onUserActivated(): Promise<void> {
    await this.pipelineHincrby([
      [F.usersActive, 1],
      [F.usersInactive, -1],
    ]);
  }

  /** AdminService — foydalanuvchi roli o'zgartirilganda */
  async onUserRoleChanged(oldRole: string, newRole: string): Promise<void> {
    const roleFieldMap: Record<string, string> = {
      [UserRole.USER]: F.usersRoleUser,
      [UserRole.ADMIN]: F.usersRoleAdmin,
      [UserRole.SUPERADMIN]: F.usersRoleSuperadmin,
    };
    const oldField = roleFieldMap[oldRole];
    const newField = roleFieldMap[newRole];
    if (oldField && newField && oldField !== newField) {
      await this.pipelineHincrby([
        [oldField, -1],
        [newField, 1],
      ]);
    }
  }

  /** AdminService — foydalanuvchi o'chirilganda */
  async onUserDeleted(wasActive: boolean, wasVerified: boolean, role: string): Promise<void> {
    const ops: Array<[string, number]> = [
      [F.usersTotal, -1],
    ];
    if (wasActive) ops.push([F.usersActive, -1]);
    else ops.push([F.usersInactive, -1]);
    if (wasVerified) ops.push([F.usersVerified, -1]);
    const roleFieldMap: Record<string, string> = {
      [UserRole.USER]: F.usersRoleUser,
      [UserRole.ADMIN]: F.usersRoleAdmin,
      [UserRole.SUPERADMIN]: F.usersRoleSuperadmin,
    };
    const rf = roleFieldMap[role];
    if (rf) ops.push([rf, -1]);
    await this.pipelineHincrby(ops);
  }

  // ── Chat ──

  /** ChatGateway.handleSendMessage() */
  async incrTodayMessages(): Promise<void> {
    await this.hincrby(F.todayMessages, 1);
  }

  /** ChatGateway — yangi room yaratilganda */
  async incrChatRooms(): Promise<void> {
    await this.hincrby(F.chatRoomsTotal, 1);
  }

  // ── Bookings ──

  /** BookingsService.createBooking() */
  async incrTodayBookings(): Promise<void> {
    await this.pipelineHincrby([
      [F.bookingsTotal, 1],
      [F.todayBookings, 1],
      [F.monthBookings, 1],
      [F.yearBookings, 1],
      [F.bookingsPending, 1],
    ]);
  }

  /** BookingsService.acceptBooking() */
  async onBookingAccepted(): Promise<void> {
    await this.pipelineHincrby([
      [F.bookingsPending, -1],
      [F.todayAccepted, 1],
    ]);
  }

  /** BookingsService.rejectBooking() */
  async onBookingRejected(): Promise<void> {
    await this.pipelineHincrby([
      [F.bookingsPending, -1],
      [F.todayRejected, 1],
    ]);
  }

  /** BookingsService.cancelBooking() — foydalanuvchi bekor qilganda */
  async onBookingCancelled(): Promise<void> {
    await this.hincrby(F.bookingsPending, -1);
  }

  // ── Stadiums ──

  /** StadiumsService.create() */
  async incrStadiumsTotal(): Promise<void> {
    await this.pipelineHincrby([
      [F.stadiumsTotal, 1],
      [F.stadiumsActive, 1],
    ]);
  }

  /** StadiumsService/AdminService — stadium o'chirilganda */
  async onStadiumDeactivated(): Promise<void> {
    await this.hincrby(F.stadiumsActive, -1);
  }

  // ── Comments ──

  /** CommentsService.create() */
  async incrCommentsTotal(): Promise<void> {
    await this.hincrby(F.commentsTotal, 1);
  }

  /** CommentsService/AdminService — izoh o'chirilganda */
  async decrCommentsTotal(): Promise<void> {
    await this.hincrby(F.commentsTotal, -1);
  }

  // ── AI Moderation ──

  /** ModerationProcessor.process() — flagged=true */
  async incrTodayFlagged(): Promise<void> {
    await this.pipelineHincrby([
      [F.todayFlagged, 1],
      [F.moderationPending, 1],
      [F.modTotal, 1],
      [F.aiTodayChecks, 1],
      [F.aiTotalChecks, 1],
    ]);
  }

  /** ModerationProcessor.process() — flagged=false (toza xabar) */
  async incrAiCheck(): Promise<void> {
    await this.pipelineHincrby([
      [F.aiTodayChecks, 1],
      [F.aiTotalChecks, 1],
    ]);
  }

  /** ModerationService.approve() */
  async onModerationApproved(): Promise<void> {
    await this.pipelineHincrby([
      [F.moderationPending, -1],
      [F.modApproved, 1],
    ]);
  }

  /** ModerationService.editAndApprove() */
  async onModerationEdited(): Promise<void> {
    await this.pipelineHincrby([
      [F.moderationPending, -1],
      [F.modEdited, 1],
    ]);
  }

  /** ModerationService.reject() */
  async onModerationRejected(): Promise<void> {
    await this.pipelineHincrby([
      [F.moderationPending, -1],
      [F.modRejected, 1],
    ]);
  }

  /**
   * Eski hook — backward compatibility uchun.
   * Yangi kod onModerationApproved/Edited/Rejected ishlatsin.
   */
  async onModerationReviewed(): Promise<void> {
    await this.hincrby(F.moderationPending, -1);
  }

  // ================================================================
  // CRON — Tungi 3:00 AM: Full DB → Redis Integrity Sync
  // ================================================================

  /**
   * YAGONA joy — DB COUNT so'rovlari FAQAT shu yerda ishlatiladi.
   *
   * Maqsad: Redis counter'lar bilan DB haqiqiy qiymatlari orasidagi
   * drift'ni tuzatish. Kun davomida HINCRBY atomik, lekin edge case'lar
   * (server crash, Redis restart) drift keltirib chiqarishi mumkin.
   *
   * Chaqiriladi: har kuni 3:00 AM + ilova ishga tushganda (bir martalik)
   */
  @Cron('0 3 * * *', { name: 'nightly-stats-sync' })
  async nightlyDatabaseSync(): Promise<void> {
    const syncStart = Date.now();

    try {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const yearStart = new Date(now.getFullYear(), 0, 1);

      // ── Barcha COUNT so'rovlarni PARALLEL bajarish ──
      const [
        usersTotal,
        usersActive,
        usersInactive,
        usersVerified,
        userRoleCounts,
        todayNewUsers,
        monthNewUsers,
        yearNewUsers,
        todayMessages,
        todayBookings,
        monthBookings,
        yearBookings,
        bookingsTotal,
        bookingsPending,
        todayRejected,
        todayAccepted,
        todayFlagged,
        moderationPending,
        stadiumsTotal,
        stadiumsActive,
        chatRooms,
        aiTotalChecks,
        aiTodayChecks,
        commentsTotal,
        modStatusCounts,
      ] = await Promise.all([
        // Users
        this.userRepository.count(),
        this.userRepository.count({ where: { isActive: true } }),
        this.userRepository.count({ where: { isActive: false } }),
        this.userRepository.count({ where: { isEmailVerified: true } }),
        this.userRepository.createQueryBuilder('u')
          .select('u.role', 'role')
          .addSelect('COUNT(*)', 'count')
          .groupBy('u.role')
          .getRawMany<{ role: string; count: string }>(),
        this.userRepository.createQueryBuilder('u')
          .where('u.createdAt >= :today', { today }).getCount(),
        this.userRepository.createQueryBuilder('u')
          .where('u.createdAt >= :monthStart', { monthStart }).getCount(),
        this.userRepository.createQueryBuilder('u')
          .where('u.createdAt >= :yearStart', { yearStart }).getCount(),
        // Messages
        this.messageRepository.createQueryBuilder('m')
          .where('m.createdAt >= :today', { today }).getCount(),
        // Bookings
        this.bookingRepository.createQueryBuilder('b')
          .where('b.createdAt >= :today', { today }).getCount(),
        this.bookingRepository.createQueryBuilder('b')
          .where('b.createdAt >= :monthStart', { monthStart }).getCount(),
        this.bookingRepository.createQueryBuilder('b')
          .where('b.createdAt >= :yearStart', { yearStart }).getCount(),
        this.bookingRepository.count(),
        this.bookingRepository.count({ where: { status: BookingStatus.PENDING } }),
        this.bookingRepository.createQueryBuilder('b')
          .where('b.createdAt >= :today', { today })
          .andWhere('b.status = :status', { status: BookingStatus.REJECTED }).getCount(),
        this.bookingRepository.createQueryBuilder('b')
          .where('b.createdAt >= :today', { today })
          .andWhere('b.status = :status', { status: BookingStatus.ACCEPTED }).getCount(),
        // Moderation
        this.moderationLogRepository.createQueryBuilder('m')
          .where('m.createdAt >= :today', { today })
          .andWhere('m.status != :approved', { approved: ModerationStatus.APPROVED }).getCount(),
        this.moderationLogRepository.count({ where: { status: ModerationStatus.PENDING } }),
        // Stadiums
        this.stadiumRepository.count(),
        this.stadiumRepository.count({ where: { isActive: true } }),
        // Chat rooms
        this.messageRepository.createQueryBuilder('msg')
          .select('COUNT(DISTINCT msg.roomId)', 'cnt').getRawOne()
          .then(r => parseInt(r?.cnt || '0', 10)),
        // AI checks
        this.moderationLogRepository.count(),
        this.moderationLogRepository.createQueryBuilder('m')
          .where('m.createdAt >= :today', { today }).getCount(),
        // Comments
        this.countComments(),
        // Moderation status distribution
        this.moderationLogRepository.createQueryBuilder('log')
          .select('log.status', 'status')
          .addSelect('COUNT(*)', 'count')
          .groupBy('log.status')
          .getRawMany<{ status: string; count: string }>(),
      ]);

      // Parse role counts
      const roleMap: Record<string, number> = {};
      for (const r of userRoleCounts) {
        roleMap[r.role] = parseInt(r.count, 10) || 0;
      }

      // Parse moderation status counts
      let modApproved = 0, modEdited = 0, modRejected = 0;
      for (const row of modStatusCounts) {
        const cnt = parseInt(row.count, 10) || 0;
        switch (row.status) {
          case ModerationStatus.APPROVED: modApproved = cnt; break;
          case ModerationStatus.EDITED: modEdited = cnt; break;
          case ModerationStatus.REJECTED: modRejected = cnt; break;
        }
      }

      // ── Redis Hash'ga BITTA HSET bilan yozish (1 round-trip) ──
      const client = this._redisClient || this.getRedisClient();
      if (client?.hSet) {
        const data: Record<string, string> = {
          [F.usersTotal]:          String(usersTotal),
          [F.usersActive]:         String(usersActive),
          [F.usersInactive]:       String(usersInactive),
          [F.usersVerified]:       String(usersVerified),
          [F.usersRoleUser]:       String(roleMap[UserRole.USER] || 0),
          [F.usersRoleAdmin]:      String(roleMap[UserRole.ADMIN] || 0),
          [F.usersRoleSuperadmin]: String(roleMap[UserRole.SUPERADMIN] || 0),
          [F.todayNewUsers]:       String(todayNewUsers),
          [F.monthNewUsers]:       String(monthNewUsers),
          [F.yearNewUsers]:        String(yearNewUsers),
          [F.todayMessages]:       String(todayMessages),
          [F.todayBookings]:       String(todayBookings),
          [F.monthBookings]:       String(monthBookings),
          [F.yearBookings]:        String(yearBookings),
          [F.bookingsTotal]:       String(bookingsTotal),
          [F.bookingsPending]:     String(bookingsPending),
          [F.todayRejected]:       String(todayRejected),
          [F.todayAccepted]:       String(todayAccepted),
          [F.todayFlagged]:        String(todayFlagged),
          [F.moderationPending]:   String(moderationPending),
          [F.stadiumsTotal]:       String(stadiumsTotal),
          [F.stadiumsActive]:      String(stadiumsActive),
          [F.chatRoomsTotal]:      String(chatRooms),
          [F.aiTotalChecks]:       String(aiTotalChecks),
          [F.aiTodayChecks]:       String(aiTodayChecks),
          [F.commentsTotal]:       String(commentsTotal),
          [F.modTotal]:            String(aiTotalChecks),
          [F.modApproved]:         String(modApproved),
          [F.modEdited]:           String(modEdited),
          [F.modRejected]:         String(modRejected),
        };

        await client.hSet(STATS_HASH, data);

        // TTL — 25 soat (keyingi nightly sync'gacha + zaxira)
        await client.expire(STATS_HASH, 90_000);
      }

      // AI analytics yangilash
      await this.refreshAiAnalytics();

      // L1 cache tozalash
      this.l1Cache.clear();

      const elapsed = Date.now() - syncStart;
      this.logger.log(`🌙 Nightly DB→Redis sync: ${elapsed}ms (${Object.keys(F).length} counters)`);
    } catch (error: any) {
      this.logger.warn(`⚠️ Nightly sync xatolik: ${error.message}`);
    }
  }

  /**
   * Midnight reset — "today:*" counter'larni 0 ga qaytarish.
   */
  @Cron('0 0 * * *', { name: 'midnight-reset' })
  async midnightReset(): Promise<void> {
    try {
      const client = this._redisClient || this.getRedisClient();
      if (!client?.hSet) return;

      const todayFields: Record<string, string> = {
        [F.todayNewUsers]:  '0',
        [F.todayMessages]:  '0',
        [F.todayBookings]:  '0',
        [F.todayFlagged]:   '0',
        [F.todayRejected]:  '0',
        [F.todayAccepted]:  '0',
        [F.aiTodayChecks]:  '0',
      };

      await client.hSet(STATS_HASH, todayFields);
      this.l1Cache.clear();

      this.logger.log('🕛 Midnight reset: today:* counter\'lar 0 ga qaytarildi');
    } catch (error: any) {
      this.logger.warn(`⚠️ Midnight reset xatolik: ${error.message}`);
    }
  }

  /**
   * Oylik reset — "month:*" counter'larni 0 ga qaytarish.
   */
  @Cron('0 0 1 * *', { name: 'monthly-reset' })
  async monthlyReset(): Promise<void> {
    try {
      const client = this._redisClient || this.getRedisClient();
      if (!client?.hSet) return;

      await client.hSet(STATS_HASH, {
        [F.monthNewUsers]: '0',
        [F.monthBookings]: '0',
      });
      this.l1Cache.clear();

      this.logger.log('📅 Monthly reset: month:* counter\'lar 0 ga qaytarildi');
    } catch (error: any) {
      this.logger.warn(`⚠️ Monthly reset xatolik: ${error.message}`);
    }
  }

  /**
   * Yillik reset — "year:*" counter'larni 0 ga qaytarish.
   */
  @Cron('0 0 1 1 *', { name: 'yearly-reset' })
  async yearlyReset(): Promise<void> {
    try {
      const client = this._redisClient || this.getRedisClient();
      if (!client?.hSet) return;

      await client.hSet(STATS_HASH, {
        [F.yearNewUsers]: '0',
        [F.yearBookings]: '0',
      });
      this.l1Cache.clear();

      this.logger.log('🎆 Yearly reset: year:* counter\'lar 0 ga qaytarildi');
    } catch (error: any) {
      this.logger.warn(`⚠️ Yearly reset xatolik: ${error.message}`);
    }
  }

  // ================================================================
  // AI ANALYTICS — aggregation (nightly sync bilan birga)
  // ================================================================

  private async refreshAiAnalytics(): Promise<void> {
    try {
      const [topViolations, avgConfidence] = await Promise.all([
        this.moderationLogRepository
          .createQueryBuilder('m')
          .select('m.category', 'category')
          .addSelect('COUNT(*)', 'count')
          .groupBy('m.category')
          .orderBy('count', 'DESC')
          .limit(5)
          .getRawMany(),
        this.moderationLogRepository
          .createQueryBuilder('m')
          .select('AVG(m.confidenceScore)', 'avg')
          .getRawOne(),
      ]);

      const client = this._redisClient || this.getRedisClient();
      let totalChecks = 0;
      let todayChecks = 0;

      if (client?.hGet) {
        const [tc, tdc] = await Promise.all([
          client.hGet(STATS_HASH, F.aiTotalChecks),
          client.hGet(STATS_HASH, F.aiTodayChecks),
        ]);
        totalChecks = parseInt(tc || '0', 10);
        todayChecks = parseInt(tdc || '0', 10);
      }

      const analytics = {
        topViolationTypes: (topViolations || []).map((v: any) => ({
          category: v.category,
          count: parseInt(v.count, 10),
        })),
        totalChecks,
        todayChecks,
        averageConfidence: Math.round((parseFloat(avgConfidence?.avg || '0') || 0) * 100) / 100,
      };

      this.l1Cache.set('ai:analytics', {
        data: analytics,
        expireAt: Date.now() + 86_400_000, // 24 soat
      });
    } catch (error: any) {
      this.logger.warn(`⚠️ AI analytics xatolik: ${error.message}`);
    }
  }

  // ================================================================
  // HELPER — Comment count (Comment entity StatsModule'da yo'q)
  // ================================================================

  private async countComments(): Promise<number> {
    try {
      const result = await this.userRepository.query(
        `SELECT COUNT(1) AS cnt FROM comments`,
      );
      return parseInt(result?.[0]?.cnt || '0', 10);
    } catch {
      return 0;
    }
  }

  // ================================================================
  // L1 IN-MEMORY CACHE
  // ================================================================

  private l1Get<T>(key: string): T | null {
    const entry = this.l1Cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expireAt) {
      this.l1Cache.delete(key);
      return null;
    }
    return entry.data as T;
  }

  private l1Set<T>(key: string, data: T): void {
    this.l1Cache.set(key, {
      data,
      expireAt: Date.now() + this.L1_TTL_MS,
    });
  }
}
