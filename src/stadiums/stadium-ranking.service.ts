/**
 * ============================================================================
 * STADIUM RANKING SERVICE — Redis Sorted Sets (ZADD/ZRANGEBYSCORE)
 * ============================================================================
 *
 * 300K CCU: PostgreSQL ni har qidiruvda chaqirish o'rniga
 * Redis Sorted Sets orqali stadion reytinglari va mavjudligini saqlash.
 *
 * Redis kalitlari:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  ranking:rating      — ZADD score=averageRating, member=id     │
 * │  ranking:price       — ZADD score=pricePerHour, member=id      │
 * │  ranking:bookings    — ZADD score=totalBookings, member=id     │
 * │  ranking:region:{id} — region-based reyting subset             │
 * └─────────────────────────────────────────────────────────────────┘
 *
 * Qidiruv: ZRANGEBYSCORE O(log(N)+M) — 300K stadiondan <1ms.
 * DB query: Faqat warmup + cron sync (tungi 4:00).
 */

import { Injectable, Inject, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Stadium } from './entities/stadium.entity.js';

/** Redis Sorted Set kalit nomlari */
const RANKING_KEYS = {
  byRating: 'ranking:rating',
  byPrice: 'ranking:price',
  byBookings: 'ranking:bookings',
  regionPrefix: 'ranking:region:',
} as const;

/** Stadion ranking ma'lumotlari — Redis'dan qaytariladigan */
export interface RankedStadium {
  id: string;
  score: number;
}

@Injectable()
export class StadiumRankingService implements OnModuleInit {
  private readonly logger = new Logger(StadiumRankingService.name);
  private _redis: any = null;

  constructor(
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  async onModuleInit(): Promise<void> {
    this.initRedis();
    // Warmup — ilova ishga tushganda Redis'ni to'ldirish
    await this.syncRankings();
  }

  private initRedis(): void {
    try {
      const store = (this.cacheManager as any).store;
      this._redis = store?.client ?? null;
    } catch {
      this._redis = null;
    }
  }

  private get redis(): any {
    if (!this._redis) this.initRedis();
    return this._redis;
  }

  // ================================================================
  // PUBLIC API — Ranking qidiruv
  // ================================================================

  /**
   * Eng yuqori reytingli stadionlar — O(log(N)+M).
   * DB ga 0 query, faqat Redis ZREVRANGEBYSCORE.
   *
   * @param limit Nechta stadion qaytarish
   * @param minRating Minimal reyting filter
   */
  async getTopRated(limit = 20, minRating = 0): Promise<RankedStadium[]> {
    if (!this.redis?.zRangeByScoreWithScores) return [];
    try {
      const results = await this.redis.zRangeByScoreWithScores(
        RANKING_KEYS.byRating,
        minRating,
        5, // max rating
        { REV: true, LIMIT: { offset: 0, count: limit } },
      );
      return results.map((r: any) => ({ id: r.value, score: r.score }));
    } catch {
      return [];
    }
  }

  /**
   * Eng arzon stadionlar — narx bo'yicha saralangan.
   */
  async getCheapest(limit = 20, maxPrice = Infinity): Promise<RankedStadium[]> {
    if (!this.redis?.zRangeByScoreWithScores) return [];
    try {
      const results = await this.redis.zRangeByScoreWithScores(
        RANKING_KEYS.byPrice,
        0,
        maxPrice === Infinity ? '+inf' : maxPrice,
        { LIMIT: { offset: 0, count: limit } },
      );
      return results.map((r: any) => ({ id: r.value, score: r.score }));
    } catch {
      return [];
    }
  }

  /**
   * Viloyat bo'yicha top stadionlar.
   */
  async getTopByRegion(regionId: number, limit = 20): Promise<RankedStadium[]> {
    if (!this.redis?.zRangeByScoreWithScores) return [];
    const key = `${RANKING_KEYS.regionPrefix}${regionId}`;
    try {
      const results = await this.redis.zRangeByScoreWithScores(key, 0, 5, {
        REV: true,
        LIMIT: { offset: 0, count: limit },
      });
      return results.map((r: any) => ({ id: r.value, score: r.score }));
    } catch {
      return [];
    }
  }

  // ================================================================
  // REAL-TIME UPDATES — Stadion CRUD hodisalarida chaqiriladi
  // ================================================================

  /**
   * Stadion reytingi yangilanganda — ZADD atomic update.
   */
  async updateRating(
    stadiumId: string,
    rating: number,
    regionId?: number,
  ): Promise<void> {
    if (!this.redis?.zAdd) return;
    try {
      await this.redis.zAdd(RANKING_KEYS.byRating, {
        score: rating,
        value: stadiumId,
      });
      if (regionId) {
        await this.redis.zAdd(`${RANKING_KEYS.regionPrefix}${regionId}`, {
          score: rating,
          value: stadiumId,
        });
      }
    } catch {
      // Redis xatosi — e'tiborsiz
    }
  }

  /**
   * Stadion narxi yangilanganda.
   */
  async updatePrice(stadiumId: string, price: number): Promise<void> {
    if (!this.redis?.zAdd) return;
    try {
      await this.redis.zAdd(RANKING_KEYS.byPrice, {
        score: price,
        value: stadiumId,
      });
    } catch {
      // Redis xatosi
    }
  }

  /**
   * Stadion o'chirilganda — barcha ranking'lardan olib tashlash.
   */
  async removeFromRankings(stadiumId: string): Promise<void> {
    if (!this.redis?.zRem) return;
    try {
      await Promise.all([
        this.redis.zRem(RANKING_KEYS.byRating, stadiumId),
        this.redis.zRem(RANKING_KEYS.byPrice, stadiumId),
        this.redis.zRem(RANKING_KEYS.byBookings, stadiumId),
      ]);
    } catch {
      // Redis xatosi
    }
  }

  // ================================================================
  // FULL SYNC — Warmup + Tungi cron
  // ================================================================

  /**
   * PostgreSQL → Redis full sync.
   * Ilova ishga tushganda + tungi 4:00 da avtomatik.
   *
   * Pipeline ZADD — 1000 ta stadion = 1 round-trip.
   */
  @Cron('0 4 * * *', { name: 'stadium-ranking-sync' })
  async syncRankings(): Promise<void> {
    if (!this.redis?.zAdd) {
      this.logger.warn("Redis mavjud emas — ranking sync o'tkazib yuborildi");
      return;
    }

    try {
      const stadiums = await this.stadiumRepository
        .createQueryBuilder('s')
        .select(['s.id', 's.averageRating', 's.pricePerHour', 's.regionId'])
        .where('s.isActive = :active', { active: true })
        .getMany();

      if (stadiums.length === 0) return;

      // Pipeline ZADD — batch
      const ratingMembers: Array<{ score: number; value: string }> = [];
      const priceMembers: Array<{ score: number; value: string }> = [];
      const regionMap = new Map<
        number,
        Array<{ score: number; value: string }>
      >();

      for (const s of stadiums) {
        const rating = Number(s.averageRating) || 0;
        const price = Number(s.pricePerHour) || 0;

        ratingMembers.push({ score: rating, value: s.id });
        priceMembers.push({ score: price, value: s.id });

        if (s.regionId) {
          if (!regionMap.has(s.regionId)) regionMap.set(s.regionId, []);
          regionMap.get(s.regionId)!.push({ score: rating, value: s.id });
        }
      }

      // Atomic replace — DEL + ZADD
      const pipeline: Promise<any>[] = [];

      if (ratingMembers.length > 0) {
        pipeline.push(
          this.redis
            .del(RANKING_KEYS.byRating)
            .then(() => this.redis.zAdd(RANKING_KEYS.byRating, ratingMembers)),
        );
      }
      if (priceMembers.length > 0) {
        pipeline.push(
          this.redis
            .del(RANKING_KEYS.byPrice)
            .then(() => this.redis.zAdd(RANKING_KEYS.byPrice, priceMembers)),
        );
      }

      for (const [regionId, members] of regionMap) {
        const key = `${RANKING_KEYS.regionPrefix}${regionId}`;
        pipeline.push(
          this.redis.del(key).then(() => this.redis.zAdd(key, members)),
        );
      }

      await Promise.all(pipeline);

      this.logger.log(
        `✅ Ranking sync: ${stadiums.length} stadion, ` +
          `${regionMap.size} region, 3 global sorted set`,
      );
    } catch (err: any) {
      this.logger.error(`Ranking sync xatosi: ${err.message}`);
    }
  }
}
