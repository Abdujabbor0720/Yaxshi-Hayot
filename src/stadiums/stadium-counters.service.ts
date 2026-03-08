/**
 * ============================================================================
 * STADIUM COUNTERS SERVICE — Views, Calls, Saves (300K CCU)
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  Redis HyperLogLog: stadium:{id}:views:unique — O(1) PFADD    │
 * │  Redis Hash: stadium:{id}:counters — HINCRBY O(1)             │
 * │    Fields: views_total, calls, saves                           │
 * │  Redis HyperLogLog: stadium:{id}:views:unique:daily:{date}    │
 * │                                                                │
 * │  Cron Job (har 5 daqiqada):                                    │
 * │    Redis → PostgreSQL batch sync (stadiums.viewsCount, etc.)   │
 * │                                                                │
 * │  PRINSIP:                                                      │
 * │    Hot path: faqat Redis (PFADD + HINCRBY — ~0.1ms)            │
 * │    Cold path: PostgreSQL (5 daqiqa sync — eventual consistency) │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { Injectable, Inject, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Stadium } from '../stadiums/entities/stadium.entity.js';

/** Redis Hash — stadion counter'lari */
const counterKey = (stadiumId: string) => `stadium:${stadiumId}:counters`;

/** Redis HyperLogLog — unique ko'rishlar (all-time) */
const uniqueViewsKey = (stadiumId: string) =>
  `stadium:${stadiumId}:views:unique`;

/** Redis HyperLogLog — bugungi unique ko'rishlar */
const dailyUniqueViewsKey = (stadiumId: string, date: string) =>
  `stadium:${stadiumId}:views:unique:${date}`;

/** Redis Set — o'zgargan stadionlar ID lari (sync uchun) */
const DIRTY_SET_KEY = 'counters:dirty:stadiums';

@Injectable()
export class StadiumCountersService implements OnModuleInit {
  private readonly logger = new Logger(StadiumCountersService.name);
  private _redisClient: any = null;

  constructor(
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  onModuleInit() {
    this._redisClient = this.getRedisClient();
    this.logger.log(
      `✅ Stadium Counters ishga tushdi (HyperLogLog + HINCRBY)` +
        (this._redisClient ? ' — Redis: ✅' : ' — Redis: ❌ fallback'),
    );
  }

  // ================================================================
  // VIEWS — Ko'rishlar (HyperLogLog + HINCRBY)
  // ================================================================

  /**
   * Stadion ko'rilganini qayd qilish.
   *
   * 1. Redis PFADD — unique view (HyperLogLog, ~0.81% xatolik)
   * 2. Redis HINCRBY — total views counter
   * 3. Redis SADD — dirty set (sync uchun)
   *
   * @param stadiumId — Stadion UUID
   * @param viewerIdentifier — userId yoki IP (unique identification)
   */
  async trackView(stadiumId: string, viewerIdentifier: string): Promise<void> {
    const client = this._redisClient;
    if (!client) return;

    try {
      const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

      // Pipeline — 4 ta operatsiya 1 round-trip da
      if (client.multi) {
        const pipeline = client.multi();
        pipeline.pfAdd(uniqueViewsKey(stadiumId), viewerIdentifier);
        pipeline.pfAdd(dailyUniqueViewsKey(stadiumId, today), viewerIdentifier);
        pipeline.hIncrBy(counterKey(stadiumId), 'views_total', 1);
        pipeline.sAdd(DIRTY_SET_KEY, stadiumId);
        await pipeline.exec();

        // Daily key — 48 soatdan keyin o'chadi
        await client
          .expire(dailyUniqueViewsKey(stadiumId, today), 48 * 3600)
          .catch(() => {});
      }
    } catch (error: any) {
      this.logger.warn(`Redis trackView xatosi: ${error.message}`);
    }
  }

  // ================================================================
  // COUNTERS — Real-time statistika olish
  // ================================================================

  /**
   * Stadionning barcha counter'larini olish.
   * Redis HGETALL + PFCOUNT — 2 round-trip.
   */
  async getCounters(stadiumId: string): Promise<{
    viewsTotal: number;
    viewsUnique: number;
    viewsTodayUnique: number;
    callsTotal: number;
    savesCount: number;
  }> {
    const client = this._redisClient;

    const defaults = {
      viewsTotal: 0,
      viewsUnique: 0,
      viewsTodayUnique: 0,
      callsTotal: 0,
      savesCount: 0,
    };

    if (!client) return defaults;

    try {
      const today = new Date().toISOString().split('T')[0];

      // Parallel Redis calls
      const [counters, uniqueViews, todayUnique] = await Promise.all([
        client.hGetAll(counterKey(stadiumId)).catch(() => ({})),
        client.pfCount([uniqueViewsKey(stadiumId)]).catch(() => 0),
        client.pfCount([dailyUniqueViewsKey(stadiumId, today)]).catch(() => 0),
      ]);

      return {
        viewsTotal: parseInt(counters?.views_total || '0', 10),
        viewsUnique: typeof uniqueViews === 'number' ? uniqueViews : 0,
        viewsTodayUnique: typeof todayUnique === 'number' ? todayUnique : 0,
        callsTotal: parseInt(counters?.calls || '0', 10),
        savesCount: parseInt(counters?.saves || '0', 10),
      };
    } catch {
      return defaults;
    }
  }

  // ================================================================
  // INCR HOOKS — Boshqa service'lardan chaqiriladi
  // ================================================================

  /** Qo'ng'iroq counter +1 (CallLog yaratilganda) */
  async incrCalls(stadiumId: string): Promise<void> {
    try {
      const client = this._redisClient;
      if (client?.hIncrBy) {
        await client.hIncrBy(counterKey(stadiumId), 'calls', 1);
        await client.sAdd(DIRTY_SET_KEY, stadiumId);
      }
    } catch {}
  }

  /** Saves counter +1 (Favorite qo'shilganda) */
  async incrSaves(stadiumId: string): Promise<void> {
    try {
      const client = this._redisClient;
      if (client?.hIncrBy) {
        await client.hIncrBy(counterKey(stadiumId), 'saves', 1);
        await client.sAdd(DIRTY_SET_KEY, stadiumId);
      }
    } catch {}
  }

  /** Saves counter -1 (Favorite olib tashlaganda) */
  async decrSaves(stadiumId: string): Promise<void> {
    try {
      const client = this._redisClient;
      if (client?.hIncrBy) {
        await client.hIncrBy(counterKey(stadiumId), 'saves', -1);
        await client.sAdd(DIRTY_SET_KEY, stadiumId);
      }
    } catch {}
  }

  // ================================================================
  // CRON — Redis → PostgreSQL batch sync (har 5 daqiqada)
  // ================================================================

  /**
   * Har 5 daqiqada o'zgargan stadionlar counter'larini
   * Redis dan PostgreSQL ga flush qilish.
   *
   * Strategiya:
   * 1. DIRTY_SET_KEY dan barcha o'zgargan ID larni olish
   * 2. Har biri uchun HGETALL + PFCOUNT
   * 3. PostgreSQL UPDATE (batch)
   * 4. DIRTY_SET tozalash
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async syncCountersToDb(): Promise<void> {
    const client = this._redisClient;
    if (!client) return;

    try {
      // 1. O'zgargan stadionlar
      const dirtyIds = await client.sMembers(DIRTY_SET_KEY);
      if (!dirtyIds || dirtyIds.length === 0) return;

      this.logger.log(
        `📊 Counters sync: ${dirtyIds.length} stadion(lar) yangilanmoqda`,
      );

      // 2. Har biri uchun counter'larni olish va DB ga yozish
      let synced = 0;
      for (const stadiumId of dirtyIds) {
        try {
          const [counters, uniqueViews] = await Promise.all([
            client.hGetAll(counterKey(stadiumId)).catch(() => ({})),
            client.pfCount([uniqueViewsKey(stadiumId)]).catch(() => 0),
          ]);

          const viewsTotal = parseInt(counters?.views_total || '0', 10);
          const callsTotal = parseInt(counters?.calls || '0', 10);

          // TypeORM orqali yangilash (entity'da column'lar mavjud)
          await this.stadiumRepository
            .createQueryBuilder()
            .update(Stadium)
            .set({
              viewsCount: viewsTotal,
              uniqueViewsCount:
                typeof uniqueViews === 'number' ? uniqueViews : 0,
              callsCount: callsTotal,
            })
            .where('id = :id', { id: stadiumId })
            .execute()
            .catch((err: any) => {
              this.logger.warn(
                `Counter DB sync xatosi (${stadiumId}): ${err.message}`,
              );
            });

          synced++;
        } catch {
          // Bitta stadion sync xatosi — davom etish
        }
      }

      // 3. Dirty set tozalash
      await client.del(DIRTY_SET_KEY).catch(() => {});

      if (synced > 0) {
        this.logger.log(
          `✅ Counters sync tugadi: ${synced}/${dirtyIds.length} stadion yangilandi`,
        );
      }
    } catch (error: any) {
      this.logger.error(`❌ Counters sync xatosi: ${error.message}`);
    }
  }

  // ================================================================
  // YORDAMCHI
  // ================================================================

  private getRedisClient(): any {
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client) return store.client;
    } catch {}
    return null;
  }
}
