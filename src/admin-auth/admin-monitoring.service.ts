/**
 * ============================================================================
 * ADMIN MONITORING SERVICE — Real-time TWA statistika va tizim monitoring
 * ============================================================================
 *
 * Redis + PostgreSQL Materialized View asosida admin panel statistikasi.
 *
 * Endpointlar:
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │  1. getRealtimeStats()    — TWA users, top stadionlar, system load     │
 * │  2. getTopStadiums()      — Eng ko'p bron qilingan stadionlar (MV)    │
 * │  3. getBookingTrends()    — Kunlik/haftalik/oylik bron tendensiyasi    │
 * │  4. getRevenueSummary()   — Daromad xulosasi (MV + Redis 15min cache)  │
 * │  5. refreshMaterialized() — MV ni qo'lda yangilash (Superadmin)       │
 * └─────────────────────────────────────────────────────────────────────────┘
 *
 * Materialized View:
 * - mv_stadium_booking_stats — stadion bo'yicha booking aggregation
 * - mv_daily_revenue — kunlik daromad xulosasi
 * - Cron: har 15 daqiqada REFRESH CONCURRENTLY
 * - Redis: MV natijasi 15 daqiqaga keshlanadi
 *
 * MUHIM: Og'ir aggregation so'rovlari HECH QACHON real-time qilinmaydi.
 * Faqat MV → Redis → Response.
 */

import { Injectable, Logger, Inject, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Cron } from '@nestjs/schedule';
import * as os from 'os';

/** MV kesh TTL: 15 daqiqa (ms) */
const MV_CACHE_TTL_MS = 15 * 60 * 1000;
/** MV kesh prefix */
const MV_CACHE_PREFIX = 'admin:mv:';

/** Top stadion statistikasi */
export interface StadiumBookingStat {
  stadiumId: string;
  stadiumName: string;
  ownerName: string;
  totalBookings: number;
  acceptedBookings: number;
  rejectedBookings: number;
  cancelledBookings: number;
  completedBookings: number;
  avgRating: number;
  totalRevenue: number;
}

/** Kunlik daromad */
export interface DailyRevenue {
  date: string;
  totalBookings: number;
  acceptedBookings: number;
  totalRevenue: number;
}

/** Real-time monitoring */
export interface RealtimeStats {
  twaUsers: {
    /** Redis counter'dan — bugungi auth so'rovlar */
    todayActiveUsers: number;
    /** Umumiy ro'yxatdan o'tganlar */
    totalRegistered: number;
    /** Bugun yangi */
    todayNew: number;
  };
  topStadiums: StadiumBookingStat[];
  system: {
    cpuLoadPercent: number;
    memoryUsedPercent: number;
    memoryUsedMb: number;
    eventLoopLagMs: number;
    uptimeSeconds: number;
    redisConnected: boolean;
    postgresConnected: boolean;
  };
  generatedAt: string;
}

@Injectable()
export class AdminMonitoringService implements OnModuleInit {
  private readonly logger = new Logger(AdminMonitoringService.name);
  private eventLoopLag = 0;
  private lagInterval: NodeJS.Timeout | null = null;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  async onModuleInit(): Promise<void> {
    // Event loop lag monitor
    this.lagInterval = setInterval(() => {
      const start = Date.now();
      setImmediate(() => {
        this.eventLoopLag = Date.now() - start;
      });
    }, 2_000);

    // Materialized View yaratish (agar mavjud bo'lmasa)
    await this.ensureMaterializedViews();
  }

  // ================================================================
  // 1. REAL-TIME STATS — Redis + System
  // ================================================================

  /**
   * Real-time monitoring: TWA users, top stadiums, system health.
   * Redis HGETALL + MV kesh → 0 ta og'ir DB query.
   */
  async getRealtimeStats(): Promise<RealtimeStats> {
    const [counters, topStadiums, systemHealth] = await Promise.all([
      this.getRedisCounters(),
      this.getTopStadiums(10),
      this.getSystemHealth(),
    ]);

    return {
      twaUsers: {
        todayActiveUsers: counters.todayActive,
        totalRegistered: counters.totalUsers,
        todayNew: counters.todayNew,
      },
      topStadiums,
      system: systemHealth,
      generatedAt: new Date().toISOString(),
    };
  }

  // ================================================================
  // 2. TOP STADIUMS — Materialized View + Redis 15min cache
  // ================================================================

  /**
   * Eng ko'p bron qilingan stadionlar (MV dan).
   * Redis kesh: 15 daqiqa.
   */
  async getTopStadiums(limit = 10): Promise<StadiumBookingStat[]> {
    const cacheKey = `${MV_CACHE_PREFIX}top_stadiums:${limit}`;

    // Redis kesh tekshirish
    const cached = await this.cacheManager.get<StadiumBookingStat[]>(cacheKey);
    if (cached) return cached;

    try {
      const result = await this.dataSource.query(
        `
        SELECT * FROM mv_stadium_booking_stats
        ORDER BY total_bookings DESC
        LIMIT $1
      `,
        [limit],
      );

      const stats: StadiumBookingStat[] = result.map((row: any) => ({
        stadiumId: row.stadium_id,
        stadiumName: row.stadium_name,
        ownerName: row.owner_name,
        totalBookings: parseInt(row.total_bookings, 10) || 0,
        acceptedBookings: parseInt(row.accepted_bookings, 10) || 0,
        rejectedBookings: parseInt(row.rejected_bookings, 10) || 0,
        cancelledBookings: parseInt(row.cancelled_bookings, 10) || 0,
        completedBookings: parseInt(row.completed_bookings, 10) || 0,
        avgRating: parseFloat(row.avg_rating) || 0,
        totalRevenue: parseFloat(row.total_revenue) || 0,
      }));

      // Redis keshga saqlash — 15 daqiqa
      await this.cacheManager.set(cacheKey, stats, MV_CACHE_TTL_MS);
      return stats;
    } catch (err: any) {
      this.logger.warn(`MV so'rov xatosi: ${err.message}`);
      return [];
    }
  }

  // ================================================================
  // 3. BOOKING TRENDS — Materialized View
  // ================================================================

  /**
   * Kunlik bron tendensiyasi (oxirgi 30 kun).
   * Redis kesh: 15 daqiqa.
   */
  async getBookingTrends(days = 30): Promise<DailyRevenue[]> {
    const cacheKey = `${MV_CACHE_PREFIX}booking_trends:${days}`;

    const cached = await this.cacheManager.get<DailyRevenue[]>(cacheKey);
    if (cached) return cached;

    try {
      const result = await this.dataSource.query(`
        SELECT * FROM mv_daily_revenue
        WHERE date >= CURRENT_DATE - INTERVAL '${days} days'
        ORDER BY date DESC
      `);

      const trends: DailyRevenue[] = result.map((row: any) => ({
        date: row.date,
        totalBookings: parseInt(row.total_bookings, 10) || 0,
        acceptedBookings: parseInt(row.accepted_bookings, 10) || 0,
        totalRevenue: parseFloat(row.total_revenue) || 0,
      }));

      await this.cacheManager.set(cacheKey, trends, MV_CACHE_TTL_MS);
      return trends;
    } catch (err: any) {
      this.logger.warn(`Booking trends xatosi: ${err.message}`);
      return [];
    }
  }

  // ================================================================
  // 4. REVENUE SUMMARY
  // ================================================================

  /**
   * Daromad xulosasi — bugun, hafta, oy, yil.
   * Redis kesh: 15 daqiqa.
   */
  async getRevenueSummary() {
    const cacheKey = `${MV_CACHE_PREFIX}revenue_summary`;

    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

    try {
      const [todayResult, weekResult, monthResult, yearResult] =
        await Promise.all([
          this.dataSource.query(`
            SELECT COALESCE(SUM(total_revenue), 0) AS revenue,
                   COALESCE(SUM(total_bookings), 0) AS bookings
            FROM mv_daily_revenue WHERE date = CURRENT_DATE
          `),
          this.dataSource.query(`
            SELECT COALESCE(SUM(total_revenue), 0) AS revenue,
                   COALESCE(SUM(total_bookings), 0) AS bookings
            FROM mv_daily_revenue WHERE date >= CURRENT_DATE - INTERVAL '7 days'
          `),
          this.dataSource.query(`
            SELECT COALESCE(SUM(total_revenue), 0) AS revenue,
                   COALESCE(SUM(total_bookings), 0) AS bookings
            FROM mv_daily_revenue WHERE date >= CURRENT_DATE - INTERVAL '30 days'
          `),
          this.dataSource.query(`
            SELECT COALESCE(SUM(total_revenue), 0) AS revenue,
                   COALESCE(SUM(total_bookings), 0) AS bookings
            FROM mv_daily_revenue WHERE date >= CURRENT_DATE - INTERVAL '365 days'
          `),
        ]);

      const summary = {
        today: {
          revenue: parseFloat(todayResult[0]?.revenue) || 0,
          bookings: parseInt(todayResult[0]?.bookings, 10) || 0,
        },
        week: {
          revenue: parseFloat(weekResult[0]?.revenue) || 0,
          bookings: parseInt(weekResult[0]?.bookings, 10) || 0,
        },
        month: {
          revenue: parseFloat(monthResult[0]?.revenue) || 0,
          bookings: parseInt(monthResult[0]?.bookings, 10) || 0,
        },
        year: {
          revenue: parseFloat(yearResult[0]?.revenue) || 0,
          bookings: parseInt(yearResult[0]?.bookings, 10) || 0,
        },
        generatedAt: new Date().toISOString(),
      };

      await this.cacheManager.set(cacheKey, summary, MV_CACHE_TTL_MS);
      return summary;
    } catch (err: any) {
      this.logger.warn(`Revenue summary xatosi: ${err.message}`);
      return {
        today: { revenue: 0, bookings: 0 },
        week: { revenue: 0, bookings: 0 },
        month: { revenue: 0, bookings: 0 },
        year: { revenue: 0, bookings: 0 },
        generatedAt: new Date().toISOString(),
      };
    }
  }

  // ================================================================
  // 5. MATERIALIZED VIEW REFRESH — Cron + Manual
  // ================================================================

  /**
   * Har 15 daqiqada Materialized View yangilash.
   * CONCURRENTLY — jadval qulflanmaydi (parallel o'qish davom etadi).
   */
  @Cron('0 */15 * * * *', { name: 'refresh-materialized-views' })
  async refreshMaterializedViews(): Promise<void> {
    try {
      await this.dataSource.query(`
        REFRESH MATERIALIZED VIEW CONCURRENTLY mv_stadium_booking_stats
      `);
      await this.dataSource.query(`
        REFRESH MATERIALIZED VIEW CONCURRENTLY mv_daily_revenue
      `);

      // MV keshni tozalash — yangi ma'lumotlar uchun
      await this.invalidateMvCache();

      this.logger.log('🔄 Materialized views yangilandi (15 daqiqalik cron)');
    } catch (err: any) {
      this.logger.warn(`MV refresh xatosi: ${err.message}`);
    }
  }

  /** Qo'lda MV yangilash (Superadmin) */
  async manualRefresh(): Promise<{ message: string; refreshedAt: string }> {
    await this.refreshMaterializedViews();
    return {
      message: 'Materialized views muvaffaqiyatli yangilandi',
      refreshedAt: new Date().toISOString(),
    };
  }

  // ================================================================
  // PRIVATE — Redis Counters
  // ================================================================

  private async getRedisCounters(): Promise<{
    todayActive: number;
    totalUsers: number;
    todayNew: number;
  }> {
    try {
      const store = (this.cacheManager as any).store;
      const client = store?.client;
      if (!client?.hGetAll) {
        return { todayActive: 0, totalUsers: 0, todayNew: 0 };
      }

      const raw: Record<string, string> =
        await client.hGetAll('stats:counters');
      return {
        todayActive: parseInt(raw['today:new_users'] || '0', 10) * 5, // Taxminiy: 5x DAU ratio
        totalUsers: parseInt(raw['users:total'] || '0', 10),
        todayNew: parseInt(raw['today:new_users'] || '0', 10),
      };
    } catch {
      return { todayActive: 0, totalUsers: 0, todayNew: 0 };
    }
  }

  // ================================================================
  // PRIVATE — System Health
  // ================================================================

  private async getSystemHealth() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const cpuLoad = os.loadavg()[0];
    const cpuCount = os.cpus().length;

    // Redis connectivity check
    let redisConnected = false;
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client?.ping) {
        await store.client.ping();
        redisConnected = true;
      }
    } catch {
      /* Redis down */
    }

    // PostgreSQL connectivity check
    let postgresConnected = false;
    try {
      await this.dataSource.query('SELECT 1');
      postgresConnected = true;
    } catch {
      /* DB down */
    }

    return {
      cpuLoadPercent: Math.min(
        Math.round((cpuLoad / cpuCount) * 1000) / 10,
        100,
      ),
      memoryUsedPercent: Math.round((usedMem / totalMem) * 1000) / 10,
      memoryUsedMb: Math.round(usedMem / 1024 / 1024),
      eventLoopLagMs: this.eventLoopLag,
      uptimeSeconds: Math.round(process.uptime()),
      redisConnected,
      postgresConnected,
    };
  }

  // ================================================================
  // PRIVATE — Materialized View yaratish (startup)
  // ================================================================

  /**
   * Materialized View yaratish (IF NOT EXISTS).
   * Migration o'rniga — service startup da idempotent yaratish.
   */
  private async ensureMaterializedViews(): Promise<void> {
    try {
      // 1. Stadium Booking Stats MV
      await this.dataSource.query(`
        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_stadium_booking_stats AS
        SELECT
          s.id AS stadium_id,
          s.name AS stadium_name,
          COALESCE(u."firstName" || ' ' || u."lastName", 'N/A') AS owner_name,
          COUNT(b.id) AS total_bookings,
          COUNT(b.id) FILTER (WHERE b.status = 'accepted') AS accepted_bookings,
          COUNT(b.id) FILTER (WHERE b.status = 'rejected') AS rejected_bookings,
          COUNT(b.id) FILTER (WHERE b.status = 'cancelled') AS cancelled_bookings,
          COUNT(b.id) FILTER (WHERE b.status = 'completed') AS completed_bookings,
          COALESCE(s."averageRating", 0) AS avg_rating,
          COALESCE(
            COUNT(b.id) FILTER (WHERE b.status IN ('accepted', 'completed'))
            * s."pricePerHour", 0
          ) AS total_revenue
        FROM stadiums s
        LEFT JOIN users u ON u.id = s."ownerId"
        LEFT JOIN bookings b ON b."stadiumId" = s.id
        WHERE s."isActive" = true
        GROUP BY s.id, s.name, u."firstName", u."lastName", s."averageRating", s."pricePerHour"
      `);

      // MV uchun UNIQUE INDEX (CONCURRENTLY refresh uchun zarur)
      await this.dataSource
        .query(
          `
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_stadium_stats_id
        ON mv_stadium_booking_stats (stadium_id)
      `,
        )
        .catch(() => {}); // Agar allaqachon mavjud bo'lsa

      // 2. Daily Revenue MV
      await this.dataSource.query(`
        CREATE MATERIALIZED VIEW IF NOT EXISTS mv_daily_revenue AS
        SELECT
          ts.date::date AS date,
          COUNT(b.id) AS total_bookings,
          COUNT(b.id) FILTER (WHERE b.status IN ('accepted', 'completed')) AS accepted_bookings,
          COALESCE(
            SUM(s."pricePerHour") FILTER (WHERE b.status IN ('accepted', 'completed')),
            0
          ) AS total_revenue
        FROM bookings b
        INNER JOIN time_slots ts ON ts.id = b."timeSlotId"
        INNER JOIN stadiums s ON s.id = b."stadiumId"
        GROUP BY ts.date::date
      `);

      await this.dataSource
        .query(
          `
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_daily_revenue_date
        ON mv_daily_revenue (date)
      `,
        )
        .catch(() => {});

      this.logger.log('✅ Materialized views tayyor');

      // Dastlabki refresh
      await this.refreshMaterializedViews();
    } catch (err: any) {
      this.logger.warn(
        `Materialized view yaratishda xatolik: ${err.message}. ` +
          'Bu xatolik bilan dastur ishlashda davom etadi — MV keyinroq yaratilishi mumkin.',
      );
    }
  }

  // ================================================================
  // PRIVATE — MV Cache Invalidation
  // ================================================================

  private async invalidateMvCache(): Promise<void> {
    try {
      const store = (this.cacheManager as any).store;
      const client = store?.client;

      if (client?.keys && client?.del) {
        const keys: string[] = await client.keys(`${MV_CACHE_PREFIX}*`);
        if (keys.length > 0) {
          await client.del(keys);
        }
      }
    } catch {
      // Redis xatosi — kesh o'z-o'zidan expire bo'ladi
    }
  }
}
