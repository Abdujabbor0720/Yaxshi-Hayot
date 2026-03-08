import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Cron } from '@nestjs/schedule';
import { Rating } from './entities/rating.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { CreateRatingDto } from './dto/index.js';

/** Redis Hash — stadion reyting counter'lari */
const ratingKey = (stadiumId: string) => `rating:${stadiumId}`;

/** Redis Set — o'zgargan stadionlar (flush uchun) */
const DIRTY_RATINGS_KEY = 'ratings:dirty:stadiums';

@Injectable()
export class RatingsService {
  private readonly logger = new Logger(RatingsService.name);

  constructor(
    @InjectRepository(Rating)
    private readonly ratingRepository: Repository<Rating>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  /**
   * Stadionni baholash yoki bahoni yangilash.
   * Har bir foydalanuvchi stadionni faqat 1 marta baholay oladi;
   * keyingi urinishlar mavjud bahoni yangilaydi.
   *
   * Redis HINCRBY — atomic sum/count yangilash.
   */
  async rate(
    stadiumId: string,
    userId: string,
    createRatingDto: CreateRatingDto,
  ) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // Stadion egasi o'z stadionini baholay olmaydi
    if (stadium.ownerId === userId) {
      throw new ForbiddenException("O'z stadioningizni baholay olmaysiz");
    }

    // Foydalanuvchi allaqachon baholaganmi tekshirish
    let rating = await this.ratingRepository.findOne({
      where: { userId, stadiumId },
    });

    let oldScore = 0;
    const newScore = createRatingDto.score;

    if (rating) {
      oldScore = rating.score;
      rating.score = newScore;
      rating = await this.ratingRepository.save(rating);
    } else {
      rating = this.ratingRepository.create({
        score: newScore,
        userId,
        stadiumId,
      });
      rating = await this.ratingRepository.save(rating);
    }

    // Redis atomic increment — sum va count yangilash
    const { averageRating, totalRatings } = await this.redisUpdateRating(
      stadiumId,
      newScore,
      oldScore,
      !oldScore, // isNew — eski reyting bo'lmasa
    );

    // DB ga darhol yozish (real-time uchun)
    await this.stadiumRepository.update(stadiumId, {
      averageRating,
      totalRatings,
    });

    return {
      rating,
      stadiumRating: {
        averageRating,
        totalRatings,
      },
    };
  }

  /**
   * Bahoni o'chirish
   */
  async removeRating(stadiumId: string, userId: string) {
    const rating = await this.ratingRepository.findOne({
      where: { userId, stadiumId },
    });

    if (!rating) {
      throw new NotFoundException('Baho topilmadi');
    }

    const removedScore = rating.score;
    await this.ratingRepository.remove(rating);

    // Redis atomic decrement
    const { averageRating, totalRatings } = await this.redisRemoveRating(
      stadiumId,
      removedScore,
    );

    await this.stadiumRepository.update(stadiumId, {
      averageRating,
      totalRatings,
    });

    return {
      message: "Baho muvaffaqiyatli o'chirildi",
      stadiumRating: {
        averageRating,
        totalRatings,
      },
    };
  }

  /**
   * Stadion reyting ma'lumotlarini olish
   */
  async getStadiumRatings(stadiumId: string) {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // Reyting taqsimotini olish
    const distribution = await this.ratingRepository
      .createQueryBuilder('rating')
      .select('rating.score', 'score')
      .addSelect('COUNT(*)', 'count')
      .where('rating.stadiumId = :stadiumId', { stadiumId })
      .groupBy('rating.score')
      .orderBy('rating.score', 'DESC')
      .getRawMany();

    return {
      averageRating: Number(stadium.averageRating),
      totalRatings: stadium.totalRatings,
      distribution: distribution.map((d) => ({
        score: Number(d.score),
        count: Number(d.count),
      })),
    };
  }

  /**
   * Foydalanuvchining muayyan stadion uchun bahosini olish
   */
  async getUserRating(stadiumId: string, userId: string) {
    const rating = await this.ratingRepository.findOne({
      where: { userId, stadiumId },
    });

    return { rating: rating || null };
  }

  // ================================================================
  // REDIS ATOMIC OPERATIONS
  // ================================================================

  /**
   * Redis HINCRBY — reyting sum/count yangilash.
   * Yangi baho: sum += newScore, count += 1
   * Yangilash: sum += (newScore - oldScore), count o'zgarmaydi
   */
  private async redisUpdateRating(
    stadiumId: string,
    newScore: number,
    oldScore: number,
    isNew: boolean,
  ): Promise<{ averageRating: number; totalRatings: number }> {
    try {
      const client = this.getRedisClient();
      if (client?.hIncrBy) {
        const scoreDiff = isNew ? newScore : newScore - oldScore;
        const countDiff = isNew ? 1 : 0;

        const [newSum, newCount] = await Promise.all([
          client.hIncrBy(ratingKey(stadiumId), 'sum', scoreDiff),
          client.hIncrBy(ratingKey(stadiumId), 'count', countDiff),
        ]);

        // Dirty set ga qo'shish (15 min sync uchun)
        await client.sAdd(DIRTY_RATINGS_KEY, stadiumId).catch(() => {});

        const avg =
          newCount > 0 ? parseFloat((newSum / newCount).toFixed(1)) : 0;
        return { averageRating: avg, totalRatings: newCount };
      }
    } catch {}

    // Redis fallback — DB dan hisoblash
    return this.calculateFromDb(stadiumId);
  }

  /**
   * Redis HINCRBY — reyting o'chirilganda.
   * sum -= removedScore, count -= 1
   */
  private async redisRemoveRating(
    stadiumId: string,
    removedScore: number,
  ): Promise<{ averageRating: number; totalRatings: number }> {
    try {
      const client = this.getRedisClient();
      if (client?.hIncrBy) {
        const [newSum, newCount] = await Promise.all([
          client.hIncrBy(ratingKey(stadiumId), 'sum', -removedScore),
          client.hIncrBy(ratingKey(stadiumId), 'count', -1),
        ]);

        await client.sAdd(DIRTY_RATINGS_KEY, stadiumId).catch(() => {});

        const correctedCount = Math.max(newCount, 0);
        const avg =
          correctedCount > 0
            ? parseFloat((Math.max(newSum, 0) / correctedCount).toFixed(1))
            : 0;
        return { averageRating: avg, totalRatings: correctedCount };
      }
    } catch {}

    return this.calculateFromDb(stadiumId);
  }

  /**
   * DB dan averageRating/totalRatings hisoblash (fallback).
   */
  private async calculateFromDb(
    stadiumId: string,
  ): Promise<{ averageRating: number; totalRatings: number }> {
    const result = await this.ratingRepository
      .createQueryBuilder('rating')
      .select('AVG(rating.score)', 'avg')
      .addSelect('COUNT(*)', 'count')
      .where('rating.stadiumId = :stadiumId', { stadiumId })
      .getRawOne();

    const averageRating = result?.avg
      ? parseFloat(Number(result.avg).toFixed(1))
      : 0;
    const totalRatings = parseInt(result?.count || '0', 10);

    return { averageRating, totalRatings };
  }

  // ================================================================
  // CRON — Har 15 daqiqada DB recalculate → Redis sync
  // ================================================================

  /**
   * Har 15 daqiqada o'zgargan stadionlar reytingini DB dan
   * qayta hisoblab, Redis ga sync qilish (drift tuzatish).
   */
  @Cron('0 */15 * * * *')
  async syncRatingsFromDb(): Promise<void> {
    const client = this.getRedisClient();
    if (!client) return;

    try {
      const dirtyIds = await client.sMembers(DIRTY_RATINGS_KEY);
      if (!dirtyIds || dirtyIds.length === 0) return;

      this.logger.log(`⭐ Ratings sync: ${dirtyIds.length} stadion(lar)`);

      for (const stadiumId of dirtyIds) {
        try {
          const { averageRating, totalRatings } =
            await this.calculateFromDb(stadiumId);

          // DB yangilash
          await this.stadiumRepository.update(stadiumId, {
            averageRating,
            totalRatings,
          });

          // Redis sync — DB natijasini Redis ga yozish
          const sum = Math.round(averageRating * totalRatings * 10) / 10;
          await Promise.all([
            client.hSet(ratingKey(stadiumId), 'sum', String(sum)),
            client.hSet(ratingKey(stadiumId), 'count', String(totalRatings)),
          ]).catch(() => {});
        } catch {}
      }

      // Dirty set tozalash
      await client.del(DIRTY_RATINGS_KEY).catch(() => {});

      this.logger.log(
        `✅ Ratings sync tugadi: ${dirtyIds.length} stadion yangilandi`,
      );
    } catch (error: any) {
      this.logger.error(`❌ Ratings sync xatosi: ${error.message}`);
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
