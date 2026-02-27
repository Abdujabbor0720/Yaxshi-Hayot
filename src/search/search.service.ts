import { Injectable, Inject } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { User } from '../users/entities/user.entity.js';
import { Stadium } from '../stadiums/entities/stadium.entity.js';
import { SearchDto } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) {}

  async search(searchDto: SearchDto) {
    const { q, type } = searchDto;
    const page = searchDto.page ?? 1;
    const limit = searchDto.limit ?? 20;
    const query = q.trim().toLowerCase();

    // Qidiruv natijalarini 30 soniyaga keshlash
    const cacheKey = `search:${type || 'all'}:${query}:${page}:${limit}`;
    try {
      const cached = await this.cacheManager.get(cacheKey);
      if (cached) return cached;
    } catch {}

    if (type === 'users') {
      const result = await this.searchUsers(query, page, limit);
      try { await this.cacheManager.set(cacheKey, result, 30000); } catch {}
      return result;
    }

    if (type === 'stadiums') {
      const result = await this.searchStadiums(query, page, limit);
      try { await this.cacheManager.set(cacheKey, result, 30000); } catch {}
      return result;
    }

    // Tur ko'rsatilmasa, ikkalasini qidirish va natijani birlashtirish
    const [users, stadiums] = await Promise.all([
      this.searchUsers(query, 1, 5),
      this.searchStadiums(query, page, limit),
    ]);

    const result = { users, stadiums };
    try { await this.cacheManager.set(cacheKey, result, 30000); } catch {}
    return result;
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
