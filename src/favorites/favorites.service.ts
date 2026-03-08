/**
 * ============================================================================
 * FAVORITES SERVICE — Redis Set + PostgreSQL (300K CCU)
 * ============================================================================
 *
 * Arxitektura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  TOGGLE: Redis SISMEMBER O(1) → SADD/SREM + DB INSERT/DELETE  │
 * │  IS_LIKED: Redis SISMEMBER O(1) — hot path, DB hit yo'q       │
 * │  LIST: PostgreSQL + JOIN + pagination (cold path)              │
 * │  COUNT: Redis SCARD O(1) / PostgreSQL COUNT backup             │
 * │  WARM-UP: DB → Redis Set (server start yoki cache miss)       │
 * └─────────────────────────────────────────────────────────────────┘
 */

import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Favorite } from './entities/favorite.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { FavoriteQueryDto, FavoriteSortBy } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';

/** Redis Set key — foydalanuvchining sevimli stadionlari */
const favSetKey = (userId: string) => `user:${userId}:favorites`;

/** Redis key — stadion saqlangan soni */
const stadiumSavesKey = (stadiumId: string) =>
  `stadium:${stadiumId}:saves_count`;

@Injectable()
export class FavoritesService {
  private readonly logger = new Logger(FavoritesService.name);

  constructor(
    @InjectRepository(Favorite)
    private readonly favoriteRepository: Repository<Favorite>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  // ================================================================
  // TOGGLE — Sevimliga qo'shish / olib tashlash
  // ================================================================

  /**
   * Stadionni sevimliga qo'shish.
   * 1. Stadion mavjudligini tekshirish
   * 2. PostgreSQL INSERT (unique constraint bilan)
   * 3. Redis SADD — O(1)
   * 4. Redis HINCRBY — saves counter +1
   */
  async addFavorite(
    userId: string,
    stadiumId: string,
  ): Promise<{ added: true; savesCount: number }> {
    // Stadion mavjudligini tekshirish
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
    });
    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // DB ga saqlash (unique constraint bilan)
    try {
      const favorite = this.favoriteRepository.create({ userId, stadiumId });
      await this.favoriteRepository.save(favorite);
    } catch (error: any) {
      // Unique constraint violation — allaqachon sevimlida
      if (error.code === '23505' || error.message?.includes('duplicate')) {
        throw new ConflictException('Stadion allaqachon sevimlilarda');
      }
      throw error;
    }

    // Redis Set ga qo'shish
    const savesCount = await this.redisAddFavorite(userId, stadiumId);

    return { added: true, savesCount };
  }

  /**
   * Stadionni sevimlilardan olib tashlash.
   * 1. PostgreSQL DELETE
   * 2. Redis SREM — O(1)
   * 3. Redis HINCRBY — saves counter -1
   */
  async removeFavorite(
    userId: string,
    stadiumId: string,
  ): Promise<{ removed: true; savesCount: number }> {
    const result = await this.favoriteRepository.delete({ userId, stadiumId });

    if (result.affected === 0) {
      throw new NotFoundException('Stadion sevimlilarda topilmadi');
    }

    // Redis Set dan olib tashlash
    const savesCount = await this.redisRemoveFavorite(userId, stadiumId);

    return { removed: true, savesCount };
  }

  /**
   * Toggle — sevimlida bo'lsa olib tashlash, bo'lmasa qo'shish.
   */
  async toggleFavorite(
    userId: string,
    stadiumId: string,
  ): Promise<{ isFavorite: boolean; savesCount: number }> {
    const isFav = await this.isFavorite(userId, stadiumId);

    if (isFav) {
      const { savesCount } = await this.removeFavorite(userId, stadiumId);
      return { isFavorite: false, savesCount };
    } else {
      const { savesCount } = await this.addFavorite(userId, stadiumId);
      return { isFavorite: true, savesCount };
    }
  }

  // ================================================================
  // IS_LIKED — O(1) Redis SISMEMBER
  // ================================================================

  /**
   * Stadion sevimlida yoki yo'qligini tekshirish.
   * Redis SISMEMBER — O(1), hot path.
   * Redis miss bo'lsa — DB dan warm-up.
   */
  async isFavorite(userId: string, stadiumId: string): Promise<boolean> {
    try {
      const client = this.getRedisClient();
      if (client?.sIsMember) {
        const exists = await client.sIsMember(favSetKey(userId), stadiumId);
        if (exists) return true;

        // Cache miss bo'lishi mumkin — DB dan tekshirish va warm-up
        const dbExists = await this.favoriteRepository.findOne({
          where: { userId, stadiumId },
          select: ['id'],
        });

        if (dbExists) {
          // Redis ga qo'shish (warm-up)
          await client.sAdd(favSetKey(userId), stadiumId).catch(() => {});
          return true;
        }
        return false;
      }
    } catch {
      // Redis fallback — DB dan tekshirish
    }

    // DB fallback
    const exists = await this.favoriteRepository.findOne({
      where: { userId, stadiumId },
      select: ['id'],
    });
    return !!exists;
  }

  /**
   * Bir nechta stadion uchun batch isFavorite tekshirish.
   * Redis SMEMBERS + Set intersection — O(n).
   * Stadion ro'yxatini ko'rsatishda ishlatiladi.
   */
  async batchIsFavorite(
    userId: string,
    stadiumIds: string[],
  ): Promise<Record<string, boolean>> {
    const result: Record<string, boolean> = {};
    for (const id of stadiumIds) {
      result[id] = false;
    }

    if (stadiumIds.length === 0) return result;

    try {
      const client = this.getRedisClient();
      if (client?.sMembers) {
        const favorites = await client.sMembers(favSetKey(userId));
        const favSet = new Set(favorites);
        for (const id of stadiumIds) {
          result[id] = favSet.has(id);
        }
        return result;
      }
    } catch {
      // Redis fallback
    }

    // DB fallback
    const dbFavs = await this.favoriteRepository
      .createQueryBuilder('f')
      .select('f.stadiumId')
      .where('f.userId = :userId', { userId })
      .andWhere('f.stadiumId IN (:...ids)', { ids: stadiumIds })
      .getMany();

    for (const fav of dbFavs) {
      result[fav.stadiumId] = true;
    }
    return result;
  }

  // ================================================================
  // LIST — Sevimli stadionlar ro'yxati (paginated)
  // ================================================================

  /**
   * Foydalanuvchining sevimli stadionlari ro'yxati.
   * PostgreSQL JOIN + pagination.
   */
  async getUserFavorites(
    userId: string,
    query: FavoriteQueryDto,
  ): Promise<PaginatedResult<any>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const sortBy = query.sortBy ?? FavoriteSortBy.NEWEST;

    const qb = this.favoriteRepository
      .createQueryBuilder('favorite')
      .leftJoinAndSelect('favorite.stadium', 'stadium')
      .leftJoin('stadium.owner', 'owner')
      .addSelect([
        'owner.id',
        'owner.firstName',
        'owner.lastName',
        'owner.username',
      ])
      .leftJoin('stadium.region', 'region')
      .addSelect(['region.id', 'region.name'])
      .leftJoin('stadium.district_rel', 'district_rel')
      .addSelect(['district_rel.id', 'district_rel.name'])
      .where('favorite.userId = :userId', { userId })
      .andWhere('stadium.isActive = :isActive', { isActive: true });

    // Saralash
    switch (sortBy) {
      case FavoriteSortBy.OLDEST:
        qb.orderBy('favorite.createdAt', 'ASC');
        break;
      case FavoriteSortBy.PRICE_ASC:
        qb.orderBy('stadium.pricePerHour', 'ASC');
        break;
      case FavoriteSortBy.PRICE_DESC:
        qb.orderBy('stadium.pricePerHour', 'DESC');
        break;
      case FavoriteSortBy.RATING_DESC:
        qb.orderBy('stadium.averageRating', 'DESC');
        break;
      case FavoriteSortBy.NEWEST:
      default:
        qb.orderBy('favorite.createdAt', 'DESC');
        break;
    }

    qb.addOrderBy('favorite.id', 'DESC');

    const [data, total] = await qb.skip(skip).take(limit).getManyAndCount();

    // Stadion ma'lumotlarini to'g'ridan-to'g'ri qaytarish
    const stadiums = data.map((fav) => ({
      ...fav.stadium,
      favoritedAt: fav.createdAt,
    }));

    return new PaginatedResult(stadiums, total, page, limit);
  }

  // ================================================================
  // COUNT — Stadionning sevimlilar soni
  // ================================================================

  /**
   * Stadionni necha kishi saqlagan.
   * Redis SCARD → DB COUNT fallback.
   */
  async getStadiumSavesCount(stadiumId: string): Promise<number> {
    try {
      const client = this.getRedisClient();
      if (client?.get) {
        const count = await client.get(stadiumSavesKey(stadiumId));
        if (count !== null) return parseInt(count, 10);
      }
    } catch {}

    // DB fallback
    const count = await this.favoriteRepository.count({ where: { stadiumId } });

    // Redis ga yozish
    try {
      const client = this.getRedisClient();
      if (client?.set) {
        await client.set(stadiumSavesKey(stadiumId), count.toString(), {
          EX: 3600,
        });
      }
    } catch {}

    return count;
  }

  /**
   * Foydalanuvchining umumiy sevimlilar soni.
   */
  async getUserFavoritesCount(userId: string): Promise<number> {
    try {
      const client = this.getRedisClient();
      if (client?.sCard) {
        return await client.sCard(favSetKey(userId));
      }
    } catch {}

    return this.favoriteRepository.count({ where: { userId } });
  }

  // ================================================================
  // REDIS YORDAMCHI METODLAR
  // ================================================================

  private async redisAddFavorite(
    userId: string,
    stadiumId: string,
  ): Promise<number> {
    try {
      const client = this.getRedisClient();
      if (client?.sAdd) {
        await client.sAdd(favSetKey(userId), stadiumId);
        // Saves counter +1
        const newCount = await client.incr(stadiumSavesKey(stadiumId));
        return newCount;
      }
    } catch {
      this.logger.warn('Redis SADD xatosi — faqat DB ga saqlandi');
    }
    // DB fallback count
    return this.favoriteRepository.count({ where: { stadiumId } });
  }

  private async redisRemoveFavorite(
    userId: string,
    stadiumId: string,
  ): Promise<number> {
    try {
      const client = this.getRedisClient();
      if (client?.sRem) {
        await client.sRem(favSetKey(userId), stadiumId);
        // Saves counter -1 (minimum 0)
        const newCount = await client.decr(stadiumSavesKey(stadiumId));
        if (newCount < 0) {
          await client.set(stadiumSavesKey(stadiumId), '0');
          return 0;
        }
        return newCount;
      }
    } catch {
      this.logger.warn('Redis SREM xatosi');
    }
    return this.favoriteRepository.count({ where: { stadiumId } });
  }

  /**
   * Native Redis client olish — pipeline/Set operatsiyalari uchun.
   */
  private getRedisClient(): any {
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client) return store.client;
    } catch {}
    return null;
  }
}
