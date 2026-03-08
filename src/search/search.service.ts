import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { SearchDto } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';
import { MultiLevelCacheService } from '../common/cache/multi-level-cache.service.js';

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    private readonly multiLevelCache: MultiLevelCacheService,
  ) {}

  async search(searchDto: SearchDto) {
    const { q, type } = searchDto;
    const page = searchDto.page ?? 1;
    const limit = searchDto.limit ?? 20;
    const query = q.trim().toLowerCase();

    // Multi-Level Cache: L1 (10s) → L2 (30s) → DB
    const cacheKey = `search:${type || 'all'}:${query}:${page}:${limit}`;

    return this.multiLevelCache.getOrSet(
      cacheKey,
      async () => {
        if (type === 'users') {
          return this.searchUsers(query, page, limit);
        }

        if (type === 'stadiums') {
          return this.searchStadiums(query, page, limit);
        }

        // Tur ko'rsatilmasa, ikkalasini qidirish va natijani birlashtirish
        const [users, stadiums] = await Promise.all([
          this.searchUsers(query, 1, 5),
          this.searchStadiums(query, page, limit),
        ]);

        return { users, stadiums };
      },
      { l1TtlMs: 10_000, l2TtlMs: 30_000 },
    );
  }

  private async searchUsers(query: string, page: number, limit: number) {
    const skip = (page - 1) * limit;

    const qb = this.userRepository
      .createQueryBuilder('user')
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.username',
        'user.createdAt',
      ])
      .where('user.isActive = :isActive', { isActive: true })
      .andWhere(
        '(LOWER(user.username) LIKE :query OR LOWER(user.firstName) LIKE :query OR LOWER(user.lastName) LIKE :query)',
        { query: `%${query}%` },
      );

    // Ustuvorlik: aniq username mos → boshlanishi mos → tarkibida bor
    qb.addOrderBy(
      `CASE 
        WHEN LOWER(user.username) = :exactQuery THEN 0 
        WHEN LOWER(user.username) LIKE :startsQuery THEN 1 
        ELSE 2 
      END`,
      'ASC',
    );

    qb.setParameter('exactQuery', query);
    qb.setParameter('startsQuery', `${query}%`);
    qb.addOrderBy('user.username', 'ASC');

    const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

    return new PaginatedResult(data, total, page, limit);
  }

  private async searchStadiums(query: string, page: number, limit: number) {
    const skip = (page - 1) * limit;

    const qb = this.stadiumRepository
      .createQueryBuilder('stadium')
      .leftJoin('stadium.owner', 'owner')
      .addSelect([
        'owner.id',
        'owner.firstName',
        'owner.lastName',
        'owner.username',
      ])
      .where('stadium.isActive = :isActive', { isActive: true })
      .andWhere(
        '(LOWER(stadium.name) LIKE :query OR LOWER(stadium.address) LIKE :query OR LOWER(stadium.city) LIKE :query OR LOWER(stadium.district) LIKE :query)',
        { query: `%${query}%` },
      );

    // Ustuvorlik: aniq nom mos → boshlanishi mos → tarkibida bor, keyin reyting bo'yicha
    qb.addOrderBy(
      `CASE 
        WHEN LOWER(stadium.name) = :exactQuery THEN 0 
        WHEN LOWER(stadium.name) LIKE :startsQuery THEN 1 
        ELSE 2 
      END`,
      'ASC',
    );

    qb.setParameter('exactQuery', query);
    qb.setParameter('startsQuery', `${query}%`);
    qb.addOrderBy('stadium.averageRating', 'DESC');
    qb.addOrderBy('stadium.createdAt', 'DESC');

    const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

    return new PaginatedResult(data, total, page, limit);
  }
}
