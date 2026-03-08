import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, DataSource } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Stadium } from './entities/stadium.entity.js';
import { Region } from './entities/region.entity.js';
import { District } from './entities/district.entity.js';
import { CallLog } from './entities/call-log.entity.js';
import {
  CreateStadiumDto,
  UpdateStadiumDto,
  StadiumQueryDto,
  StadiumSearchDto,
  StadiumSortBy,
  NearbyStadiumsDto,
} from './dto/index.js';
import type { NearbyStadiumResult } from './dto/index.js';
import { PaginatedResult } from '../common/dto/index.js';
import { MultiLevelCacheService } from '../common/cache/multi-level-cache.service.js';
import {
  sanitizeSearchQuery,
  validateSearchQuery,
} from '../common/utils/search-sanitizer.js';
import { CircuitBreaker } from '../common/utils/circuit-breaker.js';
import { StatsService } from '../stats/stats.service.js';
import { GeocodingService } from './geocoding.service.js';
import { StadiumRankingService } from './stadium-ranking.service.js';
import { TimeSlotStatus } from '../bookings/entities/time-slot.entity.js';

/**
 * ===============================================================
 * KEYSET PAGINATION NATIJA INTERFEYSI
 * ===============================================================
 * OFFSET/LIMIT o'rniga cursor-based pagination.
 * Chuqur sahifalashda doimiy O(log n) tezlik.
 */
export interface KeysetPaginatedResult<T> {
  /** Natija ma'lumotlari */
  data: T[];
  meta: {
    /** Umumiy yozuvlar soni (taxminiy — count emas, tezkor) */
    total: number;
    /** Bitta sahifadagi elementlar soni */
    limit: number;
    /** Keyingi sahifa mavjudmi */
    hasNextPage: boolean;
    /** Keyingi sahifa uchun cursor (oxirgi elementning identifikatori) */
    nextCursor: string | null;
    /** Qidiruv relevantlik bahosi (FTS rank) mavjudmi */
    hasRanking: boolean;
  };
}

/**
 * Keyset cursor — sahifalash uchun oxirgi element ma'lumotlari.
 * Base64 kodlangan JSON sifatida uzatiladi.
 */
interface KeysetCursor {
  /** Oxirgi elementning o'rtacha reytingi */
  rating: number;
  /** Oxirgi elementning yaratilgan sanasi (ISO string) */
  createdAt: string;
  /** Oxirgi elementning UUID identifikatori */
  id: string;
}

@Injectable()
export class StadiumsService {
  private readonly logger = new Logger(StadiumsService.name);

  /**
   * DB Circuit Breaker — FTS indeks yoki DB read replica ishlamay
   * qolsa, LIKE fallback'ga o'tish uchun.
   */
  private readonly dbCircuitBreaker: CircuitBreaker;

  constructor(
    @InjectRepository(Stadium)
    private readonly stadiumRepository: Repository<Stadium>,
    @InjectRepository(Region)
    private readonly regionRepository: Repository<Region>,
    @InjectRepository(District)
    private readonly districtRepository: Repository<District>,
    @InjectRepository(CallLog)
    private readonly callLogRepository: Repository<CallLog>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly multiLevelCache: MultiLevelCacheService,
    private readonly dataSource: DataSource,
    private readonly statsService: StatsService,
    private readonly geocodingService: GeocodingService,
    private readonly rankingService: StadiumRankingService,
  ) {
    this.dbCircuitBreaker = new CircuitBreaker({
      name: 'StadiumSearch-FTS',
      failureThreshold: 3,
      resetTimeoutMs: 15_000,
      failureWindowMs: 30_000,
    });
  }

  async create(
    userId: string,
    createStadiumDto: CreateStadiumDto,
  ): Promise<Stadium> {
    const stadium = this.stadiumRepository.create({
      ...createStadiumDto,
      ownerId: userId,
    });

    // Denormalized region/district nomlarini to'ldirish
    await this.populateRegionDistrictNames(stadium);

    const saved = await this.stadiumRepository.save(stadium);

    // PostGIS location ustunini yangilash (lat/lng mavjud bo'lsa)
    if (saved.latitude && saved.longitude) {
      await this.updatePostGISLocation(
        saved.id,
        saved.latitude,
        saved.longitude,
      );

      // Redis GEOADD — geo-spatial kesh uchun
      await this.geoAddStadium(saved.id, saved.latitude, saved.longitude);
    }

    // Stadionlar keshini tozalash
    await this.invalidateStadiumCache();

    // Redis counter yangilash — yangi stadion
    this.statsService.incrStadiumsTotal().catch(() => {});

    // Redis Sorted Set — reyting va narx ranking
    this.rankingService
      .updateRating(saved.id, Number(saved.averageRating) || 0, saved.regionId)
      .catch(() => {});
    this.rankingService
      .updatePrice(saved.id, Number(saved.pricePerHour) || 0)
      .catch(() => {});

    return saved;
  }

  async findAll(query: StadiumQueryDto): Promise<PaginatedResult<Stadium>> {
    // ════ Multi-Level Cache: L1 (15s) → L2 (60s) → DB ════
    const cacheKey = `stadiums:list:${JSON.stringify(query)}`;

    return this.multiLevelCache.getOrSet<PaginatedResult<Stadium>>(
      cacheKey,
      async () => {
        const qb: SelectQueryBuilder<Stadium> = this.stadiumRepository
          .createQueryBuilder('stadium')
          .leftJoin('stadium.owner', 'owner')
          .addSelect([
            'owner.id',
            'owner.firstName',
            'owner.lastName',
            'owner.username',
          ])
          .where('stadium.isActive = :isActive', { isActive: true });

        // Filters
        if (query.city) {
          qb.andWhere('LOWER(stadium.city) = LOWER(:city)', {
            city: query.city,
          });
        }

        if (query.district) {
          qb.andWhere('LOWER(stadium.district) = LOWER(:district)', {
            district: query.district,
          });
        }

        // Sorting
        switch (query.sortBy) {
          case 'price_asc':
            qb.orderBy('stadium.pricePerHour', 'ASC');
            break;
          case 'price_desc':
            qb.orderBy('stadium.pricePerHour', 'DESC');
            break;
          case 'rating_desc':
            qb.orderBy('stadium.averageRating', 'DESC');
            break;
          case 'newest':
          default:
            qb.orderBy('stadium.createdAt', 'DESC');
            break;
        }

        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        const skip = (page - 1) * limit;

        const [data, total] = await qb.take(limit).skip(skip).getManyAndCount();

        return new PaginatedResult(data, total, page, limit);
      },
      { l1TtlMs: 15_000, l2TtlMs: 60_000 },
    );
  }

  async findOne(id: string): Promise<Stadium> {
    // ════ Cache-Aside: L1 (In-Memory) → L2 (Redis) → DB ════
    const cacheKey = `stadium:detail:${id}`;

    const cached = await this.multiLevelCache.get<Stadium>(cacheKey, {
      l1TtlMs: 15_000, // L1: 15 soniya
      l2TtlMs: 120_000, // L2: 2 daqiqa
    });
    if (cached) return cached;

    const stadium = await this.stadiumRepository.findOne({
      where: { id, isActive: true },
      relations: ['owner'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // Write-Through: natijani darhol keshga yozish
    await this.multiLevelCache.set(cacheKey, stadium, {
      l1TtlMs: 15_000,
      l2TtlMs: 120_000,
    });

    return stadium;
  }

  async findByOwner(ownerId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [data, total] = await this.stadiumRepository.findAndCount({
      where: { ownerId, isActive: true },
      order: { createdAt: 'DESC' },
      take: limit,
      skip,
    });

    return new PaginatedResult(data, total, page, limit);
  }

  async update(
    id: string,
    userId: string,
    updateStadiumDto: UpdateStadiumDto,
  ): Promise<Stadium> {
    const stadium = await this.findOne(id);

    if (stadium.ownerId !== userId) {
      throw new ForbiddenException(
        "Faqat o'z stadioningizni yangilashingiz mumkin",
      );
    }

    Object.assign(stadium, updateStadiumDto);

    // Region/District o'zgargan bo'lsa, denormalized nomlarini yangilash
    if (
      updateStadiumDto.regionId !== undefined ||
      updateStadiumDto.districtId !== undefined
    ) {
      await this.populateRegionDistrictNames(stadium);
    }

    const saved = await this.stadiumRepository.save(stadium);

    // PostGIS location yangilash (koordinatalar o'zgargan bo'lsa)
    if (
      updateStadiumDto.latitude !== undefined ||
      updateStadiumDto.longitude !== undefined
    ) {
      const lat = saved.latitude;
      const lng = saved.longitude;
      if (lat && lng) {
        await this.updatePostGISLocation(saved.id, lat, lng);
        await this.geoAddStadium(saved.id, lat, lng);
      }
    }

    // Stadionlar keshini tozalash (list/search)
    await this.invalidateStadiumCache();

    // Write-Through: yangilangan stadionni darhol keshga yozish
    await this.multiLevelCache.set(`stadium:detail:${saved.id}`, saved, {
      l1TtlMs: 15_000,
      l2TtlMs: 120_000,
    });

    // Redis Sorted Set — reyting/narx ranking yangilash
    this.rankingService
      .updateRating(saved.id, Number(saved.averageRating) || 0, saved.regionId)
      .catch(() => {});
    this.rankingService
      .updatePrice(saved.id, Number(saved.pricePerHour) || 0)
      .catch(() => {});

    return saved;
  }

  async remove(id: string, userId: string) {
    const stadium = await this.findOne(id);

    if (stadium.ownerId !== userId) {
      throw new ForbiddenException(
        "Faqat o'z stadioningizni o'chirishingiz mumkin",
      );
    }

    // Soft delete — stadionni nofaol qilish
    stadium.isActive = false;
    await this.stadiumRepository.save(stadium);

    // Stadionlar keshini tozalash + detail keshni o'chirish
    await this.invalidateStadiumCache();
    await this.multiLevelCache.del(`stadium:detail:${id}`);

    // Redis Sorted Set — ranking'lardan olib tashlash
    this.rankingService.removeFromRankings(id).catch(() => {});

    return { message: "Stadion muvaffaqiyatli o'chirildi" };
  }

  async searchStadiums(
    searchQuery: string,
    _page = 1,
    limit = 20,
    cursor?: string,
  ): Promise<KeysetPaginatedResult<Stadium>> {
    // ================================================================
    // 1. INPUT SANITIZATSIYA — SQL Injection + ReDoS himoyasi
    // ================================================================
    const validation = validateSearchQuery(searchQuery);
    if (!validation.isValid) {
      throw new BadRequestException(validation.error);
    }

    const sanitized = sanitizeSearchQuery(searchQuery);
    if (!sanitized.query) {
      return this.emptyKeysetResult(limit);
    }

    if (sanitized.wasSanitized) {
      this.logger.warn(
        `⚠️ Qidiruv so'rovi sanitizatsiya qilindi: "${searchQuery}" → "${sanitized.query}"`,
      );
    }

    // ================================================================
    // 2. KO'P DARAJALI KESH — L1 (In-Memory) → L2 (Redis/MessagePack)
    //    Cache Stampede himoyasi (PER) bilan
    // ================================================================
    const cacheKey = `search:stadiums:${sanitized.query}:${limit}:${cursor || 'first'}`;

    const cached = await this.multiLevelCache.get<
      KeysetPaginatedResult<Stadium>
    >(cacheKey, {
      l1TtlMs: 5_000, // L1: 5 soniya (juda tez, lekin stale bo'lishi mumkin)
      l2TtlMs: 30_000, // L2: 30 soniya (Redis — uzoqroq)
    });

    if (cached) {
      return cached;
    }

    // ================================================================
    // 3. QIDIRUV — Circuit Breaker bilan FTS → LIKE fallback
    // ================================================================
    const result = await this.dbCircuitBreaker.execute<
      KeysetPaginatedResult<Stadium>
    >(
      // === ASOSIY: PostgreSQL Full-Text Search (tsvector + GIN) ===
      () => this.ftsSearch(sanitized.query, sanitized.tsQuery, limit, cursor),
      // === FALLBACK: Oddiy LIKE qidiruv (FTS ishlamasa) ===
      () => this.likeFallbackSearch(sanitized.query, limit, cursor),
    );

    // ================================================================
    // 4. NATIJANI KESHLASH — L1 + L2 ga yozish
    // ================================================================
    await this.multiLevelCache.set(cacheKey, result, {
      l1TtlMs: 5_000,
      l2TtlMs: 30_000,
    });

    return result;
  }

  // ================================================================
  // POSTGRESQL FULL-TEXT SEARCH (ASOSIY QIDIRUV STRATEGIYASI)
  // ================================================================
  // Ishlash: tsvector + GIN indeks → O(log n) qidiruv
  // LIKE '%text%' o'rniga 500-1000x tezroq (1M qatorda ~2ms)
  // ================================================================

  /**
   * FTS qidiruv — tsvector + GIN indeks bilan.
   * Keyset pagination — OFFSET/LIMIT o'rniga cursor-based.
   *
   * Ishlash rejasi:
   * 1. ts_query yaratish (sanitizatsiya qilingan so'rovdan)
   * 2. searchVector @@ ts_query bilan qidirish
   * 3. ts_rank bilan relevantlik bo'yicha saralash
   * 4. Keyset cursor bilan sahifalash (chuqur sahifalashda O(log n))
   * 5. Query tagging — monitoring uchun SQL komment
   */
  private async ftsSearch(
    query: string,
    tsQueryStr: string,
    limit: number,
    cursor?: string,
  ): Promise<KeysetPaginatedResult<Stadium>> {
    if (!tsQueryStr) {
      return this.emptyKeysetResult(limit);
    }

    // Read replica mavjud bo'lsa, o'qish so'rovlarini u yerga yo'naltirish
    const queryRunner = this.getReadReplicaRunner();

    try {
      const qb = this.stadiumRepository
        .createQueryBuilder('stadium', queryRunner)
        .leftJoin('stadium.owner', 'owner')
        .addSelect([
          'owner.id',
          'owner.firstName',
          'owner.lastName',
          'owner.username',
        ])
        // FTS qidiruv — GIN indeks bilan
        .where('stadium.isActive = :isActive', { isActive: true })
        .andWhere(`stadium."searchVector" @@ to_tsquery('simple', :tsQuery)`, {
          tsQuery: tsQueryStr,
        })
        // Relevantlik bahosi
        .addSelect(
          `ts_rank_cd(stadium."searchVector", to_tsquery('simple', :tsQuery))`,
          'fts_rank',
        );

      // Query tagging — observability uchun
      qb.comment('/* search:fts:stadium */');

      // Keyset pagination — OFFSET/LIMIT o'rniga
      if (cursor) {
        const cursorData = this.decodeCursor(cursor);
        if (cursorData) {
          qb.andWhere(
            `(stadium."averageRating", stadium."createdAt", stadium.id) < (:cursorRating, :cursorCreatedAt, :cursorId)`,
            {
              cursorRating: cursorData.rating,
              cursorCreatedAt: cursorData.createdAt,
              cursorId: cursorData.id,
            },
          );
        }
      }

      // Saralash: FTS rank → reyting → sana → id
      qb.orderBy('fts_rank', 'DESC')
        .addOrderBy('stadium.averageRating', 'DESC')
        .addOrderBy('stadium.createdAt', 'DESC')
        .addOrderBy('stadium.id', 'DESC')
        .take(limit + 1); // +1 — keyingi sahifa borligini tekshirish uchun

      const results = await qb.getMany();

      // Umumiy sonni taxminiy hisoblash (count(*) o'rniga — tezroq)
      const total = await this.getEstimatedCount(query);

      return this.buildKeysetResult(results, limit, total, true);
    } finally {
      if (queryRunner) {
        await queryRunner.release();
      }
    }
  }

  // ================================================================
  // FALLBACK QIDIRUV — FTS yoki DB ishlamay qolsa
  // ================================================================

  /**
   * LIKE fallback — FTS indeks yoki trigger ishlamay qolsa.
   * Circuit Breaker OPEN bo'lganda avtomatik chaqiriladi.
   * Keyset pagination bilan.
   */
  private async likeFallbackSearch(
    query: string,
    limit: number,
    cursor?: string,
  ): Promise<KeysetPaginatedResult<Stadium>> {
    this.logger.warn(
      '⚡ FTS fallback ishga tushdi — LIKE qidiruv ishlatilmoqda',
    );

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
        `(LOWER(stadium.name) LIKE LOWER(:query) OR LOWER(stadium.address) LIKE LOWER(:query) OR LOWER(stadium.city) LIKE LOWER(:query) OR LOWER(stadium.district) LIKE LOWER(:query) OR LOWER(stadium."regionName") LIKE LOWER(:query) OR LOWER(stadium."districtName") LIKE LOWER(:query))`,
        { query: `%${query}%` },
      );

    // Query tagging
    qb.comment('/* search:like_fallback:stadium */');

    // Keyset pagination
    if (cursor) {
      const cursorData = this.decodeCursor(cursor);
      if (cursorData) {
        qb.andWhere(
          `(stadium."averageRating", stadium."createdAt", stadium.id) < (:cursorRating, :cursorCreatedAt, :cursorId)`,
          {
            cursorRating: cursorData.rating,
            cursorCreatedAt: cursorData.createdAt,
            cursorId: cursorData.id,
          },
        );
      }
    }

    qb.orderBy('stadium.averageRating', 'DESC')
      .addOrderBy('stadium.createdAt', 'DESC')
      .addOrderBy('stadium.id', 'DESC')
      .take(limit + 1);

    const results = await qb.getMany();

    return this.buildKeysetResult(results, limit, -1, false);
  }

  // ================================================================
  // KEYSET PAGINATION YORDAMCHI METODLARI
  // ================================================================

  /**
   * Cursor'ni Base64'dan decode qilish.
   */
  private decodeCursor(cursor: string): KeysetCursor | null {
    try {
      const decoded = Buffer.from(cursor, 'base64url').toString('utf-8');
      const parsed = JSON.parse(decoded) as KeysetCursor;
      // Validatsiya
      if (parsed.id && parsed.createdAt && parsed.rating !== undefined) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Cursor'ni Base64'ga encode qilish.
   */
  private encodeCursor(stadium: Stadium): string {
    const cursor: KeysetCursor = {
      rating: Number(stadium.averageRating),
      createdAt: stadium.createdAt.toISOString(),
      id: stadium.id,
    };
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
  }

  /**
   * Keyset pagination natijasini yaratish.
   * limit + 1 element olindi — keyingi sahifa borligini tekshirish uchun.
   */
  private buildKeysetResult(
    results: Stadium[],
    limit: number,
    total: number,
    hasRanking: boolean,
  ): KeysetPaginatedResult<Stadium> {
    const hasNextPage = results.length > limit;
    const data = hasNextPage ? results.slice(0, limit) : results;
    const lastItem = data[data.length - 1];

    return {
      data,
      meta: {
        total,
        limit,
        hasNextPage,
        nextCursor:
          hasNextPage && lastItem ? this.encodeCursor(lastItem) : null,
        hasRanking,
      },
    };
  }

  /**
   * Bo'sh natija qaytarish.
   */
  private emptyKeysetResult(limit: number): KeysetPaginatedResult<Stadium> {
    return {
      data: [],
      meta: {
        total: 0,
        limit,
        hasNextPage: false,
        nextCursor: null,
        hasRanking: false,
      },
    };
  }

  // ================================================================
  // READ REPLICA VA TAXMINIY COUNT
  // ================================================================

  /**
   * Read replica mavjud bo'lsa, uning queryRunner'ini qaytarish.
   * DataSource'da replication sozlangan bo'lsa ishlaydi.
   * Aks holda null qaytaradi (default connection ishlatiladi).
   *
   * TypeORM replication konfiguratsiyasi:
   * TypeOrmModule.forRoot({
   *   replication: {
   *     master: { host: 'primary.db', ... },
   *     slaves: [{ host: 'replica1.db', ... }, { host: 'replica2.db', ... }],
   *   },
   * })
   */
  private getReadReplicaRunner() {
    try {
      if ((this.dataSource.options as any).replication) {
        return this.dataSource.createQueryRunner('slave');
      }
    } catch {
      // Read replica mavjud emas — default connection
    }
    return undefined;
  }

  /**
   * Taxminiy qatorlar sonini olish — count(*) o'rniga.
   * pg_class.reltuples — jadval statistikasidan olinadi.
   * 100K+ qatorda count(*) ~100ms, bu esa ~0.1ms.
   *
   * ESLATMA: Bu taxminiy son. Aniq son kerak bo'lsa count(*) ishlating,
   * lekin 100K+ CCU'da bu juda qimmat operatsiya.
   */
  private async getEstimatedCount(_query: string): Promise<number> {
    try {
      const result = await this.stadiumRepository.query(
        `/* search:estimated_count */
         SELECT reltuples::bigint AS estimate
         FROM pg_class
         WHERE relname = 'stadiums'`,
      );
      return result[0]?.estimate || 0;
    } catch {
      return -1; // Xatolik — aniqlanmagan
    }
  }

  // ================================================================
  // GEO-SPATIAL QIDIRUV — PostGIS + Redis GEOADD
  // ================================================================

  /**
   * Kengaytirilgan stadion qidiruvi — geo-spatial + multi-criteria.
   *
   * Ishlash rejasi:
   * 1. Geo-spatial filter: PostGIS ST_DWithin (GiST index → O(log n))
   * 2. Narx diapazoni: pricePerHour BETWEEN minPrice AND maxPrice
   * 3. Sig'im: capacity >= minCapacity
   * 4. O't turi: grassType = :grassType
   * 5. Viloyat/Tuman: regionId / districtId FK
   * 6. Qulayliklar: JSONB amenities ->> 'hasShower' = 'true'
   * 7. Mavjudlik: TimeSlot LEFT JOIN (AVAILABLE status)
   * 8. Matn: FTS yoki LIKE fallback
   * 9. Saralash: distance / price / rating / newest
   *
   * MUHIM:
   * - Geo-spatial qidiruv faqat lat + lng + radiusKm berilganda ishlaydi
   * - Aks holda oddiy filter qidiruv (PostGIS ishlatilmaydi)
   * - N+1 himoyasi: owner relation faqat select bilan
   */
  async advancedSearch(
    dto: StadiumSearchDto,
  ): Promise<KeysetPaginatedResult<any>> {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const isGeoSearch = dto.lat !== undefined && dto.lng !== undefined;
    const radiusMeters = (dto.radiusKm ?? 10) * 1000;

    // ================================================================
    // KESH TEKSHIRISH — Region-based 60s TTL
    // ================================================================
    // Region bo'yicha qidiruv uchun 60s TTL (region ma'lumotlari kam o'zgaradi)
    // Geo/mixed qidiruv uchun 30s TTL (tezroq o'zgarishi mumkin)
    const isRegionSearch = dto.regionId !== undefined && !isGeoSearch;
    const l1Ttl = isRegionSearch ? 15_000 : 5_000;
    const l2Ttl = isRegionSearch ? 60_000 : 30_000;

    const cacheKey = `stadiums:search:${JSON.stringify(dto)}`;
    const cached = await this.multiLevelCache.get<KeysetPaginatedResult<any>>(
      cacheKey,
      { l1TtlMs: l1Ttl, l2TtlMs: l2Ttl },
    );
    if (cached) return cached;

    // ================================================================
    // QUERY BUILDER
    // ================================================================
    const qb = this.stadiumRepository
      .createQueryBuilder('stadium')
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
      .where('stadium.isActive = :isActive', { isActive: true });

    // Query tagging — monitoring uchun
    qb.comment('/* search:advanced:stadium */');

    // ================================================================
    // GEO-SPATIAL FILTER (PostGIS)
    // ================================================================
    if (isGeoSearch) {
      // ST_DWithin — geography tipida metr birligida ishlaydi
      // GiST index → O(log n) qidiruv
      qb.andWhere(
        `ST_DWithin(
          stadium.location,
          ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
          :radius
        )`,
        { lng: dto.lng, lat: dto.lat, radius: radiusMeters },
      );

      // Masofa hisoblash (metrda) — natijada qaytarish uchun
      qb.addSelect(
        `ST_DistanceSphere(
          stadium.location,
          ST_SetSRID(ST_MakePoint(:sLng, :sLat), 4326)
        )`,
        'stadium_distance_meters',
      );
      qb.setParameter('sLng', dto.lng);
      qb.setParameter('sLat', dto.lat);
    }

    // ================================================================
    // NARX DIAPAZONI
    // ================================================================
    if (dto.minPrice !== undefined) {
      qb.andWhere('stadium.pricePerHour >= :minPrice', {
        minPrice: dto.minPrice,
      });
    }
    if (dto.maxPrice !== undefined) {
      qb.andWhere('stadium.pricePerHour <= :maxPrice', {
        maxPrice: dto.maxPrice,
      });
    }

    // ================================================================
    // SIG'IM VA XUSUSIYATLAR
    // ================================================================
    if (dto.minCapacity !== undefined) {
      qb.andWhere('stadium.capacity >= :minCapacity', {
        minCapacity: dto.minCapacity,
      });
    }
    if (dto.grassType) {
      qb.andWhere('stadium.grassType = :grassType', {
        grassType: dto.grassType,
      });
    }

    // ================================================================
    // VILOYAT / TUMAN
    // ================================================================
    if (dto.regionId !== undefined) {
      qb.andWhere('stadium.regionId = :regionId', { regionId: dto.regionId });
    }
    if (dto.districtId !== undefined) {
      qb.andWhere('stadium.districtId = :districtId', {
        districtId: dto.districtId,
      });
    }

    // ================================================================
    // QULAYLIKLAR FILTER (JSONB)
    // ================================================================
    if (dto.hasShower === true) {
      qb.andWhere(`stadium.amenities->>'hasShower' = 'true'`);
    }
    if (dto.hasDressingRoom === true) {
      qb.andWhere(`stadium.amenities->>'hasDressingRoom' = 'true'`);
    }
    if (dto.hasLighting === true) {
      qb.andWhere(`stadium.amenities->>'hasLighting' = 'true'`);
    }
    if (dto.hasParking === true) {
      qb.andWhere(`stadium.amenities->>'hasParking' = 'true'`);
    }
    if (dto.hasInventory === true) {
      qb.andWhere(`stadium.amenities->>'hasInventory' = 'true'`);
    }

    // ================================================================
    // MAVJUDLIK TEKSHIRUVI (TimeSlot)
    // ================================================================
    if (dto.date && dto.startTime && dto.endTime) {
      // Faqat berilgan sana/vaqtda AVAILABLE time slot mavjud stadionlar
      qb.andWhere((subQb) => {
        const subQuery = subQb
          .subQuery()
          .select('1')
          .from('time_slots', 'ts')
          .where('ts."stadiumId" = stadium.id')
          .andWhere('ts.date = :avDate')
          .andWhere('ts."startTime" >= :avStart')
          .andWhere('ts."endTime" <= :avEnd')
          .andWhere('ts.status = :avStatus')
          .getQuery();
        return `EXISTS (${subQuery})`;
      });
      qb.setParameter('avDate', dto.date);
      qb.setParameter('avStart', dto.startTime);
      qb.setParameter('avEnd', dto.endTime);
      qb.setParameter('avStatus', TimeSlotStatus.AVAILABLE);
    }

    // ================================================================
    // MATN QIDIRUVI
    // ================================================================
    if (dto.q) {
      qb.andWhere(
        `(LOWER(stadium.name) LIKE LOWER(:q) OR LOWER(stadium.address) LIKE LOWER(:q))`,
        { q: `%${dto.q}%` },
      );
    }

    // ================================================================
    // SARALASH
    // ================================================================
    const sortBy =
      dto.sortBy ??
      (isGeoSearch ? StadiumSortBy.DISTANCE : StadiumSortBy.NEWEST);

    switch (sortBy) {
      case StadiumSortBy.DISTANCE:
        if (isGeoSearch) {
          qb.orderBy('stadium_distance_meters', 'ASC');
        } else {
          qb.orderBy('stadium.createdAt', 'DESC');
        }
        break;
      case StadiumSortBy.PRICE_ASC:
        qb.orderBy('stadium.pricePerHour', 'ASC');
        break;
      case StadiumSortBy.PRICE_DESC:
        qb.orderBy('stadium.pricePerHour', 'DESC');
        break;
      case StadiumSortBy.RATING_DESC:
        qb.orderBy('stadium.averageRating', 'DESC');
        break;
      case StadiumSortBy.NEWEST:
      default:
        qb.orderBy('stadium.createdAt', 'DESC');
        break;
    }

    // Deterministic tie-breaker
    qb.addOrderBy('stadium.id', 'DESC');

    // ================================================================
    // SAHIFALASH
    // ================================================================
    const skip = (page - 1) * limit;
    qb.skip(skip).take(limit + 1);

    const rawAndEntities = await qb.getRawAndEntities();
    const entities = rawAndEntities.entities;
    const rawResults = rawAndEntities.raw;

    // Masofa ma'lumotini qo'shish (geo-search bo'lsa)
    const data = entities.slice(0, limit).map((stadium, idx) => {
      const result: any = { ...stadium };
      if (isGeoSearch && rawResults[idx]) {
        const distMeters =
          parseFloat(rawResults[idx].stadium_distance_meters) || 0;
        result.distanceMeters = Math.round(distMeters);
        result.distanceKm = Math.round(distMeters / 100) / 10; // 1 kasr
      }
      return result;
    });

    const hasNextPage = entities.length > limit;
    const total = await this.getEstimatedCount('');

    const result: KeysetPaginatedResult<any> = {
      data,
      meta: {
        total,
        limit,
        hasNextPage,
        nextCursor:
          hasNextPage && data.length > 0
            ? this.encodeCursor(data[data.length - 1])
            : null,
        hasRanking: isGeoSearch,
      },
    };

    // Keshga yozish — region-based TTL
    await this.multiLevelCache.set(cacheKey, result, {
      l1TtlMs: l1Ttl,
      l2TtlMs: l2Ttl,
    });

    return result;
  }

  /**
   * Yaqin atrofdagi stadionlar — Redis GEORADIUS + PostGIS ST_DistanceSphere.
   *
   * Optimallashtirilgan ikki bosqichli qidiruv:
   * 1. Redis GEORADIUS — sub-ms pre-filter (kesh qatlami)
   * 2. PostGIS ST_DWithin — aniq natijalar (faqat filtrlangan to'plam uchun)
   *
   * Agar Redis ishlamasa — to'g'ridan-to'g'ri PostGIS fallback.
   *
   * @param dto NearbyStadiumsDto — lat, lng, radiusKm, limit
   * @returns NearbyStadiumResult[] — stadion + masofa (metr/km)
   */
  async findNearby(dto: NearbyStadiumsDto): Promise<NearbyStadiumResult[]> {
    const radiusMeters = (dto.radiusKm ?? 10) * 1000;
    const limit = dto.limit ?? 20;

    // ================================================================
    // KESH TEKSHIRISH — yaxlitlangan koordinatalar bilan (region-based)
    // ================================================================
    // Koordinatalarni 2 kasr aniqlikda yaxlitlash (~1.1km aniqlik)
    // Bu bir xil hududdagi foydalanuvchilar uchun kesh ulashishni oshiradi
    const latRounded = Math.round(dto.lat * 100) / 100;
    const lngRounded = Math.round(dto.lng * 100) / 100;
    const cacheKey = `stadiums:nearby:${latRounded}:${lngRounded}:${dto.radiusKm}:${limit}`;

    const cached = await this.multiLevelCache.get<NearbyStadiumResult[]>(
      cacheKey,
      { l1TtlMs: 15_000, l2TtlMs: 60_000 },
    );
    if (cached) return cached;

    // ================================================================
    // 1-BOSQICH: Redis GEORADIUS — tezkor pre-filter (sub-ms)
    // ================================================================
    let geoFilteredIds: string[] | null = null;

    try {
      const store = (this.cacheManager as any).store;
      const redisClient = store?.client;

      if (redisClient?.geoSearch) {
        // Redis 6.2+ GEOSEARCH
        const geoResults = await redisClient.geoSearch(
          'stadiums:geo',
          { longitude: dto.lng, latitude: dto.lat },
          { radius: radiusMeters, unit: 'm' },
          { SORT: 'ASC', COUNT: { value: limit * 2 } }, // 2x limit — filtrlash uchun zaxira
        );
        if (geoResults && geoResults.length > 0) {
          geoFilteredIds = geoResults;
        }
      } else if (redisClient?.geoRadius) {
        // Redis 5.x fallback — GEORADIUS
        const geoResults = await redisClient.geoRadius(
          'stadiums:geo',
          dto.lng,
          dto.lat,
          radiusMeters,
          'm',
          { SORT: 'ASC', COUNT: limit * 2 },
        );
        if (geoResults && geoResults.length > 0) {
          geoFilteredIds = geoResults;
        }
      }
    } catch {
      // Redis geo xatosi — PostGIS fallback ishlaydi
    }

    // ================================================================
    // 2-BOSQICH: PostGIS SO'ROV — ST_DWithin + ST_DistanceSphere
    // ================================================================
    const qb = this.stadiumRepository
      .createQueryBuilder('stadium')
      .leftJoin('stadium.owner', 'owner')
      .addSelect(['owner.id', 'owner.firstName', 'owner.lastName'])
      .leftJoin('stadium.region', 'region')
      .addSelect(['region.id', 'region.name'])
      .leftJoin('stadium.district_rel', 'district_rel')
      .addSelect(['district_rel.id', 'district_rel.name'])
      .addSelect(
        `ST_DistanceSphere(
          stadium.location,
          ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
        )`,
        'distance_meters',
      )
      .where('stadium.isActive = :isActive', { isActive: true })
      .comment('/* search:nearby:stadium */');

    // Redis GEORADIUS natijasi bo'lsa — faqat shu ID'lar uchun so'rov
    // Bu PostGIS ST_DWithin SCAN hajmini keskin kamaytiradi
    if (geoFilteredIds && geoFilteredIds.length > 0) {
      qb.andWhere('stadium.id IN (:...geoIds)', { geoIds: geoFilteredIds });
      qb.setParameter('lng', dto.lng);
      qb.setParameter('lat', dto.lat);
    } else {
      // Redis geo bo'sh yoki xato — to'liq PostGIS qidiruv
      qb.andWhere(
        `ST_DWithin(
          stadium.location,
          ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
          :radius
        )`,
        { lng: dto.lng, lat: dto.lat, radius: radiusMeters },
      );
    }

    qb.orderBy('distance_meters', 'ASC').take(limit);

    const rawAndEntities = await qb.getRawAndEntities();

    const nearbyResults: NearbyStadiumResult[] = rawAndEntities.entities.map(
      (stadium, idx) => {
        const distMeters =
          parseFloat(rawAndEntities.raw[idx]?.distance_meters) || 0;
        return {
          stadium: stadium as any,
          distanceMeters: Math.round(distMeters),
          distanceKm: Math.round(distMeters / 100) / 10,
        };
      },
    );

    // Keshga yozish
    await this.multiLevelCache.set(cacheKey, nearbyResults, {
      l1TtlMs: 15_000,
      l2TtlMs: 60_000,
    });

    return nearbyResults;
  }

  /**
   * Reverse Geocoding — koordinatadan manzil aniqlash.
   * Controller orqali frontend Map Picker dan chaqiriladi.
   */
  async reverseGeocode(lat: number, lng: number) {
    return this.geocodingService.reverseGeocode(lat, lng);
  }

  // ================================================================
  // REGION / DISTRICT LOOKUP
  // ================================================================

  /**
   * Barcha viloyatlar ro'yxati — dropdown/select uchun.
   * Multi-Level Cache: L1 (60s) + L2 (15 daqiqa).
   * Viloyatlar kam o'zgaradi — uzoq TTL.
   */
  async findAllRegions(): Promise<Region[]> {
    const cacheKey = 'stadiums:regions:all';

    // L1 → L2 → DB
    const cached = await this.multiLevelCache.get<Region[]>(cacheKey, {
      l1TtlMs: 60_000, // 1 daqiqa (in-memory — juda tez)
      l2TtlMs: 15 * 60_000, // 15 daqiqa (Redis)
    });
    if (cached) return cached;

    const regions = await this.regionRepository.find({
      order: { name: 'ASC' },
    });

    await this.multiLevelCache.set(cacheKey, regions, {
      l1TtlMs: 60_000,
      l2TtlMs: 15 * 60_000,
    });

    return regions;
  }

  /**
   * Viloyat ichidagi tumanlar — dropdown/select uchun.
   * Region ID bo'yicha filtrlash.
   * Multi-Level Cache: L1 (60s) + L2 (15 daqiqa).
   */
  async findDistrictsByRegion(regionId: number): Promise<District[]> {
    const cacheKey = `stadiums:districts:region:${regionId}`;

    const cached = await this.multiLevelCache.get<District[]>(cacheKey, {
      l1TtlMs: 60_000,
      l2TtlMs: 15 * 60_000,
    });
    if (cached) return cached;

    const districts = await this.districtRepository.find({
      where: { regionId },
      order: { name: 'ASC' },
    });

    await this.multiLevelCache.set(cacheKey, districts, {
      l1TtlMs: 60_000,
      l2TtlMs: 15 * 60_000,
    });

    return districts;
  }

  // ================================================================
  // CALL LOG — Telefon qo'ng'iroq logi
  // ================================================================

  /**
   * Stadion telefon raqamini olish va qo'ng'iroqni qayd qilish.
   *
   * 1. Stadion mavjudligini tekshirish
   * 2. CallLog jadvaliga INSERT (persistent log)
   * 3. Redis HINCRBY stadium:{id}:calls (real-time counter)
   * 4. Telefon raqamini qaytarish
   *
   * Rate limit: ThrottlerGuard orqali (global 60 req/min)
   */
  async logCallAndGetPhone(
    stadiumId: string,
    userId: string | null,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<{
    contactPhone: string | null;
    stadiumName: string;
    totalCalls: number;
  }> {
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId, isActive: true },
      select: ['id', 'name', 'contactPhone'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    // CallLog jadvaliga saqlash (async — javobni kutmaymiz)
    this.callLogRepository
      .save(
        this.callLogRepository.create({
          stadiumId,
          userId: userId || undefined,
          ipAddress: ipAddress?.substring(0, 45),
          userAgent: userAgent?.substring(0, 255),
        }),
      )
      .catch((err: any) => {
        this.logger.warn(`CallLog saqlash xatosi: ${err.message}`);
      });

    // Redis counter — real-time qo'ng'iroqlar soni
    let totalCalls = 0;
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client?.hIncrBy) {
        totalCalls = await store.client.hIncrBy(
          `stadium:${stadiumId}:counters`,
          'calls',
          1,
        );
      }
    } catch {
      // Redis xatosi — counter yangilanmadi
    }

    return {
      contactPhone: stadium.contactPhone || null,
      stadiumName: stadium.name,
      totalCalls,
    };
  }

  /**
   * Stadion qo'ng'iroqlar tarixi (stadion egasi uchun).
   */
  async getCallLogs(
    stadiumId: string,
    ownerId: string,
    page = 1,
    limit = 20,
  ): Promise<PaginatedResult<CallLog>> {
    // Stadion egasi ekanligini tekshirish
    const stadium = await this.stadiumRepository.findOne({
      where: { id: stadiumId },
      select: ['id', 'ownerId'],
    });

    if (!stadium) {
      throw new NotFoundException('Stadion topilmadi');
    }

    if (stadium.ownerId !== ownerId) {
      throw new ForbiddenException(
        "Faqat stadion egasi qo'ng'iroqlar tarixini ko'rishi mumkin",
      );
    }

    const skip = (page - 1) * limit;
    const [data, total] = await this.callLogRepository.findAndCount({
      where: { stadiumId },
      order: { createdAt: 'DESC' },
      take: limit,
      skip,
      relations: ['user'],
      select: {
        user: { id: true, firstName: true, lastName: true, username: true },
      },
    });

    return new PaginatedResult(data, total, page, limit);
  }

  // ================================================================
  // PostGIS YORDAMCHI METODLAR
  // ================================================================

  /**
   * Denormalized region/district nomlarini to'ldirish.
   * Stadium create/update da chaqiriladi.
   * JOIN-free FTS/LIKE qidiruv uchun.
   */
  private async populateRegionDistrictNames(stadium: Stadium): Promise<void> {
    try {
      if (stadium.regionId) {
        const region = await this.regionRepository.findOne({
          where: { id: stadium.regionId },
          select: ['name'],
        });
        stadium.regionName = region?.name ?? null;
      } else {
        stadium.regionName = null;
      }

      if (stadium.districtId) {
        const district = await this.districtRepository.findOne({
          where: { id: stadium.districtId },
          select: ['name'],
        });
        stadium.districtName = district?.name ?? null;
      } else {
        stadium.districtName = null;
      }
    } catch (error: any) {
      this.logger.warn(
        `Region/District nomlarini to'ldirish xatosi: ${error.message}`,
      );
    }
  }

  /**
   * PostGIS location ustunini yangilash.
   * TypeORM geography tipini to'g'ridan-to'g'ri qo'llab-quvvatlamagani uchun
   * raw SQL ishlatamiz.
   *
   * ST_SetSRID(ST_MakePoint(lng, lat), 4326) — WGS84 CRS.
   * MUHIM: PostGIS MakePoint(x, y) = MakePoint(longitude, latitude)
   */
  private async updatePostGISLocation(
    stadiumId: string,
    lat: number,
    lng: number,
  ): Promise<void> {
    try {
      await this.stadiumRepository.query(
        `/* geo:update_location */
         UPDATE stadiums
         SET location = ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
         WHERE id = $3`,
        [lng, lat, stadiumId],
      );
    } catch (error: any) {
      this.logger.warn(`PostGIS location yangilash xatosi: ${error.message}`);
      // PostGIS o'rnatilmagan bo'lishi mumkin — xatolik tashlamaymiz
    }
  }

  /**
   * Redis GEOADD — stadionni geo-spatial keshga qo'shish.
   * GEORADIUS buyrug'i bilan tezkor yaqin atrofdagi qidiruv uchun.
   *
   * Redis 5.x: GEOADD key longitude latitude member
   * Redis 6.2+: GEOSEARCH key FROMMEMBER/FROMLONLAT ... BYRADIUS ...
   *
   * MUHIM: Bu kesh qatlami — asosiy ma'lumot PostGIS da.
   * Redis tushsa, PostGIS fallback ishlaydi.
   */
  private async geoAddStadium(
    stadiumId: string,
    lat: number,
    lng: number,
  ): Promise<void> {
    try {
      const store = (this.cacheManager as any).store;
      if (store?.client?.geoAdd) {
        await store.client.geoAdd('stadiums:geo', {
          longitude: lng,
          latitude: lat,
          member: stadiumId,
        });
      }
    } catch {
      // Redis geo xatosi — e'tiborsiz qoldirish
    }
  }

  // ================================================================
  // KESH INVALIDATSIYA
  // ================================================================

  /**
   * Stadionlar keshini tozalash.
   * Stadion yaratilganda, yangilanganda yoki o'chirilganda chaqiriladi.
   *
   * Strategiya:
   * MultiLevelCache — prefix bo'yicha L1 + L2 tozalash.
   * findAll() endi MultiLevelCache orqali keshlangani uchun
   * barcha invalidation bir joyda — prefix-based.
   *
   * MUHIM: store.reset() ISHLATILMAYDI — u barcha modullar keshini
   * tozalaydi (regions, districts, settings va boshqa). Faqat stadion
   * prefix'lari maqsadli tozalanadi.
   */
  private async invalidateStadiumCache() {
    try {
      // Ko'p darajali keshni prefix bo'yicha tozalash
      await Promise.all([
        this.multiLevelCache.invalidateByPrefix('search:stadiums:'),
        this.multiLevelCache.invalidateByPrefix('stadiums:list:'),
        this.multiLevelCache.invalidateByPrefix('stadiums:search:'),
        this.multiLevelCache.invalidateByPrefix('stadiums:nearby:'),
        this.multiLevelCache.invalidateByPrefix('stadium:detail:'),
      ]);
    } catch {
      // Kesh tozalash xatosi — e'tiborsiz qoldirish
    }
  }
}
